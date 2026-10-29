import { GROUP_ORDER_CONFIG_KEY, GroupPromoConfigService } from './group-promo-config.service';

function row(over: Record<string, unknown> = {}) {
  return {
    id: 'default',
    isEnabled: true,
    expiryMinutes: 120,
    limitParticipants: 0,
    discountTiersJson: [{ minParticipants: 3, discountPercent: 5 }],
    hostRewardJson: {},
    policyJson: {},
    updatedAt: new Date('2026-10-01T00:00:00.000Z'),
    ...over,
  };
}

function setup(cached: unknown = null) {
  const prisma = {
    groupOrderConfig: {
      findUnique: jest.fn().mockResolvedValue(row()),
      upsert: jest.fn().mockImplementation(({ update }) => Promise.resolve(row(update))),
    },
  };
  const redis = {
    get: jest.fn().mockResolvedValue(cached),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };
  return { svc: new GroupPromoConfigService(prisma as never, redis as never), prisma, redis };
}

describe('GroupPromoConfigService', () => {
  it('loads tiers from persistent storage and caches them', async () => {
    const { svc, redis } = setup();
    const s = await svc.getSettings();
    expect(s.discountTiers[0]).toEqual(expect.objectContaining({ minParticipants: 3, discountValue: 5 }));
    expect(redis.set).toHaveBeenCalledWith(GROUP_ORDER_CONFIG_KEY, expect.anything(), 60);
  });

  it('normalizes an old-shape cache entry left over from before deploy', async () => {
    const { svc } = setup({ id: 'default', isEnabled: true, expiryMinutes: 120, limitParticipants: 0, discountTiers: [{ minParticipants: 2, discountPercent: 5 }] });
    const s = await svc.getSettings();
    expect(s.discountTiers[0].discountType).toBe('percent');
    expect(s.hostReward.isEnabled).toBe(false);
  });

  it('persists validated updates and invalidates the cache', async () => {
    const { svc, prisma, redis } = setup();
    await svc.updateSettings({ discountTiers: [{ minParticipants: 5, minSubtotal: 300_000, discountType: 'percent', discountValue: 10 }] });
    const saved = prisma.groupOrderConfig.upsert.mock.calls[0][0].update.discountTiersJson;
    expect(saved[0]).toEqual(expect.objectContaining({ minParticipants: 5, minSubtotal: 300_000, discountValue: 10 }));
    expect(redis.del).toHaveBeenCalledWith(GROUP_ORDER_CONFIG_KEY);
  });

  it('does not touch fields that were not sent (no silent overwrite)', async () => {
    const { svc, prisma } = setup();
    await svc.updateSettings({ isEnabled: false });
    expect(Object.keys(prisma.groupOrderConfig.upsert.mock.calls[0][0].update)).toEqual(['isEnabled']);
  });

  it('rejects invalid updates before writing', async () => {
    const { svc, prisma } = setup();
    await expect(svc.updateSettings({ discountTiers: [{ minParticipants: 2, discountValue: -1 }] })).rejects.toThrow();
    expect(prisma.groupOrderConfig.upsert).not.toHaveBeenCalled();
  });

  it('a group snapshot wins over later admin edits', async () => {
    const { svc } = setup();
    const snapshot = { tiers: [{ id: 't', minParticipants: 2, discountType: 'percent', discountValue: 7 }], hostReward: {}, policy: {} };
    const cfg = await svc.resolveForGroup(snapshot);
    expect(cfg.tiers).toEqual([expect.objectContaining({ id: 't', discountValue: 7 })]);
    const live = await svc.resolveForGroup(null);
    expect(live.tiers[0].discountValue).toBe(5);
  });

  it('disabling the feature removes discounts and rewards from the live config', async () => {
    const { svc, prisma } = setup();
    prisma.groupOrderConfig.findUnique.mockResolvedValue(row({ isEnabled: false }));
    const live = await svc.getLivePromoConfig();
    expect(live.tiers).toEqual([]);
    expect(live.hostReward.isEnabled).toBe(false);
  });
});
