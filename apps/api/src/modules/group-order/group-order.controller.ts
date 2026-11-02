import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt.guard';
import { GroupOrderGateway } from './group-order.gateway';
import { GroupOrderService } from './group-order.service';
import { GroupCollectionService } from './group-collection.service';
import {
  ConfirmCollectionEntryDto,
  ConfirmPaidDto,
  CreateGroupOrderDto,
  JoinGroupOrderDto,
  KickParticipantDto,
  LockGroupOrderDto,
  OpenCollectionDto,
  PublishCollectionSheetDto,
  PaymentActionDto,
  SessionActionDto,
  SetFulfillmentDto,
  UpdateItemsDto,
} from './dto/group-order.dto';

@ApiTags('group-orders')
@Controller('group-orders')
export class GroupOrderController {
  constructor(
    private readonly service: GroupOrderService,
    private readonly gateway: GroupOrderGateway,
    private readonly collections: GroupCollectionService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Get('my')
  getMyActiveSessions(@Req() req: any) {
    return this.service.findActiveByUser(req.user.userId as string);
  }

  @UseGuards(JwtAuthGuard)
  @Post()
  async create(@Req() req: any, @Body() dto: CreateGroupOrderDto) {
    const result = await this.service.create(req.user.userId as string, dto);
    return result;
  }

  @UseGuards(JwtAuthGuard)
  @Get('me/payout-profile')
  getPayoutProfile(@Req() req: any) {
    return this.collections.getPayoutProfile(req.user.userId as string);
  }

  /** Tự xác nhận bằng SePay (cấu hình 1 lần cho mọi đơn nhóm): tạo URL webhook + API key. Gọi lại = key mới. */
  @UseGuards(JwtAuthGuard)
  @Post('me/payout-profile/sepay')
  @HttpCode(200)
  enableAutoConfirm(@Req() req: any) {
    return this.collections.enableAutoConfirm(req.user.userId as string);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('me/payout-profile/sepay')
  disableAutoConfirm(@Req() req: any) {
    return this.collections.disableAutoConfirm(req.user.userId as string);
  }

  @Get(':token')
  getState(@Param('token') token: string) {
    return this.service.findByToken(token);
  }

  @UseGuards(OptionalJwtAuthGuard)
  @Post(':token/join')
  @HttpCode(200)
  async join(
    @Param('token') token: string,
    @Req() req: any,
    @Body() dto: JoinGroupOrderDto,
  ) {
    const userId: string | null = req.user?.userId ?? null;
    const result = await this.service.join(token, userId, dto);
    if (!result.alreadyJoined) {
      const state = await this.service.findByToken(token);
      this.gateway.broadcast(token, state);
    }
    return result;
  }

  @Put(':token/items')
  async updateItems(
    @Param('token') token: string,
    @Body() dto: UpdateItemsDto,
  ) {
    const state = await this.service.updateItems(
      token,
      dto.sessionToken,
      dto.items,
    );
    this.gateway.broadcast(token, state);
    return state;
  }

  @Post(':token/ready')
  @HttpCode(200)
  async markReady(
    @Param('token') token: string,
    @Body() dto: SessionActionDto,
  ) {
    const state = await this.service.markReady(token, dto.sessionToken);
    this.gateway.broadcast(token, state);
    return state;
  }

  @Post(':token/lock')
  @HttpCode(200)
  async lock(@Param('token') token: string, @Body() dto: LockGroupOrderDto) {
    const state = await this.service.lock(token, dto.sessionToken);
    this.gateway.broadcast(token, state);
    return state;
  }

  @Post(':token/unlock')
  @HttpCode(200)
  async unlock(@Param('token') token: string, @Body() dto: SessionActionDto) {
    const state = await this.service.unlock(token, dto.sessionToken);
    this.gateway.broadcast(token, state);
    return state;
  }

  @Patch(':token/fulfillment')
  @HttpCode(200)
  async setFulfillment(
    @Param('token') token: string,
    @Body() dto: SetFulfillmentDto,
  ) {
    const state = await this.service.setFulfillment(
      token,
      dto.sessionToken,
      dto,
    );
    this.gateway.broadcast(token, state);
    return state;
  }

  @Post(':token/checkout')
  @HttpCode(200)
  async checkoutHostPays(
    @Param('token') token: string,
    @Body() dto: PaymentActionDto,
  ) {
    const result = await this.service.checkoutHostPays(
      token,
      dto.sessionToken,
      dto.paymentType,
    );
    this.gateway.broadcast(token, result.groupOrder);
    return result;
  }

  @Post(':token/init-host-bank-transfer')
  @HttpCode(200)
  async initHostBankTransfer(
    @Param('token') token: string,
    @Body() dto: SessionActionDto,
  ) {
    const state = await this.service.initHostBankTransfer(
      token,
      dto.sessionToken,
    );
    this.gateway.broadcast(token, state);
    return state;
  }

  @Post(':token/split-payment')
  @HttpCode(200)
  async initSplitPayment(
    @Param('token') token: string,
    @Body() dto: PaymentActionDto,
  ) {
    const state = await this.service.initSplitPayment(
      token,
      dto.sessionToken,
      dto.paymentType,
    );
    this.gateway.broadcast(token, state);
    return state;
  }

  @Post(':token/dissolve')
  @HttpCode(200)
  async dissolveGroupOrder(
    @Param('token') token: string,
    @Body() dto: SessionActionDto,
  ) {
    const state = await this.service.dissolveGroupOrder(
      token,
      dto.sessionToken,
    );
    this.gateway.broadcastDissolved(token);
    this.gateway.broadcast(token, state);
    return state;
  }

  @Post(':token/kick')
  @HttpCode(200)
  async kickParticipant(
    @Param('token') token: string,
    @Body() dto: KickParticipantDto,
  ) {
    const result = await this.service.kickParticipant(
      token,
      dto.sessionToken,
      dto.participantId,
    );
    this.gateway.broadcastKick(token, result.kicked);
    this.gateway.broadcast(token, result.groupOrder);
    return result.groupOrder;
  }

  @Post(':token/leave')
  @HttpCode(200)
  async leaveGroupOrder(
    @Param('token') token: string,
    @Body() dto: SessionActionDto,
  ) {
    const result = await this.service.leaveGroupOrder(token, dto.sessionToken);
    this.gateway.broadcastLeave(token, result.leaverName);
    this.gateway.broadcast(token, result.groupOrder);
    return result.groupOrder;
  }

  @Post(':token/confirm-paid')
  @HttpCode(200)
  async confirmPaid(
    @Param('token') token: string,
    @Body() dto: ConfirmPaidDto,
  ) {
    const state = await this.service.confirmParticipantPaid(
      token,
      dto.participantId,
      dto.sessionToken,
    );
    this.gateway.broadcast(token, state);
    return state;
  }

  @Post(':token/checkout-split-cash')
  @HttpCode(200)
  async checkoutSplitCash(
    @Param('token') token: string,
    @Body() dto: LockGroupOrderDto,
  ) {
    const result = await this.service.checkoutSplitCash(
      token,
      dto.sessionToken,
    );
    this.gateway.broadcast(token, result.groupOrder);
    return result;
  }

  /** Cấu hình công khai; chỉnh sửa chỉ qua /admin/group-orders/config (AdminJwtGuard). */
  @Get('config/discount')
  getConfig() {
    return this.service.getPublicConfig();
  }

  @Get(':token/collection')
  getCollection(@Param('token') token: string) {
    return this.collections.get(token);
  }

  @Post(':token/collection')
  @HttpCode(200)
  openCollection(@Param('token') token: string, @Body() dto: OpenCollectionDto) {
    return this.collections.open(token, dto.sessionToken, dto);
  }

  @Post(':token/collection/entries/:entryId/claim')
  @HttpCode(200)
  claimCollectionEntry(
    @Param('token') token: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
  ) {
    return this.collections.claim(token, entryId);
  }

  @Post(':token/collection/entries/:entryId/confirm')
  @HttpCode(200)
  confirmCollectionEntry(
    @Param('token') token: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: ConfirmCollectionEntryDto,
  ) {
    return this.collections.confirm(token, dto.sessionToken, entryId, dto.paid);
  }

  /** Chủ nhóm xoá phòng thu tiền — bảng Google Sheet đi kèm cũng bị xoá. */
  @Post(':token/collection/delete')
  @HttpCode(200)
  deleteCollection(@Param('token') token: string, @Body() dto: SessionActionDto) {
    return this.collections.remove(token, dto.sessionToken);
  }

  @Post(':token/collection/sheet')
  @HttpCode(200)
  publishCollectionSheet(
    @Param('token') token: string,
    @Body() dto: PublishCollectionSheetDto,
  ) {
    return this.collections.publishSheet(token, dto.sessionToken, dto.withQr, dto.qrMode);
  }

  @Get(':token/collection/export')
  async exportCollection(
    @Param('token') token: string,
    @Query('sessionToken') sessionToken: string,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.collections.exportXlsx(token, sessionToken ?? '');
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }
}
