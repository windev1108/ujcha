import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { collectionSheetTitle, GroupCollectionService, sheetCleanupReason } from './group-collection.service';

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

  function withSheet(entries: Array<Record<string, unknown>>, ticks: unknown[][]) {
    const ctx = setup([], []);
    ctx.prisma.groupCollection.findUnique.mockResolvedValue({
      id: 'c1',
      sheetId: 'sheet-1',
      sheetWithQr: true,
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
    sheets.protectedRanges = jest
      .fn()
      .mockResolvedValue([{ protectedRangeId: 7, unprotectedRanges: [{ sheetId: 0, startRowIndex: 6, startColumnIndex: 50, endColumnIndex: 51 }] }]);
    // Không gọi mạng trong test: ma trận QR 21×21 giả.
    (ctx.service as unknown as { qrMatrix: jest.Mock }).qrMatrix = jest
      .fn()
      .mockResolvedValue(Array.from({ length: 21 }, (_, r) => Array.from({ length: 21 }, (_, c) => (r + c) % 2 === 0)));
    const sync = () => (ctx.service as unknown as { syncSheetNow: (t: string) => Promise<void> }).syncSheetNow('tok');
    return { ...ctx, sheets, sync };
  }

  // Bố cục cột của sheet: A–D chữ, 45 cột hẹp vẽ QR, rồi nội dung / tick / trạng thái / giờ xác nhận.
  const COL = { qr: 4, content: 49, tick: 50, status: 51, paidAt: 52 };

  it('lists each member on one row with item names only and two tick columns', async () => {
    const { sheets, sync } = withSheet(
      [entry({}), entry({ id: 'e2', participantId: 'm2', name: 'Lan', code: 'UJLANLAN', status: 'paid', paidAmount: new Prisma.Decimal(19_000), paidAt: new Date() })],
      [],
    );
    await sync();
    const rows = sheets.replaceValues.mock.calls[0][2] as unknown[][];
    expect(rows[5][0]).toBe('STT');
    expect(rows[5][COL.qr]).toBe('Mã QR');
    expect(rows[5][COL.tick]).toBe('Tôi đã chuyển');
    expect(rows[5][COL.status]).toBe('Chủ nhóm đã nhận');

    // Phú còn nợ → 1 dòng tên + 25 dòng mã QR (21 chấm + viền 2 mỗi bên); Lan đã trả → chỉ 1 dòng.
    const phu = rows[6];
    const lan = rows[7 + 25];
    expect(phu[2]).toBe('2× Cacao Kem Muối');
    expect(phu[COL.qr]).toBe('◀ Bấm dấu + bên trái để mở QR');
    expect(phu[COL.content]).toBe('UJABCDEF PHU');
    expect(phu[COL.tick]).toBe(false);
    expect(phu[COL.status]).toBe(false);
    expect(rows.slice(7, 32).every((r) => r.length === 0)).toBe(true);
    expect(lan[1]).toBe('Lan');
    expect(lan[COL.tick]).toBe(true);
    expect(lan[COL.status]).toBe(true);
    expect(rows[2]).toEqual([null, 'Đã nhận', 19_000, '1/2 người']);

    const reqs = JSON.stringify(sheets.batchUpdate.mock.calls.at(-1)![1]);
    // Không còn link ra ngoài — QR là các ô tô màu, chụp màn hình quét được.
    expect(reqs).not.toContain('HYPERLINK');
    expect(reqs).toContain('"backgroundColor":{"red":0,"green":0,"blue":0}');
  });

  it('moves the tickable column of a sheet made with the old link layout', async () => {
    const { sheets, sync } = withSheet([entry({})], []);
    sheets.protectedRanges.mockResolvedValue([
      { protectedRangeId: 7, unprotectedRanges: [{ sheetId: 0, startRowIndex: 6, startColumnIndex: 6, endColumnIndex: 7 }] },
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

  it('paints the QR under the member row inside a collapsed row group', async () => {
    const { sheets, sync } = withSheet([entry({})], []);
    await sync();
    const reqs = sheets.batchUpdate.mock.calls.at(-1)![1] as Array<{
      updateCells?: { start: { rowIndex: number; columnIndex: number }; rows: Array<{ values: Array<{ userEnteredFormat: { backgroundColor: { red: number } } }> }> };
      addDimensionGroup?: { range: { startIndex: number; endIndex: number } };
      updateDimensionGroup?: { dimensionGroup: { collapsed: boolean } };
    }>;
    const grid = reqs.find((r) => r.updateCells?.start.columnIndex === COL.qr)!.updateCells!;
    expect(grid.start.rowIndex).toBe(7);
    expect(reqs.find((r) => r.addDimensionGroup)!.addDimensionGroup!.range).toMatchObject({ startIndex: 7, endIndex: 32 });
    expect(reqs.find((r) => r.updateDimensionGroup)!.updateDimensionGroup!.dimensionGroup.collapsed).toBe(true);
    expect(grid.rows).toHaveLength(25);
    expect(grid.rows[0].values).toHaveLength(45);
    const isDark = (r: number, c: number) => grid.rows[r].values[c].userEnteredFormat.backgroundColor.red === 0;
    expect(isDark(0, 0)).toBe(false); // viền trắng
    expect(isDark(2, 2)).toBe(true); // module (0,0) của ma trận giả là đen
    expect(isDark(2, 3)).toBe(false);
  });

  it('keeps a QR open while its owner is scanning, and collapses it after a few minutes', async () => {
    const { sheets, sync, service, prisma } = withSheet([entry({})], [sheetRow('Phú', 'UJABCDEF', false, { [COL.content]: 'UJABCDEF PHU' })]);
    sheets.rowGroups.mockResolvedValue([{ range: { startIndex: 7, endIndex: 32 }, collapsed: false }]);
    await sync();
    const reqs = sheets.batchUpdate.mock.calls.at(-1)![1] as Array<Record<string, { dimensionGroup?: { collapsed: boolean } }>>;
    expect(reqs[0]).toEqual({ deleteDimensionGroup: { range: { sheetId: 0, dimension: 'ROWS', startIndex: 7, endIndex: 32 } } });
    expect(reqs.find((r) => r.updateDimensionGroup)!.updateDimensionGroup.dimensionGroup!.collapsed).toBe(false);

    const c = await prisma.groupCollection.findUnique();
    const collapse = (service as unknown as {
      collapseStaleQr: (c: unknown, open: Map<string, unknown>, now: number) => Promise<void>;
    }).collapseStaleQr.bind(service);
    const open = new Map([['UJABCDEF', { range: { startIndex: 7, endIndex: 32 } }]]);
    sheets.batchUpdate.mockClear();
    await collapse(c, open, 0);
    await collapse(c, open, 2 * 60 * 1000);
    expect(sheets.batchUpdate).not.toHaveBeenCalled();
    await collapse(c, open, 3 * 60 * 1000);
    expect(sheets.batchUpdate.mock.calls[0][1]).toEqual([
      {
        updateDimensionGroup: {
          dimensionGroup: { range: { sheetId: 0, dimension: 'ROWS', startIndex: 7, endIndex: 32 }, depth: 1, collapsed: true },
          fields: 'collapsed',
        },
      },
    ]);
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
    expect(sheets.getValues).toHaveBeenCalledWith('sheet-1', 'Thu tiền!A7:BA', 'FORMULA');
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
      ctx.prisma.groupCollection.findUnique.mockResolvedValue({ id: 'c1', sheetId, entries: [{ code: 'UJABCDEF' }] });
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
