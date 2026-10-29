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
  const config = { get: (k: string) => ({ APP_PUBLIC_URL: 'https://ujcha.test', APP_URL: 'https://api.ujcha.test' })[k] };
  const service = new GroupCollectionService(prisma as never, groupOrders as never, gateway as never, sheets as never, config as never);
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
    confirmedBy: null,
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
    (ctx.prisma as unknown as Record<string, unknown>).hostPayoutProfile = { findUnique: jest.fn().mockResolvedValue(null) };
    const sync = () => (ctx.service as unknown as { syncSheetNow: (t: string) => Promise<void> }).syncSheetNow('tok');
    return { ...ctx, sheets, sync };
  }

  // Bố cục cột: STT, tên, món, số tiền, link QR riêng, nội dung CK, tick, trạng thái, giờ xác nhận.
  const COL = { qr: 4, content: 5, tick: 6, status: 7, paidAt: 8 };

  it('lists each member with their items, a link to their OWN QR page and a tick box', async () => {
    const { sheets, sync } = withSheet(
      [entry({}), entry({ id: 'e2', participantId: 'm2', name: 'Lan', code: 'UJLANLAN', status: 'paid', confirmedBy: 'auto', paidAmount: new Prisma.Decimal(19_000), paidAt: new Date() })],
      [],
    );
    await sync();
    const rows = sheets.replaceValues.mock.calls[0][2] as unknown[][];
    expect(rows[5]).toEqual([
      'STT', 'Thành viên', 'Món', 'Số tiền', 'Mã QR', 'Nội dung chuyển khoản', '☑ Đã chuyển', 'Trạng thái', 'Xác nhận lúc',
    ]);
    const [phu, lan] = [rows[6], rows[7]];
    expect(phu[2]).toBe('2× Cacao Kem Muối\n    Size M · Có đá · + Trân châu');
    // Không nhúng nhiều mã QR cạnh nhau — mỗi người mở trang chỉ có mã của mình.
    expect(phu[COL.qr]).toBe('=HYPERLINK("https://ujcha.test/vi/group-order/tok/collect?entry=e1"; "Mở mã QR của bạn")');
    expect(phu[COL.tick]).toBe(false);
    expect(lan[COL.qr]).toBe('');
    expect(lan[COL.tick]).toBe(true);
    expect(lan[COL.status]).toBe('Đã nhận (tự đối soát)');
    expect(rows[2]).toEqual([null, 'Đã nhận', 19_000, '1/2 người']);
    expect(JSON.stringify(sheets.batchUpdate.mock.calls.at(-1)![1])).not.toContain('"red":0,"green":0,"blue":0');
  });

  /** Một dòng đúng như server đã ghi. */
  const sheetRow = (name: string, code: string, tick: boolean, entryId = 'e1', over: Partial<Record<number, unknown>> = {}) => {
    const row: unknown[] = [1, name, '', 19_000];
    row[COL.qr] = `=HYPERLINK("https://ujcha.test/vi/group-order/tok/collect?entry=${entryId}"; "Mở mã QR của bạn")`;
    row[COL.content] = `${code} ${name.toUpperCase()}`;
    row[COL.tick] = tick;
    row[COL.status] = '';
    for (const [i, v] of Object.entries(over)) row[Number(i)] = v;
    return row;
  };

  it('picks up ticks members made in the sheet before rewriting it', async () => {
    const { sync, updated, sheets } = withSheet(
      [entry({}), entry({ id: 'e2', name: 'Lan', code: 'UJLANLAN', status: 'claimed' })],
      [sheetRow('Phu', 'UJABCDEF', true), sheetRow('Lan', 'UJLANLAN', false, 'e2')],
    );
    await sync();
    expect(sheets.getValues).toHaveBeenCalledWith('sheet-1', 'Thu tiền!A7:I', 'FORMULA');
    expect(updated).toEqual([
      expect.objectContaining({ id: 'e1', status: 'claimed' }),
      expect.objectContaining({ id: 'e2', status: 'pending', claimedAt: null }),
    ]);
  });

  it('flags a sheet whose amount, QR link or rows were edited so it gets rewritten', async () => {
    const pull = async (rows: unknown[][]) => {
      const { service, prisma } = withSheet([], rows);
      const c = await prisma.groupCollection.findUnique();
      c.entries = [entry({ name: 'Phu' })];
      return (service as unknown as { pullTicks: (c: unknown) => Promise<{ tampered: boolean }> }).pullTicks(c);
    };
    expect((await pull([sheetRow('Phu', 'UJABCDEF', false)])).tampered).toBe(false);
    expect((await pull([sheetRow('Phu', 'UJABCDEF', false, 'e1', { 3: 1 })])).tampered).toBe(true);
    expect((await pull([sheetRow('Phu', 'UJABCDEF', false, 'e1', { 4: '=HYPERLINK("https://evil.example/qr"; "Mở mã QR của bạn")' })])).tampered).toBe(true);
    expect((await pull([sheetRow('Phu', 'UJABCDEF', false), ['', 'Kẻ lạ']])).tampered).toBe(true);
  });

  describe('SePay auto-confirm (host account)', () => {
    function webhookSetup(entryOver: Record<string, unknown> = {}) {
      const ctx = setup([], []);
      const p = ctx.prisma as unknown as Record<string, Record<string, jest.Mock>> & { $transaction: jest.Mock };
      p.hostPayoutProfile = {
        findUnique: jest.fn().mockResolvedValue({ id: 'pp1', userId: 'u-host', webhookToken: 'wt', webhookSecret: 'secret-key' }),
        update: jest.fn(),
      };
      const e = entry({ amount: new Prisma.Decimal(19_000), ...entryOver });
      p.groupCollection.findMany = jest.fn().mockResolvedValue([
        { id: 'c1', accountNumber: '0123456789', entries: [e], groupOrder: { token: 'tok' } },
      ]);
      const txCreate = jest.fn();
      const entryUpdate = jest.fn();
      p.$transaction = jest.fn(async (fn: (tx: unknown) => unknown) =>
        fn({
          groupCollectionTransaction: { create: txCreate },
          groupCollectionEntry: { findUniqueOrThrow: jest.fn().mockResolvedValue(e), update: entryUpdate },
        }),
      );
      jest.spyOn(ctx.service as never, 'broadcast' as never).mockResolvedValue({} as never);
      return { ...ctx, txCreate, entryUpdate };
    }
    const payload = (over: Record<string, unknown> = {}) => ({
      id: 9001,
      transferType: 'in',
      transferAmount: 19_000,
      content: 'MBVCB.123 UJ-ABCDEF PHU chuyen tien',
      accountNumber: '0123456789',
      ...over,
    });

    it('marks the matching member paid when the transfer lands, recording who confirmed it', async () => {
      const { service, txCreate, entryUpdate } = webhookSetup();
      const res = await service.handleHostWebhook('wt', 'Apikey secret-key', payload());
      expect(res.success).toBe(true);
      expect(txCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({ entryId: 'e1', providerTxId: '9001', hostUserId: 'u-host' }),
      });
      expect(entryUpdate).toHaveBeenCalledWith({
        where: { id: 'e1' },
        data: expect.objectContaining({ status: 'paid', confirmedBy: 'auto' }),
      });
    });

    it('keeps a short transfer as partial payment', async () => {
      const { service, entryUpdate } = webhookSetup();
      await service.handleHostWebhook('wt', 'Apikey secret-key', payload({ transferAmount: 10_000 }));
      const data = entryUpdate.mock.calls[0][0].data;
      expect(Number(data.paidAmount)).toBe(10_000);
      expect(data.status).toBeUndefined();
    });

    it('rejects a wrong API key and ignores transfers to another account', async () => {
      const { service, txCreate } = webhookSetup();
      expect((await service.handleHostWebhook('wt', 'Apikey nope', payload())).message).toBe('Unauthorized');
      await service.handleHostWebhook('wt', 'Apikey secret-key', payload({ accountNumber: '999' }));
      await service.handleHostWebhook('wt', 'Apikey secret-key', payload({ content: 'tien an trua' }));
      expect(txCreate).not.toHaveBeenCalled();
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
