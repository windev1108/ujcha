import { BadRequestException } from '@nestjs/common';
import {
  isRewardEligibleProduct,
  resolveStandardDrinkOptions,
} from './group-reward-drink';

const optionGroups = [
  {
    name: 'Size',
    values: [
      { label: 'M', priceDelta: 0, isDefault: true },
      { label: 'L', priceDelta: 8000 },
    ],
  },
  {
    name: 'Đường',
    values: [
      { label: '100%', priceDelta: 0, isDefault: true },
      { label: '50%', priceDelta: 0 },
    ],
  },
];

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    if (err instanceof BadRequestException) return (err.getResponse() as { code?: string }).code;
    throw err;
  }
  return undefined;
}

describe('host reward standard drink', () => {
  it('fills mandatory groups with the standard value', () => {
    const r = resolveStandardDrinkOptions(optionGroups, undefined);
    expect(r.options).toEqual({ Size: 'M', 'Đường': '100%' });
    expect(r.surcharge).toBe(0);
  });

  it('allows choosing a no-cost variation', () => {
    expect(resolveStandardDrinkOptions(optionGroups, { 'Đường': '50%' }).options['Đường']).toBe('50%');
  });

  it('rejects upsizing or any surcharge option', () => {
    expect(code(() => resolveStandardDrinkOptions(optionGroups, { Size: 'L' }))).toBe(
      'GROUP_REWARD_UPSIZE_NOT_ALLOWED',
    );
  });

  it('rejects unknown groups and values', () => {
    expect(code(() => resolveStandardDrinkOptions(optionGroups, { Topping: 'x' }))).toBe('GROUP_REWARD_OPTION_INVALID');
    expect(code(() => resolveStandardDrinkOptions(optionGroups, { Size: 'XXL' }))).toBe('GROUP_REWARD_OPTION_INVALID');
  });

  it('picks the cheapest value as standard even when no default is flagged', () => {
    const groups = [{ name: 'Size', values: [{ label: 'L', priceDelta: 5000 }, { label: 'S', priceDelta: 0 }] }];
    expect(resolveStandardDrinkOptions(groups, undefined).options.Size).toBe('S');
  });

  it('checks eligible products, categories and price cap', () => {
    const rules = { eligibleProductIds: ['p1'], eligibleCategoryIds: ['tea'], maxRetailPrice: 45_000 };
    const base = { id: 'p1', categoryId: 'other', isAvailable: true, isSoldOut: false, retailPrice: 40_000 };
    expect(isRewardEligibleProduct(base, rules)).toBe(true);
    expect(isRewardEligibleProduct({ ...base, id: 'p2', categoryId: 'tea' }, rules)).toBe(true);
    expect(isRewardEligibleProduct({ ...base, id: 'p3' }, rules)).toBe(false);
    expect(isRewardEligibleProduct({ ...base, retailPrice: 50_000 }, rules)).toBe(false);
    expect(isRewardEligibleProduct({ ...base, isSoldOut: true }, rules)).toBe(false);
  });
});
