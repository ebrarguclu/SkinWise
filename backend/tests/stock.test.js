// Unit tests for src/lib/stock.js (Sprint 3, DP-41 and DP-42, Safiye).
jest.mock('../src/config/supabaseClient', () => ({ rpc: jest.fn() }));

const supabase = require('../src/config/supabaseClient');
const { reserveStock, releaseStock, toRpcItems } = require('../src/lib/stock');

const lines = [
  { productId: 3, name: 'Vitamin C 15% Serum', quantity: 2 },
  { productId: 7, name: 'Rich Barrier Cream', quantity: 1 },
];

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('stock after payment', () => {
  test('toRpcItems sends only product ids and quantities', () => {
    expect(toRpcItems(lines)).toEqual([{ product_id: 3, quantity: 2 }, { product_id: 7, quantity: 1 }]);
  });

  test('reserveStock calls reserve_stock once with every line', async () => {
    supabase.rpc.mockResolvedValue({ error: null });
    await expect(reserveStock(lines)).resolves.toEqual({ ok: true });
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    expect(supabase.rpc).toHaveBeenCalledWith('reserve_stock', { p_items: toRpcItems(lines) });
  });

  test('OUT_OF_STOCK with none left -> 409 "just sold out"', async () => {
    supabase.rpc.mockResolvedValue({ error: { message: 'OUT_OF_STOCK', details: '{"product_id": 7, "available": 0}' } });
    await expect(reserveStock(lines)).resolves.toEqual({
      error: { status: 409, body: { error: '"Rich Barrier Cream" just sold out', productId: 7, available: 0 } },
    });
  });

  test('OUT_OF_STOCK with some left -> 409 with the number left', async () => {
    supabase.rpc.mockResolvedValue({ error: { message: 'OUT_OF_STOCK', details: '{"product_id": 3, "available": 1}' } });
    const result = await reserveStock(lines);
    expect(result.error.status).toBe(409);
    expect(result.error.body.error).toBe('Only 1 of "Vitamin C 15% Serum" left in stock');
  });

  test('OUT_OF_STOCK without readable details is still a 409', async () => {
    supabase.rpc.mockResolvedValue({ error: { message: 'OUT_OF_STOCK', details: null } });
    const result = await reserveStock(lines);
    expect(result.error.status).toBe(409);
    expect(result.error.body.available).toBe(0);
  });

  test('any other database error -> 500 without database details', async () => {
    supabase.rpc.mockResolvedValue({ error: { message: 'permission denied for function reserve_stock' } });
    await expect(reserveStock(lines)).resolves.toEqual({ error: { status: 500, body: { error: 'Internal server error' } } });
  });

  test('releaseStock gives the same quantities back and never throws', async () => {
    supabase.rpc.mockResolvedValue({ error: null });
    await expect(releaseStock(lines)).resolves.toBe(true);
    expect(supabase.rpc).toHaveBeenCalledWith('release_stock', { p_items: toRpcItems(lines) });

    supabase.rpc.mockResolvedValue({ error: { message: 'db down' } });
    await expect(releaseStock(lines)).resolves.toBe(false);
  });
});
