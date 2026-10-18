import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomInt } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { FraudService } from '../fraud/fraud.service';
import { OTP_DEFAULTS, OTP_ENV } from './config/otp.config';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

export type GenerateOtpResult = {
  code: string;
  expiresAt: Date;
  otpId: string;
};

const cooldownKey = (phone: string) => `otp:cooldown:${phone}`;
const failKey = (phone: string) => `otp:fail:${phone}`;

@Injectable()
export class OtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly fraudService: FraudService,
    private readonly redis: RedisService,
  ) { }

  async generateOtp(
    phone: string,
    requestIp: string,
  ): Promise<GenerateOtpResult> {
    await this.fraudService.assertOtpSendAllowed(phone, requestIp);

    // Chặn request trùng (double click / retry) trong cooldown
    const acquired = await this.redis.setNx(
      cooldownKey(phone),
      '1',
      OTP_DEFAULTS.COOLDOWN_SECONDS,
    );
    if (!acquired) {
      const retryAfterSeconds = Math.max(
        1,
        await this.redis.ttl(cooldownKey(phone)),
      );
      throw new HttpException(
        {
          message: `Vui lòng đợi ${retryAfterSeconds}s trước khi gửi lại OTP.`,
          code: 'OTP_COOLDOWN',
          retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = this.randomNumericOtp();
    const hashed = await bcrypt.hash(code, this.getBcryptSaltRounds());
    const expiresAt = new Date(Date.now() + this.getOtpExpiryMs());

    const otp = await this.prisma.otp.create({
      data: { phone, code: hashed, expiresAt, requestIp: requestIp || null },
    });

    return { code, expiresAt, otpId: otp.id };
  }

  /** Gọi khi gửi SMS thất bại để user được thử lại ngay. */
  async releaseCooldown(phone: string): Promise<void> {
    await this.redis.del(cooldownKey(phone));
  }

  async verifyOtp(phone: string, code: string): Promise<void> {
    const fails = (await this.redis.get<number>(failKey(phone))) ?? 0;
    if (fails >= OTP_DEFAULTS.MAX_VERIFY_ATTEMPTS) {
      throw new HttpException(
        {
          message: 'Nhập sai OTP quá nhiều lần. Vui lòng gửi lại mã mới.',
          code: 'OTP_TOO_MANY_ATTEMPTS',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // Chấp nhận mọi OTP còn hạn (SMS cũ đến muộn vẫn dùng được)
    const active = await this.prisma.otp.findMany({
      where: { phone, isUsed: false, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      take: OTP_DEFAULTS.RATE_LIMIT_MAX,
    });

    if (active.length === 0) {
      const last = await this.prisma.otp.findFirst({
        where: { phone },
        orderBy: { createdAt: 'desc' },
      });
      throw new NotFoundException(
        !last
          ? {
            message: 'Chưa có mã OTP cho số điện thoại này.',
            code: 'OTP_NOT_FOUND_OR_INACTIVE',
          }
          : last.isUsed
            ? { message: 'Mã OTP đã được sử dụng.', code: 'OTP_ALREADY_USED' }
            : { message: 'Mã OTP đã hết hạn.', code: 'OTP_EXPIRED' },
      );
    }

    let matchedId: string | undefined;
    for (const o of active) {
      if (await bcrypt.compare(code, o.code)) {
        matchedId = o.id;
        break;
      }
    }

    if (!matchedId) {
      await this.redis.incrementWindow(
        failKey(phone),
        this.getOtpExpiryMs() / 1000,
      );
      throw new UnauthorizedException({
        message: 'Mã OTP không đúng.',
        code: 'OTP_INVALID',
      });
    }

    // Consume atomic: chỉ 1 request thắng
    const { count } = await this.prisma.otp.updateMany({
      where: { id: matchedId, isUsed: false },
      data: { isUsed: true },
    });
    if (count === 0) {
      throw new NotFoundException({
        message: 'Mã OTP đã được sử dụng.',
        code: 'OTP_ALREADY_USED',
      });
    }

    // Vô hiệu các OTP còn lại của SĐT
    await this.prisma.otp.updateMany({
      where: { phone, isUsed: false },
      data: { isUsed: true },
    });
    await this.redis.del(failKey(phone));
  }

  private getOtpExpiryMs(): number {
    const raw = this.config.get<string>(OTP_ENV.EXPIRES_MINUTES);
    const minutes =
      raw !== undefined ? Number(raw) : OTP_DEFAULTS.EXPIRES_MINUTES;
    const m =
      Number.isFinite(minutes) && minutes > 0
        ? minutes
        : OTP_DEFAULTS.EXPIRES_MINUTES;
    return m * 60 * 1000;
  }

  private getBcryptSaltRounds(): number {
    const raw = this.config.get<string>(OTP_ENV.BCRYPT_SALT_ROUNDS);
    const n = raw !== undefined ? Number(raw) : OTP_DEFAULTS.BCRYPT_SALT_ROUNDS;
    if (!Number.isFinite(n)) return OTP_DEFAULTS.BCRYPT_SALT_ROUNDS;
    const rounded = Math.floor(n);
    return rounded < 8 || rounded > 15
      ? OTP_DEFAULTS.BCRYPT_SALT_ROUNDS
      : rounded;
  }

  // Math.random không an toàn cho OTP
  private randomNumericOtp(): string {
    return String(randomInt(0, 1_000_000)).padStart(6, '0');
  }
}
