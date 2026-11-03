// src/modules/admin/toppings/admin-topping.service.ts
import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { toppingNameKey } from '../../../helper/utils';
import { SetToppingOutOfStockDto } from '../../topping/dto/set-topping-out-of-stock.dto';
import { OOS_TOPPING_KEY } from '../../topping/topping.service';
import { SetToppingRecipeDto } from './dto/set-topping-recipe.dto';
import { RenameToppingDto } from './dto/rename-topping.dto';
import { DeleteToppingDto } from './dto/delete-topping.dto';
import { SetToppingImageDto } from './dto/set-topping-image.dto';
import { findProductIdsByToppingNameKeys } from '../../../helper/topping-recipe';
import { PricingService } from '../../pricing/pricing.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class AdminToppingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly pricingService: PricingService,
  ) {}

  /**
   * Gom mọi tên topping (không trùng lặp, không phân biệt hoa/thường) đang tồn tại
   * trong Product.toppings (JSON) của toàn bộ sản phẩm, kèm trạng thái hết hàng global.
   */
  async listDistinctToppings() {
    const products = await this.prisma.product.findMany({
      select: { toppings: true },
    });

    const seen = new Map<
      string,
      { name: string; imageUrl?: string; productCount: number }
    >();
    for (const p of products) {
      const arr = Array.isArray(p.toppings) ? (p.toppings as any[]) : [];
      const countedInProduct = new Set<string>();
      for (const t of arr) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        const name = String(t?.name ?? '').trim();
        if (!name) continue;
        const key = toppingNameKey(name);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        const img = typeof t?.imageUrl === 'string' ? (t.imageUrl as string) : '';
        const entry = seen.get(key) ?? { name, productCount: 0 };
        if (!entry.imageUrl && img) entry.imageUrl = img;
        if (!countedInProduct.has(key)) {
          entry.productCount++;
          countedInProduct.add(key);
        }
        seen.set(key, entry);
      }
    }

    const [oosRows, recipeRows] = await Promise.all([
      this.prisma.globalOutOfStockTopping.findMany(),
      this.prisma.globalToppingRecipeItem.findMany({
        include: { ingredient: { select: { name: true, unit: true } } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const oosSet = new Set(oosRows.map((r) => r.nameKey));
    const recipeByKey = new Map<string, typeof recipeRows>();
    for (const r of recipeRows) {
      const arr = recipeByKey.get(r.nameKey) ?? [];
      arr.push(r);
      recipeByKey.set(r.nameKey, arr);
    }

    return [...seen.entries()]
      .map(([nameKey, { name, imageUrl, productCount }]) => ({
        nameKey,
        name,
        imageUrl: imageUrl ?? null,
        productCount,
        isOutOfStock: oosSet.has(nameKey),
        recipeItems: (recipeByKey.get(nameKey) ?? []).map((r) => ({
          ingredientId: r.ingredientId,
          ingredientName: r.ingredient.name,
          unit: r.ingredient.unit,
          quantity: Number(r.quantity),
        })),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }

  async setOutOfStock(dto: SetToppingOutOfStockDto) {
    const nameKey = toppingNameKey(dto.name);
    if (!nameKey) {
      throw new BadRequestException({
        message: 'Tên topping không hợp lệ.',
        code: 'TOPPING_NAME_INVALID',
      });
    }
    if (dto.isOutOfStock) {
      await this.prisma.globalOutOfStockTopping.upsert({
        where: { nameKey },
        create: { nameKey, name: dto.name.trim() },
        update: {},
      });
    } else {
      await this.prisma.globalOutOfStockTopping.deleteMany({
        where: { nameKey },
      });
    }
    await this.redis.del(OOS_TOPPING_KEY);
    return { nameKey, isOutOfStock: dto.isOutOfStock };
  }

  async setRecipe(dto: SetToppingRecipeDto) {
    const nameKey = toppingNameKey(dto.name);
    if (!nameKey) {
      throw new BadRequestException({
        message: 'Tên topping không hợp lệ.',
        code: 'TOPPING_NAME_INVALID',
      });
    }
    const items = dto.items.filter((i) => i.quantity > 0);
    const ids = items.map((i) => i.ingredientId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException({
        message:
          'Một nguyên liệu chỉ được xuất hiện 1 lần trong công thức topping.',
        code: 'DUPLICATE_TOPPING_RECIPE_INGREDIENT',
      });
    }
    if (ids.length) {
      const found = await this.prisma.ingredient.count({
        where: { id: { in: ids } },
      });
      if (found !== ids.length) {
        throw new BadRequestException({
          message: 'Có nguyên liệu không tồn tại.',
          code: 'INGREDIENT_NOT_FOUND',
        });
      }
    }

    await this.prisma.$transaction([
      this.prisma.globalToppingRecipeItem.deleteMany({ where: { nameKey } }),
      this.prisma.globalToppingRecipeItem.createMany({
        data: items.map((i) => ({
          nameKey,
          ingredientId: i.ingredientId,
          quantity: new Prisma.Decimal(i.quantity),
        })),
      }),
    ]);

    // Giá vốn của mọi sản phẩm có topping này đổi → tính lại
    const productIds = await findProductIdsByToppingNameKeys(this.prisma, [
      nameKey,
    ]);
    await this.pricingService.recomputeQuietly({ productIds });
    await this.redis.delByPattern('ujcha:products:list:*');
    return { nameKey, count: items.length };
  }

  /**
   * Đổi tên topping trên MỌI sản phẩm (so khớp nameKey). Nếu tên mới trùng 1 topping
   * khác đang có thì gộp: định lượng của topping đích được giữ, trạng thái hết hàng
   * được chuyển theo topping nguồn.
   */
  async rename(dto: RenameToppingDto) {
    const oldKey = toppingNameKey(dto.name);
    const newName = dto.newName.trim().replace(/\s+/g, ' ');
    const newKey = toppingNameKey(newName);
    if (!oldKey || !newKey) {
      throw new BadRequestException({
        message: 'Tên topping không hợp lệ.',
        code: 'TOPPING_NAME_INVALID',
      });
    }

    const products = await this.prisma.product.findMany({
      select: { id: true, toppings: true },
    });
    const touched = products.flatMap((p) => {
      const arr = Array.isArray(p.toppings)
        ? (p.toppings as Record<string, unknown>[])
        : [];
      let changed = false;
      const next = arr.map((t) => {
        if (toppingNameKey(String(t?.name ?? '')) !== oldKey) return t;
        if (t.name === newName) return t;
        changed = true;
        return { ...t, name: newName };
      });
      return changed ? [{ id: p.id, toppings: next }] : [];
    });

    const isMerge = newKey !== oldKey;
    const ops: Prisma.PrismaPromise<unknown>[] = touched.map((p) =>
      this.prisma.product.update({
        where: { id: p.id },
        data: { toppings: p.toppings as Prisma.InputJsonValue },
      }),
    );

    const oos = await this.prisma.globalOutOfStockTopping.findUnique({
      where: { nameKey: oldKey },
    });
    if (oos) {
      if (isMerge) {
        ops.push(
          this.prisma.globalOutOfStockTopping.deleteMany({
            where: { nameKey: oldKey },
          }),
          this.prisma.globalOutOfStockTopping.upsert({
            where: { nameKey: newKey },
            create: { nameKey: newKey, name: newName },
            update: { name: newName },
          }),
        );
      } else {
        ops.push(
          this.prisma.globalOutOfStockTopping.update({
            where: { nameKey: oldKey },
            data: { name: newName },
          }),
        );
      }
    }

    if (isMerge) {
      const targetRecipeCount = await this.prisma.globalToppingRecipeItem.count(
        { where: { nameKey: newKey } },
      );
      ops.push(
        targetRecipeCount > 0
          ? this.prisma.globalToppingRecipeItem.deleteMany({
              where: { nameKey: oldKey },
            })
          : this.prisma.globalToppingRecipeItem.updateMany({
              where: { nameKey: oldKey },
              data: { nameKey: newKey },
            }),
      );
    }

    await this.prisma.$transaction(ops);

    const productIds = touched.map((p) => p.id);
    if (isMerge && productIds.length) {
      await this.pricingService.recomputeQuietly({ productIds });
    }
    await Promise.all([
      this.redis.del(OOS_TOPPING_KEY),
      this.redis.delByPattern('ujcha:products:list:*'),
    ]);
    return { nameKey: newKey, name: newName, updatedProducts: productIds.length };
  }

  /** Gán (hoặc gỡ khi null) ảnh cho topping trên MỌI sản phẩm có topping trùng nameKey. */
  async setImage(dto: SetToppingImageDto) {
    const nameKey = toppingNameKey(dto.name);
    if (!nameKey) {
      throw new BadRequestException({
        message: 'Tên topping không hợp lệ.',
        code: 'TOPPING_NAME_INVALID',
      });
    }
    const imageUrl = dto.imageUrl?.trim() || null;

    const products = await this.prisma.product.findMany({
      select: { id: true, toppings: true },
    });
    const touched = products.flatMap((p) => {
      const arr = Array.isArray(p.toppings)
        ? (p.toppings as Record<string, unknown>[])
        : [];
      let changed = false;
      const next = arr.map((t) => {
        if (toppingNameKey(String(t?.name ?? '')) !== nameKey) return t;
        if ((t.imageUrl ?? null) === imageUrl) return t;
        changed = true;
        if (imageUrl) return { ...t, imageUrl };
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { imageUrl: _drop, ...rest } = t;
        return rest;
      });
      return changed ? [{ id: p.id, toppings: next }] : [];
    });

    if (touched.length) {
      await this.prisma.$transaction(
        touched.map((p) =>
          this.prisma.product.update({
            where: { id: p.id },
            data: { toppings: p.toppings as Prisma.InputJsonValue },
          }),
        ),
      );
      await this.redis.delByPattern('ujcha:products:list:*');
    }
    return { nameKey, imageUrl, updatedProducts: touched.length };
  }

  /**
   * Gỡ topping khỏi MỌI sản phẩm (so khớp nameKey) và dọn cấu hình global đi kèm.
   * Đơn hàng cũ không bị ảnh hưởng vì đã lưu snapshot topping.
   */
  async remove(dto: DeleteToppingDto) {
    const nameKey = toppingNameKey(dto.name);
    if (!nameKey) {
      throw new BadRequestException({
        message: 'Tên topping không hợp lệ.',
        code: 'TOPPING_NAME_INVALID',
      });
    }

    const products = await this.prisma.product.findMany({
      select: { id: true, toppings: true },
    });
    const touched = products.flatMap((p) => {
      const arr = Array.isArray(p.toppings)
        ? (p.toppings as Record<string, unknown>[])
        : [];
      const next = arr.filter(
        (t) => toppingNameKey(String(t?.name ?? '')) !== nameKey,
      );
      return next.length !== arr.length ? [{ id: p.id, toppings: next }] : [];
    });

    await this.prisma.$transaction([
      ...touched.map((p) =>
        this.prisma.product.update({
          where: { id: p.id },
          data: { toppings: p.toppings as Prisma.InputJsonValue },
        }),
      ),
      this.prisma.globalOutOfStockTopping.deleteMany({ where: { nameKey } }),
      this.prisma.globalToppingRecipeItem.deleteMany({ where: { nameKey } }),
    ]);

    const productIds = touched.map((p) => p.id);
    if (productIds.length) {
      await this.pricingService.recomputeQuietly({ productIds });
    }
    await Promise.all([
      this.redis.del(OOS_TOPPING_KEY),
      this.redis.delByPattern('ujcha:products:list:*'),
    ]);
    return { nameKey, updatedProducts: productIds.length };
  }
}
