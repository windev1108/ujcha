import { ConfigService } from '@nestjs/config';
import { GoogleSheetsClient } from './google-sheets.client';

function clientWith(env: Record<string, string>) {
  return new GoogleSheetsClient(new ConfigService(env));
}

function stubRequests(client: GoogleSheetsClient, responses: Array<unknown>) {
  const calls: Array<{ url: string; method: string; params?: Record<string, string>; data?: unknown }> = [];
  const inner = (client as unknown as { client: { request: jest.Mock } }).client;
  inner.request = jest.fn(async (opts) => {
    calls.push(opts);
    return { data: responses.shift() ?? {} };
  });
  return calls;
}

const ENV = {
  GOOGLE_SHEETS_CLIENT_ID: 'id',
  GOOGLE_SHEETS_CLIENT_SECRET: 'secret',
  GOOGLE_SHEETS_REFRESH_TOKEN: 'refresh',
};

describe('GoogleSheetsClient', () => {
  it('is disabled until all three credentials are configured', () => {
    expect(clientWith({}).enabled).toBe(false);
    expect(clientWith({ ...ENV, GOOGLE_SHEETS_REFRESH_TOKEN: '' }).enabled).toBe(false);
    expect(clientWith(ENV).enabled).toBe(true);
  });

  it('creates the sheet in an app-owned folder and makes it view-only for anyone with the link', async () => {
    const client = clientWith(ENV);
    const calls = stubRequests(client, [
      { spreadsheetId: 'S1', spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/S1/edit', sheets: [{ properties: { sheetId: 0 } }] },
      { files: [] },
      { id: 'F1' },
      {},
      {},
    ]);
    const res = await client.create('Thu tiền nhóm 29-10-2026 - UJCHA-1', 'Thu tiền');

    expect(res).toEqual({ id: 'S1', url: 'https://docs.google.com/spreadsheets/d/S1/edit', sheetId: 0 });
    expect(calls[0]).toEqual(expect.objectContaining({ url: 'https://sheets.googleapis.com/v4/spreadsheets', method: 'POST' }));
    expect(calls[0].data).toEqual(
      expect.objectContaining({ properties: expect.objectContaining({ title: 'Thu tiền nhóm 29-10-2026 - UJCHA-1' }) }),
    );
    expect(calls[1].params?.q).toContain("name='UjCha - Thu tiền nhóm'");
    expect(calls[2]).toEqual(expect.objectContaining({ method: 'POST', data: expect.objectContaining({ name: 'UjCha - Thu tiền nhóm' }) }));
    expect(calls[3]).toEqual(
      expect.objectContaining({ method: 'PATCH', params: expect.objectContaining({ addParents: 'F1', removeParents: 'root' }) }),
    );
    expect(calls[4]).toEqual(
      expect.objectContaining({ url: expect.stringContaining('/S1/permissions'), data: { role: 'reader', type: 'anyone' } }),
    );
  });

  it('clears then rewrites the whole sheet so removed rows do not linger', async () => {
    const client = clientWith(ENV);
    const calls = stubRequests(client, [{}, {}]);
    await client.replaceValues('S1', 'Thu tiền', [['A', 1, null]]);
    expect(calls[0].url).toBe(`https://sheets.googleapis.com/v4/spreadsheets/S1/values/${encodeURIComponent("'Thu tiền'")}:clear`);
    expect(calls[1]).toEqual(
      expect.objectContaining({ method: 'PUT', params: { valueInputOption: 'USER_ENTERED' }, data: { values: [['A', 1, '']] } }),
    );
  });

  it('reports a revoked refresh token as a clear, actionable error', async () => {
    const client = clientWith(ENV);
    const inner = (client as unknown as { client: { request: jest.Mock } }).client;
    inner.request = jest.fn().mockRejectedValue(new Error('invalid_grant: Token has been expired or revoked.'));
    await expect(client.replaceValues('S1', 'Thu tiền', [])).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'GROUP_COLLECTION_SHEETS_AUTH_EXPIRED' }),
    });
  });
  it('moves a sheet to the Drive trash and ignores files already gone', async () => {
    const client = clientWith(ENV);
    const calls = stubRequests(client, [{}]);
    await client.trash('S1');
    expect(calls[0]).toEqual(expect.objectContaining({ method: 'PATCH', data: { trashed: true } }));
    const inner = (client as unknown as { client: { request: jest.Mock } }).client;
    inner.request = jest.fn().mockRejectedValue(Object.assign(new Error('not found'), { response: { status: 404 } }));
    await expect(client.trash('gone')).resolves.toBeUndefined();
  });
});
