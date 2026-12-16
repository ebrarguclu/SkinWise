// Bug fix: two return requests for the same product sent at the same moment.
// Both pass the first check; after saving, the later one must be taken back and the
// earlier one must stay. Before the fix, both took themselves back.
const fake = require('./helpers/fakeSupabase');

// Runs `hooks.beforeInsert` / `hooks.afterInsert` around the controller's insert into
// refund_requests, to put the other customer's request in at exactly that moment.
const hooks = { beforeInsert: null, afterInsert: null };
jest.mock('../src/config/supabaseClient', () => {
  const realFake = require('./helpers/fakeSupabase');
  return {
    ...realFake.client,
    from: (table) => {
      const q = realFake.client.from(table);
      if (table !== 'refund_requests') return q;
      const insert = q.insert;
      q.insert = (values) => {
        insert(values);
        const single = q.single;
        q.single = async () => {
          if (hooks.beforeInsert) await hooks.beforeInsert();
          const result = await single();
          if (hooks.afterInsert) await hooks.afterInsert();
          return result;
        };
        return q;
      };
      return q;
    },
  };
});

const { requestRefund } = require('../src/controllers/orderActionsController');

const DAY = 24 * 60 * 60 * 1000;
function mockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}
const req = (quantity) => ({ user: { id: 'u-ayse' }, params: { id: '51', itemId: '510' }, body: { quantity } });

// The other request, saved straight into the table
const otherRequest = (quantity) => fake.client.from('refund_requests')
  .insert({ order_item_id: 510, user_id: 'u-ayse', quantity, refund_amount: quantity * 10, reason: null });

beforeEach(() => {
  hooks.beforeInsert = null;
  hooks.afterInsert = null;
  fake.reset({
    orders: [{ id: 51, user_id: 'u-ayse', status: 'delivered', total_amount: 30, created_at: new Date(Date.now() - 5 * DAY).toISOString() }],
    order_items: [{ id: 510, order_id: 51, product_id: 7, quantity: 3, unit_price: 10 }],
    refund_requests: [],
  });
});

describe('two return requests at the same moment (bug fix)', () => {
  test('the one that came second is taken back with 409', async () => {
    hooks.beforeInsert = () => otherRequest(3); // the other one was saved just before this one
    const res = mockRes();
    await requestRefund(req(3), res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(fake.db.refund_requests).toHaveLength(1);
    expect(fake.db.refund_requests[0].quantity).toBe(3);
  });

  test('the one that came first stays, even if the second one is already in the table', async () => {
    hooks.afterInsert = () => otherRequest(3); // the other one was saved just after this one
    const res = mockRes();
    await requestRefund(req(3), res);

    expect(res.status).toHaveBeenCalledWith(201);
    const mine = res.json.mock.calls[0][0];
    expect(fake.db.refund_requests.map((r) => r.id)).toContain(mine.id);
  });

  test('two requests that fit together both stay', async () => {
    hooks.beforeInsert = () => otherRequest(1);
    const res = mockRes();
    await requestRefund(req(2), res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(fake.db.refund_requests).toHaveLength(2);
  });

  test('a rejected earlier request does not block a new one', async () => {
    hooks.beforeInsert = async () => {
      await otherRequest(3);
      fake.db.refund_requests[0].status = 'rejected';
    };
    const res = mockRes();
    await requestRefund(req(3), res);

    expect(res.status).toHaveBeenCalledWith(201);
  });
});
