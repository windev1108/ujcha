import { currentOccurrenceEnd, findLiveCampaign, isCampaignLiveAt, type CampaignSchedule } from './point-campaign.schedule';

/** Giờ Việt Nam → Date (UTC+7). */
const vn = (iso: string) => new Date(`${iso}+07:00`);

const base = (over: Partial<CampaignSchedule> = {}): CampaignSchedule => ({
  isActive: true,
  startAt: vn('2026-10-01T00:00:00'),
  endAt: null,
  recurrence: 'weekly',
  weekdays: [1],
  dailyStart: null,
  dailyEnd: null,
  ...over,
});

describe('point campaign schedule', () => {
  // 2026-11-02 là Thứ 2, 2026-11-03 là Thứ 3.
  it('runs every Monday all day in Vietnam time, with no end date', () => {
    const c = base();
    expect(isCampaignLiveAt(c, vn('2026-11-02T00:00:00'))).toBe(true);
    expect(isCampaignLiveAt(c, vn('2026-11-02T23:59:00'))).toBe(true);
    expect(isCampaignLiveAt(c, vn('2026-11-03T00:00:00'))).toBe(false);
    expect(isCampaignLiveAt(c, vn('2027-06-07T12:00:00'))).toBe(true); // Thứ 2 của năm sau
    // 23:30 Chủ nhật giờ VN = 16:30 UTC Chủ nhật — không được tính là Thứ 2.
    expect(isCampaignLiveAt(c, vn('2026-11-01T23:30:00'))).toBe(false);
  });

  it('respects a daily time window', () => {
    const c = base({ recurrence: 'daily', weekdays: [], dailyStart: '14:00', dailyEnd: '17:00' });
    expect(isCampaignLiveAt(c, vn('2026-11-03T13:59:00'))).toBe(false);
    expect(isCampaignLiveAt(c, vn('2026-11-03T14:00:00'))).toBe(true);
    expect(isCampaignLiveAt(c, vn('2026-11-03T16:59:00'))).toBe(true);
    expect(isCampaignLiveAt(c, vn('2026-11-03T17:00:00'))).toBe(false);
  });

  it('stops after the end date and before the start date, and when switched off', () => {
    const c = base({ endAt: vn('2026-11-30T23:59:59') });
    expect(isCampaignLiveAt(c, vn('2026-12-07T10:00:00'))).toBe(false);
    expect(isCampaignLiveAt({ ...c, startAt: vn('2026-11-10T00:00:00') }, vn('2026-11-02T10:00:00'))).toBe(false);
    expect(isCampaignLiveAt({ ...c, isActive: false }, vn('2026-11-02T10:00:00'))).toBe(false);
  });

  it('keeps one-off campaigns working as before', () => {
    const c = base({ recurrence: 'none', weekdays: [], startAt: vn('2026-11-01T00:00:00'), endAt: vn('2026-11-05T00:00:00') });
    expect(isCampaignLiveAt(c, vn('2026-11-03T10:00:00'))).toBe(true);
    expect(isCampaignLiveAt(c, vn('2026-11-06T10:00:00'))).toBe(false);
    expect(currentOccurrenceEnd(c, vn('2026-11-03T10:00:00'))).toEqual(vn('2026-11-05T00:00:00'));
  });

  it('counts down to the end of today\'s run, not the campaign end date', () => {
    expect(currentOccurrenceEnd(base(), vn('2026-11-02T10:00:00'))).toEqual(vn('2026-11-03T00:00:00'));
    expect(
      currentOccurrenceEnd(base({ dailyStart: '14:00', dailyEnd: '17:00' }), vn('2026-11-02T15:00:00')),
    ).toEqual(vn('2026-11-02T17:00:00'));
    expect(
      currentOccurrenceEnd(base({ endAt: vn('2026-11-02T12:00:00') }), vn('2026-11-02T10:00:00')),
    ).toEqual(vn('2026-11-02T12:00:00'));
  });

  it('picks the live campaign with the highest earn rate', async () => {
    const rows = [
      { ...base({ weekdays: [3] }), id: 'wed', earnPercent: 20 },
      { ...base(), id: 'mon', earnPercent: 15 },
      { ...base({ recurrence: 'daily', weekdays: [] }), id: 'daily', earnPercent: 12 },
    ];
    const prisma = { pointCampaign: { findMany: jest.fn().mockResolvedValue(rows) } };
    const live = await findLiveCampaign(prisma as never, vn('2026-11-02T10:00:00'));
    expect(live?.id).toBe('mon');
  });
});
