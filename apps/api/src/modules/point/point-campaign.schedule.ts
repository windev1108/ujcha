import { Prisma } from '@prisma/client';

/**
 * Lịch chạy campaign tích điểm, tính theo giờ Việt Nam (UTC+7, không có giờ mùa hè).
 * - none:   chạy liên tục từ startAt tới endAt.
 * - daily:  mỗi ngày (trong khung giờ nếu có), từ startAt tới endAt (hoặc mãi mãi).
 * - weekly: các thứ trong `weekdays` (1 = Thứ 2 … 7 = Chủ nhật), như daily.
 */
export type CampaignRecurrence = 'none' | 'daily' | 'weekly';
export const CAMPAIGN_RECURRENCES: CampaignRecurrence[] = ['none', 'daily', 'weekly'];

export interface CampaignSchedule {
  isActive: boolean;
  startAt: Date;
  endAt: Date | null;
  recurrence: string;
  weekdays: number[];
  dailyStart: string | null;
  dailyEnd: string | null;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Ngày giờ "nhìn trên đồng hồ Việt Nam" của một thời điểm. */
function vnClock(now: Date) {
  const local = new Date(now.getTime() + VN_OFFSET_MS);
  const dow = local.getUTCDay(); // 0 = CN
  return {
    weekday: dow === 0 ? 7 : dow,
    minuteOfDay: local.getUTCHours() * 60 + local.getUTCMinutes(),
    /** 00:00 hôm nay theo giờ VN, quy về UTC */
    midnight: new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - VN_OFFSET_MS),
  };
}

export function isCampaignLiveAt(c: CampaignSchedule, now: Date): boolean {
  if (!c.isActive) return false;
  if (now < c.startAt) return false;
  if (c.endAt && now > c.endAt) return false;
  if (c.recurrence === 'none') return !!c.endAt;

  const clock = vnClock(now);
  if (c.recurrence === 'weekly' && !c.weekdays.includes(clock.weekday)) return false;
  if (c.recurrence !== 'daily' && c.recurrence !== 'weekly') return false;
  if (c.dailyStart && c.dailyEnd) {
    return clock.minuteOfDay >= minutes(c.dailyStart) && clock.minuteOfDay < minutes(c.dailyEnd);
  }
  return true;
}

/**
 * Lúc kết thúc của đợt đang chạy — để khách thấy đếm ngược tới hết hôm nay / hết khung giờ,
 * không phải tới ngày kết thúc chung của campaign lặp lại.
 */
export function currentOccurrenceEnd(c: CampaignSchedule, now: Date): Date | null {
  if (c.recurrence === 'none') return c.endAt;
  const { midnight } = vnClock(now);
  const end = c.dailyStart && c.dailyEnd
    ? new Date(midnight.getTime() + minutes(c.dailyEnd) * 60 * 1000)
    : new Date(midnight.getTime() + DAY_MS);
  return c.endAt && c.endAt < end ? c.endAt : end;
}

type CampaignRow = Prisma.PointCampaignGetPayload<object>;

/**
 * Campaign đang áp dụng lúc `now` (nhiều cái cùng chạy → % cao nhất, rồi mới tạo nhất).
 * Lọc thô bằng DB, phần lịch tuần / khung giờ kiểm tra ở đây.
 */
export async function findLiveCampaign(
  prisma: { pointCampaign: Pick<Prisma.TransactionClient['pointCampaign'], 'findMany'> },
  now: Date,
): Promise<CampaignRow | null> {
  const candidates = await prisma.pointCampaign.findMany({
    where: {
      isActive: true,
      startAt: { lte: now },
      OR: [{ endAt: null }, { endAt: { gte: now } }],
    },
    orderBy: [{ earnPercent: 'desc' }, { createdAt: 'desc' }],
  });
  return candidates.find((c) => isCampaignLiveAt(c, now)) ?? null;
}
