import { Injectable, NotFoundException } from '@nestjs/common';
import { FreeUpgradePromo, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const PROMO_CHANNELS = ['delivery', 'pickup', 'table', 'group'] as const;
export type PromoChannel = (typeof PROMO_CHANNELS)[number];

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .toLowerCase()
    .trim();

const SIZE_TOKEN = '(?:x{0,2}s|m|x{0,2}l)';
/** "size", "kích cỡ", hoặc tên chứa dãy cỡ như "Chọn Ly M-L", "Chọn Ly S-M-L". */
const SIZE_NAME_RE = new RegExp(
  `\\b(?:size|kich co)\\b|(?:^|\\s)${SIZE_TOKEN}(?:[-/]${SIZE_TOKEN})+(?:\\s|$)`,
);
/** Nhãn giá trị: "S", "M", "L", "XL", "Ly M"... */
const SIZE_VALUE_RE = new RegExp(`^(?:ly\\s+)?${SIZE_TOKEN}$`);

export function isSizeGroup(name: string, valueLabels: string[]): boolean {
  if (SIZE_NAME_RE.test(norm(name))) return true;
  // Tên không rõ thì xét giá trị: mọi lựa chọn đều là một cỡ.
  return (
    valueLabels.length > 0 &&
    valueLabels.every((l) => SIZE_VALUE_RE.test(norm(l)))
  );
}

export interface PromoLine {
  quantity: number;
  unitPrice: number;
  sizeDelta: number;
  toppingPrices: number[];
}

export function isPromoLive(p: FreeUpgradePromo, now: Date): boolean {
  return (
    p.isActive &&
    (!p.startsAt || p.startsAt <= now) &&
    (!p.endsAt || p.endsAt >= now)
  );
}

export type LineFree = { total: number; upsize: number; topping: number };

export function allocateFreeUpgradeLines(
  groups: PromoLine[][],
  promos: FreeUpgradePromo[],
): LineFree[][] {
  const out = groups.map((g) =>
    g.map((): LineFree => ({ total: 0, upsize: 0, topping: 0 })),
  );
  const within = (price: number, c: number) => c <= 0 || price <= c;

  for (const p of promos) {
    const maxPrice = Number(p.maxDrinkPrice);
    const capUpsize = Number(p.maxUpsizeValue);
    const capTopping = Number(p.maxToppingValue);

    for (let gi = 0; gi < groups.length; gi++) {
      // Mỗi participant có hạn mức riêng: reset ở đầu mỗi group
      let cupsLeft = p.maxCupsPerOrder;

      for (let li = 0; li < groups[gi].length; li++) {
        // Hết hạn mức của participant này thì chuyển sang người kế tiếp
        if (cupsLeft <= 0) break;

        const l = groups[gi][li];
        const toppingSum = l.toppingPrices.reduce((s, x) => s + x, 0);
        const base = l.unitPrice - l.sizeDelta - toppingSum;
        if (maxPrice > 0 && base > maxPrice) continue;

        const upsize =
          p.freeUpsize && l.sizeDelta > 0 && within(l.sizeDelta, capUpsize)
            ? l.sizeDelta
            : 0;
        const topping =
          p.freeTopping && (p.allowBoth || upsize === 0)
            ? (l.toppingPrices.find((x) => x > 0 && within(x, capTopping)) ?? 0)
            : 0;
        if (upsize + topping <= 0) continue;

        const cups = Math.min(l.quantity, cupsLeft);
        const r = out[gi][li];
        r.total += (upsize + topping) * cups;
        r.upsize = Math.max(r.upsize, upsize);
        r.topping = Math.max(r.topping, topping);
        cupsLeft -= cups;
      }
    }
  }
  return out;
}

export function allocateFreeUpgrade(
  groups: PromoLine[][],
  promos: FreeUpgradePromo[],
): number[] {
  return allocateFreeUpgradeLines(groups, promos).map((g) =>
    g.reduce((s, x) => s + x.total, 0),
  );
}

export const calcFreeUpgradeDiscount = (
  lines: PromoLine[],
  promos: FreeUpgradePromo[],
) => allocateFreeUpgrade([lines], promos)[0];

/** Phần phụ phí size trong các lựa chọn đã chọn (nhận diện group size bằng isSizeGroup). */
export function sizeDeltaOf(
  optionGroups: unknown,
  details: Array<{ group: string; priceDelta: number }>,
): number {
  const groups = Array.isArray(optionGroups) ? optionGroups : [];
  const sizeNames = new Set(
    groups
      .filter((g: any) =>
        isSizeGroup(
          String(g?.name ?? ''),
          Array.isArray(g?.values)
            ? g.values.map((v: any) =>
              typeof v === 'string' ? v : String(v?.label ?? ''),
            )
            : [],
        ),
      )
      .map((g: any) => String(g.name).trim()),
  );
  return details
    .filter((d) => sizeNames.has(d.group))
    .reduce((s, d) => s + d.priceDelta, 0);
}
export type FreeUpgradeInput = {
  name: string;
  isActive?: boolean;
  freeUpsize?: boolean;
  freeTopping?: boolean;
  maxDrinkPrice?: number;
  maxUpsizeValue?: number;
  maxToppingValue?: number;
  maxCupsPerOrder?: number;
  allowBoth?: boolean;
  channels?: string[];
  startsAt?: string | null;
  endsAt?: string | null;
};

@Injectable()
export class FreeUpgradeService {
  constructor(private readonly prisma: PrismaService) { }

  list() {
    return this.prisma.freeUpgradePromo.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  private data(
    d: Partial<FreeUpgradeInput>,
  ): Prisma.FreeUpgradePromoUncheckedUpdateInput {
    return {
      ...(d.name !== undefined && { name: d.name.trim() }),
      ...(d.isActive !== undefined && { isActive: d.isActive }),
      ...(d.maxDrinkPrice !== undefined && {
        maxDrinkPrice: new Prisma.Decimal(d.maxDrinkPrice),
      }),
      ...(d.maxCupsPerOrder !== undefined && {
        maxCupsPerOrder: d.maxCupsPerOrder,
      }),
      ...(d.startsAt !== undefined && {
        startsAt: d.startsAt ? new Date(d.startsAt) : null,
      }),
      ...(d.endsAt !== undefined && {
        endsAt: d.endsAt ? new Date(d.endsAt) : null,
      }),
      ...(d.channels !== undefined && {
        channels: d.channels.filter((c): c is PromoChannel =>
          (PROMO_CHANNELS as readonly string[]).includes(c),
        ),
      }),
      ...(d.freeUpsize !== undefined && { freeUpsize: d.freeUpsize }),
      ...(d.freeTopping !== undefined && { freeTopping: d.freeTopping }),
      ...(d.maxUpsizeValue !== undefined && {
        maxUpsizeValue: new Prisma.Decimal(d.maxUpsizeValue),
      }),
      ...(d.maxToppingValue !== undefined && {
        maxToppingValue: new Prisma.Decimal(d.maxToppingValue),
      }),
      ...(d.allowBoth !== undefined && { allowBoth: d.allowBoth }),
    };
  }

  create(d: FreeUpgradeInput) {
    return this.prisma.freeUpgradePromo.create({
      data: this.data(d) as Prisma.FreeUpgradePromoUncheckedCreateInput,
    });
  }

  async update(id: string, d: Partial<FreeUpgradeInput>) {
    await this.mustExist(id);
    return this.prisma.freeUpgradePromo.update({
      where: { id },
      data: this.data(d),
    });
  }

  async remove(id: string) {
    await this.mustExist(id);
    await this.prisma.freeUpgradePromo.delete({ where: { id } });
  }

  private async mustExist(id: string) {
    const p = await this.prisma.freeUpgradePromo.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!p)
      throw new NotFoundException({
        code: 'FREE_UPGRADE_NOT_FOUND',
        message: 'Không tìm thấy chương trình.',
      });
  }

  private cache: { at: number; rows: FreeUpgradePromo[] } | null = null;

  private async activeRows() {
    if (this.cache && Date.now() - this.cache.at < 10_000)
      return this.cache.rows;
    const rows = await this.prisma.freeUpgradePromo.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    });
    this.cache = { at: Date.now(), rows };
    return rows;
  }

  async listLive(now = new Date()) {
    return (await this.activeRows()).filter((p) => isPromoLive(p, now));
  }

  async listLiveFor(channel: PromoChannel, now = new Date()) {
    const winner = (await this.listLive(now)).find((p) =>
      p.channels.includes(channel),
    );
    return winner ? [winner] : [];
  }

  async computeDiscount(
    lines: PromoLine[],
    channel: PromoChannel,
    now = new Date(),
  ) {
    if (lines.length === 0) return 0;
    return calcFreeUpgradeDiscount(lines, await this.listLiveFor(channel, now));
  }

  async publicView() {
    return (await this.listLive()).map((p) => ({
      id: p.id,
      name: p.name,
      freeUpsize: p.freeUpsize,
      freeTopping: p.freeTopping,
      maxUpsizeValue: Number(p.maxUpsizeValue),
      maxToppingValue: Number(p.maxToppingValue),
      maxDrinkPrice: Number(p.maxDrinkPrice),
      maxCupsPerOrder: p.maxCupsPerOrder,
      allowBoth: p.allowBoth,
      startsAt: p.startsAt?.toISOString() ?? null,
      endsAt: p.endsAt?.toISOString() ?? null,
      channels: p.channels,
    }));
  }
}
