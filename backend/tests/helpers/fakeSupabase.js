// A small in-memory stand-in for the Supabase client, for API tests.
// Tables are plain arrays in `db`. Related rows (e.g. order_items.orders) are not joined
// automatically: a test puts the nested object it needs on the row, or the helper
// `joins` below adds it. Supports the query methods the controllers use.

const db = {};
const files = {};
let nextId = 1000;
const users = {}; // token -> { id, email }

function reset(tables = {}) {
  for (const key of Object.keys(db)) delete db[key];
  for (const key of Object.keys(files)) delete files[key];
  for (const key of Object.keys(users)) delete users[key];
  Object.assign(db, JSON.parse(JSON.stringify(tables)));
  nextId = 1000;
}

const get = (row, path) => path.split('.').reduce((v, k) => (v == null ? v : (Array.isArray(v) ? v[0] : v)[k]), row);

// Adds the related rows the controllers select, so nested selects work.
function joins(table, row) {
  const out = { ...row };
  const find = (t, id) => (db[t] || []).find((r) => r.id === id) || null;
  if (table === 'order_items') {
    out.orders = out.orders || find('orders', row.order_id);
    out.products = out.products || find('products', row.product_id);
    out.refund_requests = (db.refund_requests || []).filter((r) => r.order_item_id === row.id);
  }
  if (table === 'orders') {
    out.order_items = (db.order_items || []).filter((i) => i.order_id === row.id).map((i) => joins('order_items', i));
    out.profiles = find('profiles', row.user_id);
    out.invoices = (db.invoices || []).filter((i) => i.order_id === row.id);
  }
  if (table === 'refund_requests') {
    const item = find('order_items', row.order_item_id);
    out.order_items = item ? { ...item, products: find('products', item.product_id), orders: find('orders', item.order_id) } : null;
    out.profiles = find('profiles', row.user_id);
  }
  if (table === 'wishlist_items' || table === 'cart_items') {
    out.products = find('products', row.product_id);
    out.profiles = find('profiles', row.user_id);
  }
  if (table === 'products') out.categories = find('categories', row.category_id);
  if (table === 'chat_conversations') {
    out.customer = find('profiles', row.customer_id);
    out.agent = find('profiles', row.agent_id);
  }
  return out;
}

// product_catalog view: active products with final_price
function catalog() {
  return (db.products || []).filter((p) => p.is_active !== false).map((p) => ({
    ...p,
    final_price: Math.round(Number(p.price) * (1 - Number(p.discount_rate || 0) / 100) * 100) / 100,
    category_name: ((db.categories || []).find((c) => c.id === p.category_id) || {}).name,
  }));
}

