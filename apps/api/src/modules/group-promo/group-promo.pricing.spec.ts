import { normalizePromoConfig } from './group-promo.config';
import {
  allocateProportionally,
  applyDiscountSharing,
  computeGroupPricing,
  selectTier,
} from './group-promo.pricing';
import type { GroupDiscountTier, GroupPromoConfig, PricingParticipantInput } from './group-promo.types';

const NOW = new Date('2026-10-27T05:00:00.000Z');

function tier(p: Partial<GroupDiscountTier> & { id: string }): GroupDiscountTier {
  return {
    label: null,
    minParticipants: 2,
    minSubtotal: 0,
    discountType: 'percent',
    discountValue: 5,
    maxDiscountAmount: 0,
    isEnabled: true,
    startsAt: null,
    endsAt: null,
    ...p,
  };
}

function config(over: Partial<GroupPromoConfig> = {}): GroupPromoConfig {
  return {
    tiers: [],
    hostReward: {
      isEnabled: true,
      minParticipants: 5,
      minSubtotal: 300_000,
      maxRetailPrice: 45_000,
      eligibleProductIds: ['p1'],
      eligibleCategoryIds: [],
      maxRewardsPerHostPer30Days: 0,
      startsAt: null,
      endsAt: null,
    },
    policy: { minParticipantSubtotal: 0, maxDiscountAmount: 0, maxDiscountPercent: 0 },
    ...over,
  };
}

function people(subtotals: number[]): PricingParticipantInput[] {
  return subtotals.map((subtotal, i) => ({
    id: `p${i}`,
    isHost: i === 0,
    joinedAt: new Date(NOW.getTime() + i * 1000).toISOString(),
    subtotal,
  }));
}

