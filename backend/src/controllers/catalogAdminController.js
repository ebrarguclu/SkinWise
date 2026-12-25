// Product manager: products, categories and stock (Madde 12).
// Shared client (secret key): users cannot write these tables. The role check is done
// by requireRole('product_manager') in routes/adminProductRoutes.js.
const supabase = require('../config/supabaseClient');
const {
  cleanProduct, cleanStockChange, cleanCategory, findSameCategory, MAX_STOCK,
} = require('../lib/productRules');
const { reserveStock, releaseStock } = require('../lib/stock');

const PRODUCT_FIELDS = 'id, category_id, name, brand, model, serial_number, description, price, cost, '
  + 'discount_rate, stock, warranty_status, distributor, skin_type, badges, emoji, image_url, is_active, created_at, '
  + 'categories(name, slug)';

function serverError(res, error) {
  console.error('Catalog admin error:', error && error.message ? error.message : error);
  return res.status(500).json({ error: 'Internal server error' });
}

// isSafeInteger: a very long number does not fit in the id column; it is "not found", not a server error
const toId = (value) => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

function toProduct(row) {
  const category = Array.isArray(row.categories) ? row.categories[0] : row.categories;
  return {
    id: row.id,
    categoryId: row.category_id,
    category: category ? category.name : null,
    name: row.name,
    brand: row.brand,
    model: row.model,
    serialNumber: row.serial_number,
    description: row.description,
    price: Number(row.price),
    cost: row.cost === null || row.cost === undefined ? null : Number(row.cost),
    discountRate: Number(row.discount_rate),
    stock: row.stock,
    warrantyStatus: row.warranty_status,
    distributor: row.distributor,
    skinType: row.skin_type,
    badges: row.badges || [],
    emoji: row.emoji,
    imageUrl: row.image_url,
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

// The serial number is the only text that must be unique. The answer names the product that
// already uses it. A removed product is not in the manager's list any more but keeps its
// serial number (old orders need it), so without this the manager could not find the reason.
async function serialNumberTaken(res, serialNumber) {
  const { data: other, error } = await supabase
    .from('products').select('id, name, is_active').eq('serial_number', serialNumber).maybeSingle();
  if (error || !other) return res.status(409).json({ error: 'This serial number is already used' });
  return res.status(409).json({
    error: other.is_active
      ? `This serial number is already used by “${other.name}” (#${other.id})`
      : `This serial number belongs to “${other.name}” (#${other.id}), which was removed from the store. Use a different one.`,
  });
}

// Postgres error codes turned into answers for the manager
function dbProblem(res, error, values) {
  if (error.code === '23505') return serialNumberTaken(res, values.serial_number);
  if (error.code === '23503') return res.status(400).json({ error: 'This category does not exist' });
  return serverError(res, error);
}

// GET /admin/catalog/products -> every product on sale, with its cost and stock
async function listProducts(req, res) {
  const { data, error } = await supabase
    .from('products')
    .select(PRODUCT_FIELDS)
    .eq('is_active', true)
    .order('id', { ascending: true });
  if (error) return serverError(res, error);
  return res.status(200).json((data || []).map(toProduct));
}

// POST /admin/catalog/products -> 201 the new product
async function createProduct(req, res) {
  const { values, error: inputError } = cleanProduct(req.body);
  if (inputError) return res.status(400).json({ error: inputError });

  const { data, error } = await supabase.from('products').insert(values).select(PRODUCT_FIELDS).single();
  if (error) return dbProblem(res, error, values);
  return res.status(201).json(toProduct(data));
}

// PATCH /admin/catalog/products/:id -> the changed product (not price or stock)
async function updateProduct(req, res) {
  const id = toId(req.params.id);
  if (!id) return res.status(404).json({ error: 'Product not found' });
  const { values, error: inputError } = cleanProduct(req.body, { partial: true });
  if (inputError) return res.status(400).json({ error: inputError });

  const { data, error } = await supabase.from('products').update(values)
    .eq('id', id).eq('is_active', true).select(PRODUCT_FIELDS).maybeSingle();
  if (error) return dbProblem(res, error, values);
  if (!data) return res.status(404).json({ error: 'Product not found' });
  return res.status(200).json(toProduct(data));
}

// DELETE /admin/catalog/products/:id -> 204
// The product is taken off sale, not deleted: old orders, invoices and reviews still need it.
// It also leaves the carts and wishlists, so nobody can buy it any more.
async function removeProduct(req, res) {
  const id = toId(req.params.id);
  if (!id) return res.status(404).json({ error: 'Product not found' });

  const { data, error } = await supabase.from('products').update({ is_active: false })
    .eq('id', id).eq('is_active', true).select('id');
  if (error) return serverError(res, error);
  if (!data || data.length === 0) return res.status(404).json({ error: 'Product not found' });

  for (const table of ['cart_items', 'wishlist_items']) {
    const { error: cleanError } = await supabase.from(table).delete().eq('product_id', id);
    if (cleanError) console.error(`Product ${id} removed but ${table} could not be cleaned:`, cleanError.message);
  }
  return res.status(204).end();
}

// PATCH /admin/catalog/products/:id/stock  body: { change: 5 | -2 } -> { id, stock }
// Uses the same database functions as checkout, so the change is one atomic step:
// a customer buying the product at the same moment can never make the stock wrong,
// and the stock never goes below 0.
async function changeStock(req, res) {
  const id = toId(req.params.id);
  if (!id) return res.status(404).json({ error: 'Product not found' });
  const { change, error: inputError } = cleanStockChange(req.body);
  if (inputError) return res.status(400).json({ error: inputError });

  const { data: product, error } = await supabase.from('products').select('id, name, stock')
    .eq('id', id).eq('is_active', true).maybeSingle();
  if (error) return serverError(res, error);
  if (!product) return res.status(404).json({ error: 'Product not found' });

  // The same limit as when a product is added. A typing mistake (one zero too many) is caught
  // here instead of growing the stock until the number no longer fits in the database.
  if (change > 0 && product.stock + change > MAX_STOCK) {
    return res.status(409).json({ error: `Stock can be at most ${MAX_STOCK}. There are ${product.stock} now, so you can add up to ${Math.max(MAX_STOCK - product.stock, 0)}.` });
  }

  const line = [{ productId: id, name: product.name, quantity: Math.abs(change) }];
  if (change > 0) {
    if (!(await releaseStock(line))) return res.status(500).json({ error: 'Internal server error' });
  } else {
    const result = await reserveStock(line);
    if (result.error) {
      if (result.error.status === 409) {
        const { available } = result.error.body;
        return res.status(409).json({
          error: available > 0 ? `Only ${available} in stock, cannot remove ${-change}` : 'This product is already out of stock',
        });
      }
      return res.status(result.error.status).json(result.error.body);
    }
  }

  const { data: after, error: readError } = await supabase.from('products').select('id, stock').eq('id', id).single();
  if (readError) return serverError(res, readError);
  return res.status(200).json({ id: after.id, stock: after.stock });
}

// GET /admin/catalog/categories -> with the number of products on sale in each
async function listCategories(req, res) {
  const { data, error } = await supabase.from('categories').select('id, name, slug, icon').order('id');
  if (error) return serverError(res, error);
  const { data: products, error: productError } = await supabase.from('products').select('category_id').eq('is_active', true);
  if (productError) return serverError(res, productError);
  const counts = {};
  for (const p of products || []) counts[p.category_id] = (counts[p.category_id] || 0) + 1;
  return res.status(200).json((data || []).map((c) => ({ ...c, productCount: counts[c.id] || 0 })));
}

// POST /admin/catalog/categories  body: { name, icon?, slug? } -> 201, or 409 when it already exists
async function createCategory(req, res) {
  const { values, error: inputError } = cleanCategory(req.body);
  if (inputError) return res.status(400).json({ error: inputError });

  const { data: existing, error: readError } = await supabase.from('categories').select('name, slug');
  if (readError) return serverError(res, readError);
  const same = findSameCategory(existing, values);
  if (same) return res.status(409).json({ error: `The category “${same.name}” (${same.slug}) already exists` });

  // The unique columns still protect against two managers adding it at the same moment (23505)
  const { data, error } = await supabase.from('categories').insert(values).select('id, name, slug, icon').single();
  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'A category with this name already exists' });
    return serverError(res, error);
  }
  return res.status(201).json({ ...data, productCount: 0 });
}

// DELETE /admin/catalog/categories/:id -> 204, or 409 while products still use it
async function removeCategory(req, res) {
  const id = toId(req.params.id);
  if (!id) return res.status(404).json({ error: 'Category not found' });

  const { data: active, error: countError } = await supabase.from('products').select('id')
    .eq('category_id', id).eq('is_active', true).limit(1);
  if (countError) return serverError(res, countError);
  if (active && active.length > 0) {
    return res.status(409).json({ error: 'Move or remove the products in this category first' });
  }

  const { data, error } = await supabase.from('categories').delete().eq('id', id).select('id');
  if (error) {
    // 23503: products taken off sale still point to it (needed by old orders)
    if (error.code === '23503') {
      return res.status(409).json({ error: 'Old orders still use products of this category, so it cannot be deleted' });
    }
    return serverError(res, error);
  }
  if (!data || data.length === 0) return res.status(404).json({ error: 'Category not found' });
  return res.status(204).end();
}

module.exports = {
  listProducts,
  createProduct,
  updateProduct,
  removeProduct,
  changeStock,
  listCategories,
  createCategory,
  removeCategory,
  toProduct,
};
