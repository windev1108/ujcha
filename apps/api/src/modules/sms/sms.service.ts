import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { phoneSearchVariants } from '../../helper/phone';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { OTP_DEFAULTS, OTP_ENV } from '../otp/config/otp.config';

const TEXTBEE_BASE = 'https://api.textbee.dev/api/v1';
const SEND_TIMEOUT_MS = 20_000;

export type SmsSendResult = { ok: boolean; logId: string };

export type TextbeeWebhookPayload = {
  smsId?: string;
  smsBatchId?: string;
  webhookEvent?: string;
  status?: string;
  recipient?: string;
  sentAt?: string;
  deliveredAt?: string;
  failedAt?: string;
  errorCode?: string;
  errorMessage?: string;
};

const STATUS_RANK: Record<string, number> = {
  mock: 0,
  queued: 1,
  pending: 1,
  sent: 2,
  delivered: 3,
  failed: 3,
};

const EVENT_TO_STATUS: Record<string, 'sent' | 'delivered' | 'failed'> = {
  MESSAGE_SENT: 'sent',
  MESSAGE_DELIVERED: 'delivered',
  MESSAGE_FAILED: 'failed',
};

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) { }

  async sendOtp(
    phone: string,
    code: string,
    otpId?: string,
  ): Promise<SmsSendResult> {
    return this.sendRaw(
      phone.replace(/^\+/, ''),
      `[UjCha] OTP code: ${code}`,
      '[UjCha] OTP code: ******',
      otpId,
    );
  }

  async sendCredentials(
    phone: string,
    password: string,
  ): Promise<SmsSendResult> {
    return this.sendRaw(
      phone.replace(/^\+/, ''),
      `[UjCha] Phone: ${phone} | Password: ${password}`,
      `[UjCha] Phone: ${phone} | Password: ******`,
    );
  }

  /**
   * @param message    nội dung gửi thật cho TextBee
   * @param logMessage nội dung được lưu DB / ghi log (đã che OTP, mật khẩu)
   */
  private async sendRaw(
    phone: string,
    message: string,
    logMessage: string = message,
    otpId?: string,
  ): Promise<SmsSendResult> {
    const apiKey = this.config.get<string>('TEXTBEE_API_KEY');
    const deviceId = this.config.get<string>('TEXTBEE_DEVICE_ID');
    const simSubscriptionId = this.config.get<string>(
      'TEXTBEE_SIM_SUBSCRIPTION_ID',
    );

    if (!apiKey || !deviceId) {
      this.logger.warn(`[SMS-MOCK] → ${phone} | ${logMessage}`);
      const log = await this.prisma.smsLog.create({
        data: { phone, message: logMessage, status: 'mock', otpId },
      });
      return { ok: true, logId: log.id };
    }

    let textbeeId: string | undefined;
    let status: 'queued' | 'failed' = 'queued'; // ack của TextBee ≠ đã gửi
    let error: string | undefined;

    const t0 = Date.now();
    try {
      const res = await fetch(
        `${TEXTBEE_BASE}/gateway/devices/${deviceId}/send-sms`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
          body: JSON.stringify({
            recipients: [phone],
            message,
            simSubscriptionId,
          }),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        },
      );
      const json = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        throw new Error(
          `TextBee ${res.status}: ${json?.error ?? json?.message ?? 'unknown'}`,
        );
      }
      this.logger.debug(`[SMS] textbee response: ${JSON.stringify(json)}`);
      // webhook gửi smsBatchId → ưu tiên để khớp log
      textbeeId = json?.data?.smsBatchId ?? json?.data?._id;
      this.logger.log(
        `[SMS] textbee ack in ${Date.now() - t0}ms → id=${textbeeId ?? 'none'}`,
      );
    } catch (err: unknown) {
      status = 'failed';
      error = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `[SMS] Failed in ${Date.now() - t0}ms → ${phone}: ${error}`,
      );
    }

    const log = await this.prisma.smsLog.create({
      data: {
        phone,
        message: logMessage,
        textbeeId,
        status,
        error,
        failedAt: status === 'failed' ? new Date() : undefined,
        otpId,
      },
    });
    return { ok: status !== 'failed', logId: log.id };
  }

  verifyWebhookSignature(rawBody: Buffer, signature?: string): void {
    const secret = this.config.get<string>('TEXTBEE_WEBHOOK_SECRET');
    if (!secret || !signature || !rawBody) throw new UnauthorizedException();
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const given = signature.replace(/^sha256=/, '');
    const a = Buffer.from(expected);
    const b = Buffer.from(given);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException();
    }
  }

  /** Cập nhật status từ webhook TextBee. Idempotent, không hạ cấp status. */
  async applyStatusEvent(p: TextbeeWebhookPayload): Promise<void> {
    if (p.webhookEvent === 'UNKNOWN_STATE') {
      this.logger.warn(
        `[SMS-WEBHOOK] UNKNOWN_STATE status=${p.status} recipient=${p.recipient}`,
      );
      return;
    }
    const next = p.webhookEvent ? EVENT_TO_STATUS[p.webhookEvent] : undefined;
    if (!next) return;

    // 1) khớp theo id
    const ids = [p.smsBatchId, p.smsId].filter(Boolean) as string[];
    let log = ids.length
      ? await this.prisma.smsLog.findFirst({
        where: { textbeeId: { in: ids } },
        orderBy: { createdAt: 'desc' },
      })
      : null;

    // 2) fallback: SĐT + log chưa final trong 1 giờ gần nhất
    if (!log && p.recipient) {
      log = await this.prisma.smsLog.findFirst({
        where: {
          phone: p.recipient.replace(/^\+/, ''),
          status: { in: ['queued', 'pending', 'sent'] },
          createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
        },
        orderBy: { createdAt: 'desc' },
      });
    }

    if (!log) {
      this.logger.warn(
        `[SMS-WEBHOOK] no log for ${p.webhookEvent} smsId=${p.smsId} batch=${p.smsBatchId}`,
      );
      return; // vẫn trả 200 để TextBee không retry/pause
    }

    // không hạ cấp; delivered/failed là final
    if ((STATUS_RANK[log.status] ?? 1) >= STATUS_RANK[next]) return;

    await this.prisma.smsLog.update({
      where: { id: log.id },
      data: {
        status: next,
        ...(p.sentAt && { sentAt: new Date(p.sentAt) }),
        ...(next === 'delivered' && {
          deliveredAt: p.deliveredAt ? new Date(p.deliveredAt) : new Date(),
        }),
        ...(next === 'failed' && {
          failedAt: p.failedAt ? new Date(p.failedAt) : new Date(),
          error:
            [p.errorCode, p.errorMessage].filter(Boolean).join(': ') ||
            log.error,
        }),
      },
    });

    if (next !== 'failed' && log.otpId) {
      // tính hạn từ lúc SMS thực sự rời máy
      await this.prisma.otp.updateMany({
        where: { id: log.otpId, isUsed: false },
        data: { expiresAt: new Date(Date.now() + this.otpTtlMs()) },
      });
    }

    this.logger.log(`[SMS-WEBHOOK] ${log.id} ${log.status} → ${next}`);
  }

  async listLogs(page: number, limit: number, phone?: string, status?: string) {
    const variants = phone ? phoneSearchVariants(phone) : [];
    const phoneWhere: Prisma.SmsLogWhereInput = variants.length
      ? { OR: variants.map((v) => ({ phone: { contains: v } })) }
      : {};
    const where: Prisma.SmsLogWhereInput = {
      ...phoneWhere,
      ...(status && { status }),
    };

    const [items, total, grouped] = await Promise.all([
      this.prisma.smsLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.smsLog.count({ where }),
      // đếm theo trạng thái (theo filter phone, bỏ filter status) cho badge tổng quan
      this.prisma.smsLog.groupBy({
        by: ['status'],
        where: phoneWhere,
        _count: { _all: true },
      }),
    ]);

    const stats = Object.fromEntries(
      grouped.map((g) => [g.status, g._count._all]),
    );
    return { items, total, stats };
  }

  private otpTtlMs(): number {
    const n = Number(this.config.get<string>(OTP_ENV.EXPIRES_MINUTES));
    const minutes =
      Number.isFinite(n) && n > 0 ? n : OTP_DEFAULTS.EXPIRES_MINUTES;
    return minutes * 60_000;
  }

  async getStatus(id: string) {
    const log = await this.prisma.smsLog.findUnique({
      where: { id },
      select: { status: true },
    });
    return { status: log?.status ?? 'unknown' };
  }
}