function query(table) {
  const s = { op: 'select', filters: [], values: null, single: null, limit: null, order: [], returning: false };
  const rowsOf = () => (table === 'product_catalog' ? catalog() : (db[table] = db[table] || []));

  const run = () => {
    const all = rowsOf();
    let result;
    if (s.op === 'insert') {
      const list = Array.isArray(s.values) ? s.values : [s.values];
      for (const v of list) {
        if (table === 'wishlist_items' && all.some((r) => r.user_id === v.user_id && r.product_id === v.product_id)) {
          return { data: null, error: { code: '23505', message: 'duplicate' } };
        }
        if (table === 'categories' && all.some((r) => r.name === v.name || r.slug === v.slug)) {
          return { data: null, error: { code: '23505', message: 'duplicate' } };
        }
        if (table === 'products' && all.some((r) => r.serial_number === v.serial_number)) {
          return { data: null, error: { code: '23505', message: 'duplicate' } };
        }
      }
      result = list.map((v) => {
        const row = { id: nextId++, created_at: new Date().toISOString(), ...v };
        if (table === 'refund_requests') Object.assign(row, { status: 'requested', decided_at: null, ...v });
        if (table === 'chat_conversations') {
          Object.assign(row, { status: 'waiting', agent_id: null, customer_id: null, guest_token: null, claimed_at: null, closed_at: null, ...v });
        }
        if (table === 'products') Object.assign(row, { discount_rate: 0, is_active: true, badges: [], emoji: '🧴', ...v });
        all.push(row);
        return row;
      });
    } else {
      const matched = all.filter((r) => s.filters.every((f) => f(joins(table, r))));
      if (table === 'products' && s.op === 'update' && s.values.serial_number !== undefined
        && all.some((r) => !matched.includes(r) && r.serial_number === s.values.serial_number)) {
        return { data: null, error: { code: '23505', message: 'duplicate' } };
      }
      if (s.op === 'update') matched.forEach((r) => Object.assign(r, s.values));
      if (s.op === 'delete') {
        for (const r of matched) all.splice(all.indexOf(r), 1);
      }
      result = matched;
    }
    let rows = result.map((r) => joins(table, r));
    for (const [col, asc] of [...s.order].reverse()) {
      rows.sort((a, b) => ((a[col] > b[col]) - (a[col] < b[col])) * (asc ? 1 : -1));
    }
    if (s.limit !== null) rows = rows.slice(0, s.limit);
    if ((s.op === 'update' || s.op === 'delete' || s.op === 'insert') && !s.returning) return { data: null, error: null };
    if (s.single === 'maybe') return { data: rows[0] || null, error: null };
    if (s.single === 'one') return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: 'not one row' } };
    return { data: rows, error: null };
  };

  const q = {
    select: () => { s.returning = true; return q; },
    insert: (v) => { s.op = 'insert'; s.values = v; return q; },
    update: (v) => { s.op = 'update'; s.values = v; return q; },
    delete: () => { s.op = 'delete'; return q; },
    eq: (c, v) => { s.filters.push((r) => get(r, c) === v); return q; },
    neq: (c, v) => { s.filters.push((r) => get(r, c) !== v); return q; },
    is: (c, v) => { s.filters.push((r) => get(r, c) === v); return q; },
    in: (c, list) => { s.filters.push((r) => list.includes(get(r, c))); return q; },
    gt: (c, v) => { s.filters.push((r) => get(r, c) > v); return q; },
    gte: (c, v) => { s.filters.push((r) => get(r, c) >= v); return q; },
    lt: (c, v) => { s.filters.push((r) => get(r, c) < v); return q; },
    or: () => q,
    order: (c, { ascending = true } = {}) => { s.order.push([c, ascending]); return q; },
    limit: (n) => { s.limit = n; return q; },
    range: () => q,
    maybeSingle: () => { s.single = 'maybe'; return Promise.resolve(run()); },
    single: () => { s.single = 'one'; return Promise.resolve(run()); },
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return q;
}

// reserve_stock / release_stock like the SQL functions: all lines or none
async function rpc(name, { p_items: items }) {
  const products = db.products || [];
  if (name === 'reserve_stock') {
    for (const item of items) {
      const p = products.find((x) => x.id === item.product_id && x.is_active !== false);
      if (!p || p.stock < item.quantity) {
        return { error: { message: 'OUT_OF_STOCK', details: JSON.stringify({ product_id: item.product_id, available: p ? p.stock : 0 }) } };
      }
    }
    for (const item of items) products.find((x) => x.id === item.product_id).stock -= item.quantity;
    return { error: null };
  }
  if (name === 'release_stock') {
    for (const item of items) {
      const p = products.find((x) => x.id === item.product_id);
      if (p && item.quantity > 0) p.stock += item.quantity;
    }
    return { error: null };
  }
  return { error: { message: `unknown rpc ${name}` } };
}

const client = {
  from: (table) => query(table),
  rpc,
  auth: {
    admin: {
      getUserById: async (id) => {
        const user = Object.values(users).find((u) => u.id === id);
        return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'not found' } };
      },
    },
  },
  storage: {
    from: () => ({
      upload: async (path, buffer, { contentType }) => { files[path] = { buffer, contentType }; return { error: null }; },
      download: async (path) => (files[path]
        ? { data: { arrayBuffer: async () => files[path].buffer }, error: null }
        : { data: null, error: { message: 'missing' } }),
      remove: async (paths) => { paths.forEach((p) => delete files[p]); return { error: null }; },
    }),
  },
};

// Auth: tokens map to users; requireRole reads the role from profiles with a "user client".
const factory = {
  createAuthClient: () => ({
    auth: {
      getUser: async (token) => (users[token]
        ? { data: { user: users[token] }, error: null }
        : { data: { user: null }, error: { message: 'invalid token' } }),
    },
  }),
  createUserClient: () => client,
};

function addUser(token, { id, email, role = 'customer', name = 'User' }) {
  users[token] = { id, email };
  db.profiles = db.profiles || [];
  db.profiles.push({ id, full_name: name, tax_id: '', address: 'Tuzla, Istanbul', role, created_at: '2026-11-01T00:00:00Z' });
}

module.exports = { db, files, users, reset, client, factory, addUser };