describe('group promo pricing', () => {
  it('reads legacy production tiers unchanged', () => {
    const cfg = normalizePromoConfig({
      discountTiersJson: [
        { minParticipants: 4, discountPercent: 8 },
        { minParticipants: 2, discountPercent: 5 },
      ],
    });
    expect(cfg.tiers).toEqual([
      expect.objectContaining({ id: 'legacy-0', minParticipants: 4, discountType: 'percent', discountValue: 8, minSubtotal: 0, isEnabled: true }),
      expect.objectContaining({ id: 'legacy-1', minParticipants: 2, discountValue: 5 }),
    ]);
    const pricing = computeGroupPricing({
      participants: people([100_000, 100_000, 100_000, 100_000]),
      config: { ...config(), tiers: cfg.tiers },
      shippingFee: 0,
      shippingFeeMode: 'split',
      now: NOW,
    });
    expect(pricing.groupDiscount).toBe(32_000);
    expect(pricing.appliedTier?.id).toBe('legacy-0');
  });

  it('requires both participant and subtotal thresholds and picks the biggest discount deterministically', () => {
    const tiers = [
      tier({ id: 'a', minParticipants: 3, minSubtotal: 0, discountValue: 5 }),
      tier({ id: 'b', minParticipants: 3, minSubtotal: 500_000, discountValue: 10 }),
      tier({ id: 'c', minParticipants: 2, discountType: 'fixed', discountValue: 15_000 }),
    ];
    const policy = config().policy;
    expect(selectTier(tiers, 3, 400_000, policy, NOW)?.tier.id).toBe('a');
    expect(selectTier(tiers, 3, 500_000, policy, NOW)?.tier.id).toBe('b');
    expect(selectTier(tiers, 3, 200_000, policy, NOW)?.tier.id).toBe('c');
    expect(selectTier([...tiers].reverse(), 3, 200_000, policy, NOW)?.tier.id).toBe('c');
  });

  it('ignores disabled and out-of-window tiers', () => {
    const tiers = [
      tier({ id: 'off', isEnabled: false, discountValue: 50 }),
      tier({ id: 'future', startsAt: '2026-11-01T00:00:00.000Z', discountValue: 40 }),
      tier({ id: 'past', endsAt: '2026-10-01T00:00:00.000Z', discountValue: 30 }),
      tier({ id: 'live', discountValue: 5 }),
    ];
    expect(selectTier(tiers, 5, 1_000_000, config().policy, NOW)?.tier.id).toBe('live');
  });

  it('applies tier cap and global policy caps', () => {
    const t = tier({ id: 'x', discountValue: 50, maxDiscountAmount: 80_000 });
    const pricing = (policy: GroupPromoConfig['policy']) =>
      computeGroupPricing({
        participants: people([200_000, 200_000]),
        config: config({ tiers: [t], policy }),
        shippingFee: 0,
        shippingFeeMode: 'split',
        now: NOW,
      }).groupDiscount;
    expect(pricing({ minParticipantSubtotal: 0, maxDiscountAmount: 0, maxDiscountPercent: 0 })).toBe(80_000);
    expect(pricing({ minParticipantSubtotal: 0, maxDiscountAmount: 50_000, maxDiscountPercent: 0 })).toBe(50_000);
    expect(pricing({ minParticipantSubtotal: 0, maxDiscountAmount: 0, maxDiscountPercent: 10 })).toBe(40_000);
  });

  it('legacy placed orders keep their recorded discount even after tiers change', () => {
    const pricing = computeGroupPricing({
      participants: people([100_000, 50_000, 50_000]),
      config: config({ tiers: [tier({ id: 'new', discountValue: 50 })] }),
      shippingFee: 0,
      shippingFeeMode: 'split',
      now: NOW,
      fixedGroupDiscount: 10_000,
    });
    expect(pricing.groupDiscount).toBe(10_000);
    expect(pricing.participants.map((p) => p.groupDiscountShare)).toEqual([5_000, 2_500, 2_500]);
    expect(pricing.appliedTier).toBeNull();
    expect(pricing.nextTier).toBeNull();
    expect(pricing.finalAmount).toBe(190_000);
  });

  it('allocates the discount proportionally and reconciles exactly', () => {
    const shares = allocateProportionally(10_001, [33_333, 33_333, 33_334]);
    expect(shares.reduce((s, x) => s + x, 0)).toBe(10_001);
    expect(shares).toEqual([3334, 3333, 3334]);
    expect(allocateProportionally(10_001, [33_333, 33_333, 33_334])).toEqual(shares);
  });

  it('gives each member their own discounted contribution in host-pays and split modes alike', () => {
    for (const mode of ['split', 'host_pays']) {
      const pricing = computeGroupPricing({
        participants: people([45_000, 55_000, 0, 77_000]),
        config: config({ tiers: [tier({ id: 't', minParticipants: 3, discountValue: 7 })] }),
        shippingFee: 20_001,
        shippingFeeMode: mode,
        now: NOW,
      });
      const sum = (k: 'groupDiscountShare' | 'shippingShare' | 'contribution') =>
        pricing.participants.reduce((s, p) => s + p[k], 0);
      expect(pricing.groupDiscount).toBe(Math.round(177_000 * 0.07));
      expect(sum('groupDiscountShare')).toBe(pricing.groupDiscount);
      expect(sum('shippingShare')).toBe(20_001);
      expect(sum('contribution')).toBe(pricing.finalAmount);
      expect(pricing.finalAmount).toBe(177_000 - pricing.groupDiscount + 20_001);
      const empty = pricing.participants.find((p) => p.participantId === 'p2')!;
      expect(empty.groupDiscountShare).toBe(0);
      for (const p of pricing.participants) expect(p.contribution).toBeGreaterThanOrEqual(0);
      const member = pricing.participants.find((p) => p.participantId === 'p1')!;
      expect(member.contribution).toBeLessThan(member.itemsSubtotal + member.shippingShare);
    }
  });

  it('counts only participants meeting the minimum subtotal as eligible', () => {
    const pricing = computeGroupPricing({
      participants: people([100_000, 100_000, 5_000]),
      config: config({
        tiers: [tier({ id: 't', minParticipants: 3, discountValue: 10 })],
        policy: { minParticipantSubtotal: 20_000, maxDiscountAmount: 0, maxDiscountPercent: 0 },
      }),
      shippingFee: 0,
      shippingFeeMode: 'split',
      now: NOW,
    });
    expect(pricing.eligibleParticipantCount).toBe(2);
    expect(pricing.groupDiscount).toBe(0);
    expect(pricing.nextTier).toEqual(expect.objectContaining({ tierId: 't', missingParticipants: 1 }));
  });

  it('host reward requires both the participant count and subtotal', () => {
    const run = (subtotals: number[]) =>
      computeGroupPricing({
        participants: people(subtotals),
        config: config(),
        shippingFee: 0,
        shippingFeeMode: 'split',
        now: NOW,
      }).hostReward;
    expect(run([60_000, 60_000, 60_000, 60_000, 60_000]).eligible).toBe(true);
    expect(run([100_000, 100_000, 100_000, 100_000])).toEqual(
      expect.objectContaining({ eligible: false, missingParticipants: 1, missingSubtotal: 0 }),
    );
    expect(run([50_000, 50_000, 50_000, 50_000, 50_000])).toEqual(
      expect.objectContaining({ eligible: false, missingParticipants: 0, missingSubtotal: 50_000 }),
    );
  });

  it('host reward is not offered when disabled', () => {
    const base = config();
    const pricing = computeGroupPricing({
      participants: people([100_000, 100_000, 100_000, 100_000, 100_000]),
      config: { ...base, hostReward: { ...base.hostReward, isEnabled: false } },
      shippingFee: 0,
      shippingFeeMode: 'split',
      now: NOW,
    });
    expect(pricing.hostReward).toEqual(expect.objectContaining({ enabled: false, eligible: false }));
  });

  describe('host free drink applied in the same order', () => {
    const eligible = [60_000, 60_000, 60_000, 60_000, 60_000];
    const run = (over: Partial<Parameters<typeof computeGroupPricing>[0]> = {}) =>
      computeGroupPricing({
        participants: people(eligible),
        config: config({ tiers: [tier({ id: 't', minParticipants: 5, discountValue: 10 })] }),
        shippingFee: 0,
        shippingFeeMode: 'split',
        now: NOW,
        hostRewardCandidates: [
          { itemId: 'i1', productId: 'p1', standardUnitPrice: 30_000 },
          { itemId: 'i2', productId: 'p1', standardUnitPrice: 40_000 },
        ],
        ...over,
      });

    it('makes the most valuable eligible drink free and discounts the rest without double counting', () => {
      const p = run();
      expect(p.hostReward).toEqual(expect.objectContaining({ applied: true, amount: 40_000, itemId: 'i2' }));
      expect(p.hostRewardDiscount).toBe(40_000);
      expect(p.groupDiscount).toBe(26_000);
      expect(p.finalAmount).toBe(300_000 - 40_000 - 26_000);
      const hostRow = p.participants.find((r) => r.isHost)!;
      expect(hostRow.hostRewardShare).toBe(40_000);
      expect(p.participants.reduce((s, r) => s + r.contribution, 0)).toBe(p.finalAmount);
    });

    it('is not applied without a qualifying drink, below thresholds, or past the 30-day limit', () => {
      expect(run({ hostRewardCandidates: [] }).hostReward).toEqual(
        expect.objectContaining({ eligible: true, applied: false, amount: 0 }),
      );
      expect(run({ participants: people([60_000, 60_000]) }).hostRewardDiscount).toBe(0);
      expect(run({ hostRewardLimitReached: true }).hostReward).toEqual(
        expect.objectContaining({ limitReached: true, applied: false }),
      );
    });
  });

  describe('discount sharing', () => {
    const base = {
      participants: people([100_000, 60_000, 40_000]),
      config: config({ tiers: [tier({ id: 't', minParticipants: 3, discountValue: 10 })] }),
      shippingFee: 15_000,
      shippingFeeMode: 'host_pays',
      now: NOW,
    };

    it('keeps the whole discount on the host when sharing is off', () => {
      const p = computeGroupPricing({ ...base, shareDiscount: false });
      expect(p.discountShared).toBe(false);
      expect(p.participants.map((r) => r.groupDiscountShare)).toEqual([20_000, 0, 0]);
      expect(p.participants.map((r) => r.contribution)).toEqual([95_000, 60_000, 40_000]);
      expect(p.participants.reduce((s, r) => s + r.contribution, 0)).toBe(p.finalAmount);
    });

    it('spreads the discount over every member when sharing is on', () => {
      const p = computeGroupPricing({ ...base, shareDiscount: true });
      expect(p.participants.map((r) => r.groupDiscountShare)).toEqual([10_000, 6_000, 4_000]);
      expect(p.participants.map((r) => r.contribution)).toEqual([105_000, 54_000, 36_000]);
    });

    it('re-splits a placed order snapshot without changing its total, including legacy snapshots', () => {
      const placed = computeGroupPricing({ ...base, shareDiscount: false });
      const shared = applyDiscountSharing(placed, true);
      expect(shared.finalAmount).toBe(placed.finalAmount);
      expect(shared.participants.map((r) => r.groupDiscountShare)).toEqual([10_000, 6_000, 4_000]);

      const legacy = JSON.parse(JSON.stringify(placed));
      delete legacy.hostRewardDiscount;
      delete legacy.hostReward.applied;
      for (const r of legacy.participants) delete r.hostRewardShare;
      const restored = applyDiscountSharing(legacy, false);
      expect(restored.hostRewardDiscount).toBe(0);
      expect(restored.hostReward.applied).toBe(false);
      expect(restored.participants[0].contribution).toBe(95_000);
    });
  });
});
