import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { collectionSheetTitle, GroupCollectionService, normalizeAccountName, sheetCleanupReason } from './group-collection.service';

const GO = {
  id: 'g1',
  token: 'tok',
  status: 'completed',
  paymentMode: 'host_pays',
  orderId: 'o1',
  hostUserId: 'u-host',
  shareDiscount: false,
  order: { paymentCode: 'UJCHA-1', status: 'completed' },
};

function setup(entries: Array<Record<string, unknown>>, participants: Array<Record<string, unknown>>) {
  const created: Array<Record<string, unknown>> = [];
  const updated: Array<Record<string, unknown>> = [];
  const prisma = {
    groupOrder: { findUnique: jest.fn().mockResolvedValue(GO) },
    groupCollection: {
      findUnique: jest.fn().mockResolvedValue({ id: 'c1', entries, updatedAt: new Date() }),
    },
    groupCollectionEntry: {
      create: jest.fn(({ data }) => {
        created.push(data);
        return data;
      }),
      update: jest.fn(({ where, data }) => {
        updated.push({ id: where.id, ...data });
        return data;
      }),
      updateMany: jest.fn(({ where, data }) => {
        updated.push({ id: where.id, ...data });
        return { count: 1 };
      }),
    },
    hostPayoutProfile: {
      findUnique: jest.fn().mockResolvedValue(null),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    groupOrderParticipantItem: {
      findMany: jest.fn().mockResolvedValue([
        {
          participantId: 'm1',
          quantity: 2,
          selectedOptions: { Size: 'Size M', Đá: 'Có đá' },
          toppingsJson: [{ name: 'Trân châu', price: 5000 }],
          product: { name: 'Cacao Kem Muối' },
        },
      ]),
    },
  };
  const groupOrders = {
    fetchSerializedState: jest.fn().mockResolvedValue({ participants }),
    resolveParticipant: jest.fn(),
  };
  const gateway = { broadcastCollection: jest.fn() };
  const sheets = { enabled: false };
  const service = new GroupCollectionService(prisma as never, groupOrders as never, gateway as never, sheets as never);
  return { service, created, updated, groupOrders, prisma };
}

describe('GroupCollectionService', () => {
  it('creates one entry per paying member and never bills the host', async () => {
    const { service, created } = setup([], [
      { id: 'h', isHost: true, name: 'Host', contribution: -5000 },
      { id: 'm1', isHost: false, name: 'Phú', contribution: 46_000 },
      { id: 'm2', isHost: false, name: 'Lan', contribution: 0 },
    ]);
    await service.syncEntries('tok');
    expect(created).toHaveLength(1);
    expect(created[0]).toEqual(expect.objectContaining({ participantId: 'm1', name: 'Phú' }));
    expect(Number(created[0].amount)).toBe(46_000);
    expect(String(created[0].code)).toMatch(/^UJ[A-Z2-9]{6}$/);
  });

  it('follows new amounts after the host toggles discount sharing, but keeps paid entries', async () => {
    const { service, updated } = setup(
      [
        { id: 'e1', participantId: 'm1', name: 'Phú', amount: new Prisma.Decimal(50_000), status: 'pending' },
        { id: 'e2', participantId: 'm2', name: 'Lan', amount: new Prisma.Decimal(30_000), status: 'paid' },
      ],
      [
        { id: 'm1', isHost: false, name: 'Phú', contribution: 45_000 },
        { id: 'm2', isHost: false, name: 'Lan', contribution: 27_000 },
      ],
    );
    await service.syncEntries('tok');
    expect(updated).toEqual([expect.objectContaining({ id: 'e1' })]);
    expect(Number(updated[0].amount)).toBe(45_000);
  });

  it('only lets the host confirm a payment', async () => {
    const { service, groupOrders } = setup([], []);
    groupOrders.resolveParticipant.mockResolvedValue({ go: GO, participant: { isHost: false } });
    await expect(service.confirm('tok', 'member-session', 'e1', true)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('names the shared sheet by group creation date (Vietnam time) and order code', () => {
    // 18:30 UTC ngày 28 = 01:30 ngày 29 giờ Việt Nam
    expect(collectionSheetTitle(new Date('2026-10-28T18:30:00.000Z'), 'UJCHA-FE700225')).toBe(
      'Thu tiền nhóm 29-10-2026 - UJCHA-FE700225',
    );
  });

  const entry = (over: Record<string, unknown>) => ({
    id: 'e1',
    participantId: 'm1',
    name: 'Phú',
    code: 'UJABCDEF',
    amount: new Prisma.Decimal(19_000),
    paidAmount: new Prisma.Decimal(0),
    status: 'pending',
    claimedAt: null,
    paidAt: null,
    sheetTick: null,
    ...over,
  });

  function withSheet(entries: Array<Record<string, unknown>>, ticks: unknown[][], sheetQrMode = 'per_member') {
    const ctx = setup([], []);
    ctx.prisma.groupCollection.findUnique.mockResolvedValue({
      id: 'c1',
      sheetId: 'sheet-1',
      sheetWithQr: true,
      sheetQrMode,
      bankCode: 'MB',
      accountNumber: '0123456789',
      accountName: 'Host',
      entries,
      updatedAt: new Date(),
    });
    const sheets = (ctx.service as unknown as { sheets: Record<string, jest.Mock> }).sheets;
    sheets.getValues = jest.fn().mockResolvedValue(ticks);
    sheets.replaceValues = jest.fn();
    sheets.batchUpdate = jest.fn();
    sheets.sheetIds = jest.fn().mockResolvedValue([0]);
    sheets.rowGroups = jest.fn().mockResolvedValue([]);
    sheets.setLinkRole = jest.fn();
    sheets.protectedRanges = jest
      .fn()
      .mockResolvedValue([{ protectedRangeId: 7, unprotectedRanges: [{ sheetId: 0, startRowIndex: 6, startColumnIndex: 6, endColumnIndex: 7 }] }]);
    const sync = () => (ctx.service as unknown as { syncSheetNow: (t: string) => Promise<void> }).syncSheetNow('tok');
    return { ...ctx, sheets, sync };
  }

  // Bố cục cột của sheet: A–D chữ, 1 cột link QR, rồi nội dung / tick / trạng thái / giờ xác nhận.
  const COL = { qr: 4, content: 5, tick: 6, status: 7, paidAt: 8 };
  const PAID_LAN = { id: 'e2', participantId: 'm2', name: 'Lan', code: 'UJLANLAN', status: 'paid', paidAmount: new Prisma.Decimal(19_000), paidAt: new Date() };

  type Req = {
    updateCells?: { start: { rowIndex: number; columnIndex: number }; rows: Array<{ values: Array<{ userEnteredFormat?: { textFormat?: { link?: { uri: string } } } }> }> };
    repeatCell?: { range: { startRowIndex: number; startColumnIndex?: number }; cell: { userEnteredFormat?: { textFormat?: { link?: { uri: string } } } } };
    updateDimensionProperties?: { range: { dimension: string; startIndex: number }; properties: { hiddenByUser?: boolean } };
  };
  const lastRequests = (sheets: Record<string, jest.Mock>) => sheets.batchUpdate.mock.calls.at(-1)![1] as Req[];
  const qrColumnHidden = (reqs: Req[]) =>
    reqs.find((r) => r.updateDimensionProperties?.range.dimension === 'COLUMNS' && r.updateDimensionProperties.range.startIndex === COL.qr)!
      .updateDimensionProperties!.properties.hiddenByUser;

  it('lists each member on one row with item names only and two tick columns', async () => {
    const { sheets, sync } = withSheet([entry({}), entry(PAID_LAN)], []);
    await sync();
    const rows = sheets.replaceValues.mock.calls[0][2] as unknown[][];
    expect(rows[5][0]).toBe('STT');
    expect(rows[5][COL.qr]).toBe('Mã QR');
    expect(rows[5][COL.tick]).toBe('Tôi đã chuyển');
    expect(rows[5][COL.status]).toBe('Chủ nhóm đã nhận');

    const [phu, lan] = [rows[6], rows[7]];
    expect(rows).toHaveLength(8);
    expect(phu[2]).toBe('2× Cacao Kem Muối');
    expect(phu[COL.qr]).toBe('📱 Mở mã QR');
    expect(phu[COL.content]).toBe('UJABCDEF PHU');
    expect(phu[COL.tick]).toBe(false);
    expect(phu[COL.status]).toBe(false);
    expect(lan[1]).toBe('Lan');
    expect(lan[COL.qr]).toBe('');
    expect(lan[COL.tick]).toBe(true);
    expect(lan[COL.status]).toBe(true);
    expect(rows[2]).toEqual([null, 'Đã nhận', 19_000, expect.stringMatching(/^1\/2 người · cập nhật /)]);
  });

  it('turns the sheet view-only and lets the bank webhook drive the status when auto-confirm is on', async () => {
    const { sheets, sync, prisma } = withSheet(
      [
        entry({}),
        entry({ id: 'e2', participantId: 'm2', name: 'Lan', code: 'UJLANLAN', paidAmount: new Prisma.Decimal(9_000) }),
        entry({ id: 'e3', participantId: 'm3', name: 'Minh', code: 'UJMINHMI', status: 'paid', confirmedBy: 'auto', paidAmount: new Prisma.Decimal(19_000), paidAt: new Date() }),
      ],
      [],
    );
    (prisma as unknown as { hostPayoutProfile: { findUnique: jest.Mock } }).hostPayoutProfile.findUnique.mockResolvedValue({
      webhookToken: 't',
      webhookSecret: 's',
    });
    await sync();
    expect(sheets.setLinkRole).toHaveBeenCalledWith('sheet-1', 'reader');
    // Không ai sửa được bảng → không đọc tick.
    expect(sheets.getValues).not.toHaveBeenCalled();
    const rows = sheets.replaceValues.mock.calls[0][2] as unknown[][];
    expect(rows[0][2]).toContain('bảng chỉ để xem');
    expect(rows[5][COL.tick]).toBe('Trạng thái');
    expect(rows[5][COL.paidAt]).toBe('Hệ thống tự động xác nhận lúc');
    expect(rows[6][COL.tick]).toBe('⏳ Chờ chuyển khoản');
    expect(rows[7][COL.tick]).toBe('⚠️ Còn thiếu 10.000đ');
    expect(rows[8][COL.tick]).toBe('✅ Đã nhận');
    expect(rows[8][COL.status]).toBe(19_000);
    expect(rows[8][COL.paidAt]).not.toContain('chủ nhóm');
    expect(JSON.stringify(sheets.batchUpdate.mock.calls.at(-1)![1])).not.toContain('BOOLEAN');
  });

  it('opens the sheet for ticking again (link can edit) when auto-confirm is off', async () => {
    const { sheets, sync } = withSheet([entry({})], []);
    await sync();
    expect(sheets.setLinkRole).toHaveBeenCalledWith('sheet-1', 'writer');
    const rows = sheets.replaceValues.mock.calls[0][2] as unknown[][];
    expect(rows[5][COL.paidAt]).toBe('Chủ nhóm nhận lúc');
  });

  it('links each unpaid member row to their own QR page (amount filled in)', async () => {
    const { sheets, sync } = withSheet([entry({}), entry(PAID_LAN)], []);
    await sync();
    const reqs = lastRequests(sheets);
    const links = reqs.find((r) => r.updateCells?.start.columnIndex === COL.qr)!.updateCells!;
    expect(links.start.rowIndex).toBe(6);
    expect(links.rows[0].values[0].userEnteredFormat!.textFormat!.link!.uri).toBe(
      'http://localhost:3000/group-order/tok/collect/qr?code=UJABCDEF',
    );
    expect(links.rows[1].values[0]).toEqual({});
    expect(qrColumnHidden(reqs)).toBe(false);
    // Không còn vẽ QR bằng màu ô.
    expect(JSON.stringify(reqs)).not.toContain('"red":0,"green":0,"blue":0');
  });

  it('puts one shared QR link on the account line when the host picks a single bank QR', async () => {
    const { sheets, sync } = withSheet([entry({})], [], 'single');
    await sync();
    const rows = sheets.replaceValues.mock.calls[0][2] as unknown[][];
    expect(rows[1][2]).toBe('MB · 0123456789 · Host   📱 Bấm để mở mã QR');
    expect(rows[6][COL.qr]).toBe('');
    const reqs = lastRequests(sheets);
    const account = reqs.find((r) => r.repeatCell?.range.startRowIndex === 1 && r.repeatCell.range.startColumnIndex === 2)!;
    expect(account.repeatCell!.cell.userEnteredFormat!.textFormat!.link!.uri).toBe('http://localhost:3000/group-order/tok/collect/qr');
    expect(reqs.some((r) => r.updateCells?.start.columnIndex === COL.qr)).toBe(false);
    expect(qrColumnHidden(reqs)).toBe(true);
  });

  it('moves the tickable column of a sheet made with an older layout', async () => {
    const { sheets, sync } = withSheet([entry({})], []);
    sheets.protectedRanges.mockResolvedValue([
      { protectedRangeId: 7, unprotectedRanges: [{ sheetId: 0, startRowIndex: 6, startColumnIndex: 50, endColumnIndex: 51 }] },
    ]);
    await sync();
    expect(sheets.batchUpdate.mock.calls[0][1]).toEqual([
      {
        updateProtectedRange: {
          protectedRange: {
            protectedRangeId: 7,
            unprotectedRanges: [{ sheetId: 0, startRowIndex: 6, startColumnIndex: COL.tick, endColumnIndex: COL.tick + 1 }],
          },
          fields: 'unprotectedRanges',
        },
      },
    ]);
  });

  it('rewrites a sheet that still has the old painted-QR row groups', async () => {
    const { sheets, sync, service, prisma } = withSheet([entry({})], [sheetRow('Phú', 'UJABCDEF', false, { [COL.content]: 'UJABCDEF PHU' })]);
    sheets.rowGroups.mockResolvedValue([{ range: { startIndex: 7, endIndex: 32 }, collapsed: true }]);
    const c = await prisma.groupCollection.findUnique();
    const pulled = await (service as unknown as { pullTicks: (c: unknown) => Promise<{ tampered: boolean }> }).pullTicks(c);
    expect(pulled.tampered).toBe(true);
    await sync();
    expect(lastRequests(sheets)[0]).toEqual({
      deleteDimensionGroup: { range: { sheetId: 0, dimension: 'ROWS', startIndex: 7, endIndex: 32 } },
    });
  });

  /** Một dòng đầu khối của một người, đúng như server đã ghi. */
  const sheetRow = (name: string, code: string, tick: boolean, over: Partial<Record<number, unknown>> = {}) => {
    const row: unknown[] = [];
    row[0] = 1;
    row[1] = name;
    row[2] = '';
    row[3] = 19_000;
    row[COL.content] = `${code} ${name.toUpperCase()}`;
    row[COL.tick] = tick;
    row[COL.status] = false;
    for (const [i, v] of Object.entries(over)) row[Number(i)] = v;
    return row;
  };

  const statusChanges = (updated: Array<Record<string, unknown>>) => updated.filter((u) => 'status' in u);

  it('picks up ticks members made in the sheet, wherever their row ended up', async () => {
    const { sync, updated, sheets } = withSheet(
      [entry({ sheetTick: false }), entry({ id: 'e2', name: 'Lan', code: 'UJLANLAN', status: 'claimed', sheetTick: true })],
      [sheetRow('Phu', 'UJABCDEF', true), [], [], [], sheetRow('Lan', 'UJLANLAN', false)],
    );
    await sync();
    expect(sheets.getValues).toHaveBeenCalledWith('sheet-1', 'Thu tiền!A7:I', 'FORMULA');
    expect(statusChanges(updated)).toEqual([
      expect.objectContaining({ id: 'e1', status: 'claimed', sheetTick: true }),
      expect.objectContaining({ id: 'e2', status: 'pending', claimedAt: null, sheetTick: false }),
    ]);
  });

  it('keeps a "paid" claim made in the app even though the sheet box is still unticked', async () => {
    // Thành viên bấm "Tôi đã chuyển khoản" trong app: ô trên bảng vẫn là giá trị cũ hệ thống ghi (false).
    const { sync, updated, sheets } = withSheet(
      [entry({ status: 'claimed', sheetTick: false }), entry({ id: 'e2', name: 'Lan', code: 'UJLANLAN', status: 'claimed' })],
      [sheetRow('Phu', 'UJABCDEF', false), [], [], [], sheetRow('Lan', 'UJLANLAN', false)],
    );
    await sync();
    expect(statusChanges(updated)).toEqual([]);
    const rows = sheets.replaceValues.mock.calls[0][2] as unknown[][];
    expect(rows[6][COL.tick]).toBe(true);
    // Ghi nhớ giá trị vừa ghi để lần đọc sau không hiểu nhầm.
    expect(updated).toContainEqual(expect.objectContaining({ id: { in: ['e1', 'e2'] }, sheetTick: true }));
  });

  it('flags a sheet whose name, amount or rows were edited so it gets rewritten', async () => {
    const pull = async (rows: unknown[][]) => {
      const { service, prisma } = withSheet([], rows);
      const c = await prisma.groupCollection.findUnique();
      c.entries = [entry({ name: 'Phu' })];
      return (service as unknown as { pullTicks: (c: unknown) => Promise<{ tampered: boolean }> }).pullTicks(c);
    };
    expect((await pull([sheetRow('Phu', 'UJABCDEF', false), [], []])).tampered).toBe(false);
    expect((await pull([sheetRow('Phu', 'UJABCDEF', false, { 3: 1 })])).tampered).toBe(true);
    expect((await pull([sheetRow('Phu', 'UJABCDEF', false), ['', 'Kẻ lạ']])).tampered).toBe(true);
    expect((await pull([])).tampered).toBe(true);
  });
  describe('delete room', () => {
    function withRoom(sheetId: string | null) {
      const ctx = setup([], []);
      ctx.prisma.groupCollection.findUnique.mockResolvedValue({ id: 'c1', sheetId });
      (ctx.prisma.groupCollection as Record<string, jest.Mock>).delete = jest.fn();
      const sheets = (ctx.service as unknown as { sheets: Record<string, jest.Mock> }).sheets;
      sheets.trash = jest.fn();
      jest.spyOn(ctx.service, 'get').mockResolvedValue({ canOpen: true, sheetsEnabled: true, collection: null } as never);
      return { ...ctx, sheets };
    }

    it('trashes the shared sheet, then deletes the room and its entries', async () => {
      const { service, groupOrders, prisma, sheets } = withRoom('sheet-1');
      groupOrders.resolveParticipant.mockResolvedValue({ go: GO, participant: { isHost: true } });
      const view = await service.remove('tok', 'host-session');
      expect(sheets.trash).toHaveBeenCalledWith('sheet-1');
      expect((prisma.groupCollection as Record<string, jest.Mock>).delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
      expect(view.collection).toBeNull();
    });

    it('keeps the room when the sheet cannot be deleted, so the host can retry', async () => {
      const { service, groupOrders, prisma, sheets } = withRoom('sheet-1');
      groupOrders.resolveParticipant.mockResolvedValue({ go: GO, participant: { isHost: true } });
      sheets.trash.mockRejectedValue(new Error('Google down'));
      await expect(service.remove('tok', 'host-session')).rejects.toThrow('Google down');
      expect((prisma.groupCollection as Record<string, jest.Mock>).delete).not.toHaveBeenCalled();
    });

    it('lets only the host delete the room', async () => {
      const { service, groupOrders, prisma } = withRoom(null);
      groupOrders.resolveParticipant.mockResolvedValue({ go: GO, participant: { isHost: false } });
      await expect(service.remove('tok', 'member-session')).rejects.toBeInstanceOf(ForbiddenException);
      expect((prisma.groupCollection as Record<string, jest.Mock>).delete).not.toHaveBeenCalled();
    });
  });

  describe('sheet cleanup', () => {
    const NOW = new Date('2026-11-10T03:00:00.000Z');
    const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 60 * 60 * 1000);
    const col = (over: Record<string, unknown> = {}) => ({
      createdAt: daysAgo(5),
      entries: [
        { status: 'paid', paidAt: daysAgo(4) },
        { status: 'paid', paidAt: daysAgo(3) },
      ],
      groupOrder: { status: 'completed', order: { status: 'completed' } },
      ...over,
    }) as Parameters<typeof sheetCleanupReason>[0];

    it('removes the sheet 3 days after the last member was confirmed', () => {
      expect(sheetCleanupReason(col(), NOW)).toBe('đã thu xong 3 ngày');
      expect(
        sheetCleanupReason(col({ entries: [{ status: 'paid', paidAt: daysAgo(4) }, { status: 'paid', paidAt: daysAgo(2) }] }), NOW),
      ).toBeNull();
    });

    it('keeps the sheet while someone still owes money, up to 30 days', () => {
      const owing = { entries: [{ status: 'paid', paidAt: daysAgo(10) }, { status: 'claimed', paidAt: null }] };
      expect(sheetCleanupReason(col({ ...owing, createdAt: daysAgo(29) }), NOW)).toBeNull();
      expect(sheetCleanupReason(col({ ...owing, createdAt: daysAgo(30) }), NOW)).toBe('quá 30 ngày');
    });

    it('removes the sheet right away when the order or group is cancelled', () => {
      const fresh = { createdAt: daysAgo(0), entries: [{ status: 'pending', paidAt: null }] };
      expect(sheetCleanupReason(col({ ...fresh, groupOrder: { status: 'completed', order: { status: 'cancelled' } } }), NOW)).toBe('đơn đã huỷ');
      expect(sheetCleanupReason(col({ ...fresh, groupOrder: { status: 'cancelled', order: null } }), NOW)).toBe('đơn đã huỷ');
      expect(sheetCleanupReason(col(fresh), NOW)).toBeNull();
    });

    it('trashes due sheets, keeps the collection data and marks when it was cleaned', async () => {
      const { service, prisma } = setup([], []);
      const p = prisma as unknown as Record<string, Record<string, jest.Mock>>;
      p.groupCollection.findMany = jest.fn().mockResolvedValue([
        { id: 'c-done', sheetId: 'S-done', ...col(), groupOrder: { token: 't1', status: 'completed', order: { status: 'completed' } } },
        { id: 'c-open', sheetId: 'S-open', ...col({ createdAt: daysAgo(1), entries: [{ status: 'pending', paidAt: null }] }), groupOrder: { token: 't2', status: 'completed', order: { status: 'completed' } } },
      ]);
      p.groupCollection.update = jest.fn();
      const sheets = (service as unknown as { sheets: Record<string, unknown> }).sheets;
      sheets.enabled = true;
      sheets.trash = jest.fn();
      (service as unknown as { get: jest.Mock }).get = jest.fn().mockResolvedValue({});

      await service.cleanupSheets(NOW);

      expect(sheets.trash).toHaveBeenCalledTimes(1);
      expect(sheets.trash).toHaveBeenCalledWith('S-done');
      expect(p.groupCollection.update).toHaveBeenCalledWith({
        where: { id: 'c-done' },
        data: { sheetId: null, sheetUrl: null, sheetDeletedAt: NOW },
      });
    });
  });
});

describe('normalizeAccountName', () => {
  it('writes the holder name the way banks show it: upper case, no accents', () => {
    expect(normalizeAccountName('  Nguyễn   Văn Đức 9 ')).toBe('NGUYEN VAN DUC');
  });
});

describe('SePay webhook of the host (auto-confirm)', () => {
  const KEY = 'secret-key-123';
  const PROFILE = { id: 'p1', userId: 'u-host', webhookToken: 'wh-tok', webhookSecret: KEY };
  const payload = (over: Record<string, unknown> = {}) => ({
    id: 9001,
    transferType: 'in',
    transferAmount: 19_000,
    content: 'MBVCB.123 UJABCDEF PHU chuyen tien',
    accountNumber: '0123456789',
    transactionDate: '2026-11-02 14:02:37',
    ...over,
  });

  function withHost(entryOver: Record<string, unknown> = {}) {
    const ctx = setup([], []);
    const entry = {
      id: 'e1',
      code: 'UJABCDEF',
      amount: new Prisma.Decimal(19_000),
      paidAmount: new Prisma.Decimal(0),
      status: 'pending',
      claimedAt: null,
      ...entryOver,
    };
    const p = ctx.prisma as unknown as Record<string, Record<string, jest.Mock>> & { $transaction: jest.Mock };
    p.hostPayoutProfile.findUnique.mockResolvedValue(PROFILE);
    p.groupCollection.findMany = jest.fn().mockResolvedValue([
      { id: 'c1', bankCode: 'MB', accountNumber: '0123456789', entries: [entry], groupOrder: { token: 'tok' } },
    ]);
    p.groupCollectionTransaction = { create: jest.fn() };
    p.groupCollectionEntry.findUniqueOrThrow = jest.fn().mockResolvedValue(entry);
    p.$transaction = jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn(p));
    const broadcast = jest.spyOn(ctx.service as unknown as { broadcast: () => Promise<unknown> }, 'broadcast').mockResolvedValue({});
    const hook = (body: Record<string, unknown>, auth = `Apikey ${KEY}`) =>
      ctx.service.handleHostWebhook('wh-tok', auth, body as never);
    return { ...ctx, p, broadcast, hook };
  }

  it('rejects calls without the host API key', async () => {
    const { hook, updated } = withHost();
    await expect(hook(payload(), 'Apikey wrong')).rejects.toThrow('Unauthorized');
    expect(updated).toEqual([]);
  });

  it('marks the member paid when the transfer note carries their code, and refreshes the room + sheet', async () => {
    const { hook, updated, p, broadcast } = withHost({ status: 'claimed', claimedAt: new Date(0) });
    await expect(hook(payload())).resolves.toEqual({ success: true, message: 'Collection entry updated' });
    expect(p.groupCollectionTransaction.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ providerTxId: '9001', entryId: 'e1', transactionDate: new Date('2026-11-02T07:02:37Z') }),
    });
    expect(updated).toContainEqual(expect.objectContaining({ id: 'e1', status: 'paid', confirmedBy: 'auto' }));
    expect(broadcast).toHaveBeenCalledWith('tok');
  });

  it('matches the code even when the bank strips spaces or lowercases the note', async () => {
    const { hook, updated } = withHost();
    await hook(payload({ content: 'ujabcdefphu' }));
    expect(updated).toContainEqual(expect.objectContaining({ status: 'paid' }));
  });

  it('keeps the member unpaid but counts a partial transfer', async () => {
    const { hook, updated } = withHost();
    await hook(payload({ transferAmount: 10_000 }));
    const u = updated.find((x) => x.id === 'e1')!;
    expect(Number(u.paidAmount)).toBe(10_000);
    expect(u.status).toBeUndefined();
  });

  it('ignores transfers into another linked account, without a code, or outgoing', async () => {
    for (const body of [
      payload({ accountNumber: '999999' }),
      payload({ content: 'tien an trua' }),
      payload({ transferType: 'out' }),
    ]) {
      const { hook, updated, p } = withHost();
      await hook(body);
      expect(updated).toEqual([]);
      expect(p.groupCollectionTransaction.create).not.toHaveBeenCalled();
    }
  });

  it('treats a re-sent transaction as already handled', async () => {
    const { hook, p } = withHost();
    p.groupCollectionTransaction.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
    );
    await expect(hook(payload())).resolves.toEqual({ success: true, message: 'Duplicate transaction' });
  });
});

