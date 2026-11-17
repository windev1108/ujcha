import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { Prisma } from '@prisma/client';

export class CreateGroupOrderDto {
  @IsEnum(['delivery', 'pickup', 'table'])
  type: string;

  @IsEnum(['host_pays', 'split'])
  paymentMode: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  deviceId?: string;

  @IsOptional()
  @IsUUID()
  addressId?: string;

  @IsOptional()
  @IsUUID()
  tableId?: string;

  @IsOptional()
  @IsString()
  pickupTime?: string;

  @IsOptional()
  @IsNumber()
  shippingFee?: number;

  @IsOptional()
  @IsString()
  scheduledDeliveryTime?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class JoinGroupOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  guestName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  deviceId?: string;
}

export class GroupOrderItemDto {
  @IsUUID()
  productId: string;

  @IsInt()
  @Min(0)
  quantity: number;

  @IsOptional()
  selectedOptions?: Record<string, string>;

  @IsOptional()
  toppings?: Array<{ toppingId: string; name: string; price: number }>;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}

export class AdminUpdateStatusDto {
  @IsEnum(['collecting', 'locked', 'completed', 'cancelled'])
  status: string;
}

export class UpdateItemsDto {
  @IsString()
  sessionToken: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GroupOrderItemDto)
  items: GroupOrderItemDto[];
}

export class SessionActionDto {
  @IsString()
  sessionToken: string;
}

export class PaymentActionDto {
  @IsString()
  sessionToken: string;

  @IsEnum(['cash', 'bank_transfer'])
  paymentType: string;
}

export class ConfirmPaidDto {
  @IsString()
  sessionToken: string;

  @IsUUID()
  participantId: string;
}

export class InlineAddressDto {
  @IsString() fullAddress: string;
  @IsNumber() lat: number;
  @IsNumber() lng: number;
}

export class SetFulfillmentDto {
  @IsString()
  sessionToken: string;

  @IsEnum(['delivery', 'pickup', 'table'])
  type: string;

  @IsOptional()
  @IsUUID()
  addressId?: string;

  @IsOptional()
  @IsUUID()
  tableId?: string;

  @IsOptional()
  @IsString()
  pickupTime?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  shippingFee?: number;

  @IsOptional()
  @IsEnum(['cash', 'bank_transfer'])
  paymentType?: string;

  @IsOptional()
  @IsEnum(['split', 'host_pays'])
  shippingFeeMode?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => InlineAddressDto)
  inlineAddress?: InlineAddressDto;

  @IsOptional()
  @IsString()
  scheduledDeliveryTime?: string | null;
}

export class KickParticipantDto {
  @IsString()
  sessionToken: string;

  @IsUUID()
  participantId: string;
}

export class LockGroupOrderDto extends SessionActionDto {
  /**
   * Bỏ qua: đơn nhóm không còn dùng điểm UjCha. Giữ field để client cũ còn cache
   * không bị chặn bởi forbidNonWhitelisted.
   */
  @IsOptional()
  @IsInt()
  @Min(0)
  pointsToUse?: number;
}

export type GroupOrderFull = Prisma.GroupOrderGetPayload<{
  include: {
    participants: {
      include: {
        user: { select: { id: true; name: true; avatar: true } };
        items: {
          include: {
            product: {
              select: {
                id: true;
                name: true;
                nameTranslation: true;
                imageUrls: true;
                price: true;
                optionGroups: true;
              };
            };
          };
        };
      };
    };
    address: { select: { id: true; fullAddress: true } };
    table: { select: { id: true; name: true; area: true } };
    order: { select: { id: true; paymentCode: true; status: true } };
  };
}>;


export class AdminListGroupOrdersQueryDto {
  @IsOptional()
  @IsIn(['collecting', 'locked', 'completed', 'cancelled'])
  status?: 'collecting' | 'locked' | 'completed' | 'cancelled';

  @IsOptional()
  @IsIn(['split', 'host_pays'])
  paymentMode?: 'split' | 'host_pays';

  @IsOptional()
  @IsIn(['delivery', 'pickup', 'table'])
  type?: 'delivery' | 'pickup' | 'table';

  @IsOptional()
  @IsIn(['cash', 'bank_transfer'])
  paymentType?: 'cash' | 'bank_transfer';

  /** Tìm theo token hoặc tên host */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  /** YYYY-MM-DD (theo giờ VN), lọc theo createdAt */
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class OpenCollectionDto extends SessionActionDto {
  @IsString()
  @MaxLength(40)
  bankCode: string;

  @IsString()
  @MaxLength(40)
  accountNumber: string;

  @IsString()
  @MaxLength(60)
  accountName: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  walletQr?: string;
}

export class ConfirmCollectionEntryDto extends SessionActionDto {
  @IsBoolean()
  paid: boolean;
}

export class PublishCollectionSheetDto extends SessionActionDto {
  @IsBoolean()
  withQr: boolean;

  /** Bỏ trống thì giữ kiểu đang dùng (mặc định QR riêng từng người). */
  @IsOptional()
  @IsIn(['per_member', 'single'])
  qrMode?: 'per_member' | 'single';
}
