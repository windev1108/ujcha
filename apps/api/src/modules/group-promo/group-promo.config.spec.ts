import { BadRequestException } from '@nestjs/common';
import { validateHostReward, validatePolicy, validateTiers } from './group-promo.config';

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    if (err instanceof BadRequestException) {
      return (err.getResponse() as { code?: string }).code;
    }
    throw err;
  }
  return undefined;
}

const reward = {
  isEnabled: true,
  minParticipants: 5,
  minSubtotal: 300_000,
  maxRetailPrice: 45_000,
  eligibleProductIds: ['3f2b7f9e-1111-4c3a-9a51-9e5a0f0a0001'],
  eligibleCategoryIds: [],
  maxRewardsPerHostPer30Days: 0,
};

describe('group promo config validation', () => {
  it('accepts a valid tier set and assigns stable ids', () => {
    const tiers = validateTiers([
      { minParticipants: 5, minSubtotal: 300_000, discountType: 'percent', discountValue: 10 },
      { id: 'keep', minParticipants: 3, discountType: 'fixed', discountValue: 20_000 },
    ]);
    expect(tiers.map((t) => t.minParticipants)).toEqual([3, 5]);
    expect(tiers[0].id).toBe('keep');
    expect(tiers[1].id).toMatch(/[0-9a-f-]{36}/);
  });

  it('accepts the legacy payload shape', () => {
    expect(validateTiers([{ minParticipants: 2, discountPercent: 5 }])[0]).toEqual(
      expect.objectContaining({ discountType: 'percent', discountValue: 5 }),
    );
  });

  it.each([
    [{ minParticipants: 1, discountValue: 5 }, 'GROUP_TIER_INVALID_PARTICIPANTS'],
    [{ minParticipants: 2, minSubtotal: -1, discountValue: 5 }, 'GROUP_TIER_INVALID_SUBTOTAL'],
    [{ minParticipants: 2, discountValue: 0 }, 'GROUP_TIER_INVALID_PERCENT'],
    [{ minParticipants: 2, discountValue: 120 }, 'GROUP_TIER_INVALID_PERCENT'],
    [{ minParticipants: 2, discountType: 'fixed', discountValue: -5 }, 'GROUP_TIER_INVALID_FIXED'],
    [{ minParticipants: 2, discountType: 'bogus', discountValue: 5 }, 'GROUP_TIER_INVALID_TYPE'],
    [{ minParticipants: 2, discountValue: 5, startsAt: '2026-12-01', endsAt: '2026-11-01' }, 'GROUP_TIER_INVALID_WINDOW'],
  ])('rejects invalid tier %j', (tier, expected) => {
    expect(code(() => validateTiers([tier]))).toBe(expected);
  });

  it('rejects conflicting enabled tiers but allows a disabled duplicate', () => {
    const a = { minParticipants: 3, minSubtotal: 0, discountValue: 5 };
    const b = { minParticipants: 3, minSubtotal: 0, discountValue: 8 };
    expect(code(() => validateTiers([a, b]))).toBe('GROUP_TIER_CONFLICT');
    expect(code(() => validateTiers([a, { ...b, isEnabled: false }]))).toBeUndefined();
    expect(
      code(() =>
        validateTiers([
          { ...a, endsAt: '2026-11-01T00:00:00.000Z' },
          { ...b, startsAt: '2026-11-01T00:00:00.000Z' },
        ]),
      ),
    ).toBeUndefined();
  });

  it('validates host reward settings', () => {
    expect(validateHostReward(reward).maxRetailPrice).toBe(45_000);
    expect(code(() => validateHostReward({ ...reward, eligibleProductIds: [] }))).toBe(
      'GROUP_REWARD_NO_ELIGIBLE_PRODUCTS',
    );
    expect(code(() => validateHostReward({ ...reward, minParticipants: 1 }))).toBe(
      'GROUP_REWARD_INVALID_PARTICIPANTS',
    );
    expect(code(() => validateHostReward({ ...reward, maxRetailPrice: -1 }))).toBe(
      'GROUP_REWARD_INVALID_PRICE',
    );
    expect(validateHostReward({ ...reward, isEnabled: false, eligibleProductIds: [] }).isEnabled).toBe(false);
  });

  it('validates policy settings', () => {
    expect(code(() => validatePolicy({ minParticipantSubtotal: 0, maxDiscountAmount: 0, maxDiscountPercent: 101 }))).toBe(
      'GROUP_POLICY_INVALID_PERCENT',
    );
    expect(code(() => validatePolicy({ minParticipantSubtotal: -5, maxDiscountAmount: 0, maxDiscountPercent: 0 }))).toBe(
      'GROUP_POLICY_INVALID_MIN_SUBTOTAL',
    );
  });
});