describe('auto-confirm only for banks SePay can link', () => {
  it('refuses to turn on auto-confirm when the payout bank is not supported by SePay webhooks', async () => {
    const ctx = setup([], []);
    const p = ctx.prisma as unknown as Record<string, Record<string, jest.Mock>>;
    p.hostPayoutProfile.findUnique.mockResolvedValue({ userId: 'u-host', bankCode: 'NamABank' });
    await expect(ctx.service.enableAutoConfirm('u-host')).rejects.toThrow('SePay chưa hỗ trợ');
    expect(p.hostPayoutProfile.update).not.toHaveBeenCalled();
  });

  it('keeps rooms on an unsupported bank on manual confirmation even if the host turned it on', async () => {
    const ctx = setup([], []);
    const p = ctx.prisma as unknown as Record<string, Record<string, jest.Mock>>;
    p.hostPayoutProfile.findUnique.mockResolvedValue({ webhookToken: 't', webhookSecret: 's' });
    const on = (bankCode: string) =>
      (ctx.service as unknown as { autoConfirmOn: (c: unknown) => Promise<boolean> }).autoConfirmOn({ hostUserId: 'u-host', bankCode });
    await expect(on('MB')).resolves.toBe(true);
    await expect(on('Woori')).resolves.toBe(false);
  });
});
