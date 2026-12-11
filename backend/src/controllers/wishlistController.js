// Wishlist (Madde 14). The sales manager's discount emails go to the people whose
// wishlist has the product (Madde 11).
// Uses the shared client like the order code: wishlist_items has no RLS policies for
// users. The user id always comes from the token, so nobody can read or change
// someone else's list.
const supabase = require('../config/supabaseClient');

const MAX_WISHLIST = 200;

function serverError(res, error) {
  console.error('Wishlist error:', error && error.message ? error.message : error);
  return res.status(500).json({ error: 'Internal server error' });
}

const toProductId = (value) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

// GET /wishlist -> [{ productId, addedAt, product }] newest first.
// product is the catalog row (price, discount, stock...), or null when it was removed from the store.
async function getWishlist(req, res) {
  const { data: rows, error } = await supabase
    .from('wishlist_items')
    .select('product_id, created_at')
    .eq('user_id', req.user.id)
    .order('created_at', { ascending: false })
    .limit(MAX_WISHLIST);
  if (error) return serverError(res, error);
  if (!rows || rows.length === 0) return res.status(200).json([]);

  const { data: products, error: productError } = await supabase
    .from('product_catalog')
    .select('*')
    .in('id', rows.map((row) => row.product_id));
  if (productError) return serverError(res, productError);

  const byId = new Map((products || []).map((p) => [p.id, p]));
  return res.status(200).json(rows.map((row) => ({
    productId: row.product_id,
    addedAt: row.created_at,
    product: byId.get(row.product_id) || null,
  })));
}

// POST /wishlist  body: { productId } -> 201 added, 200 when it was already there
async function addToWishlist(req, res) {
  const productId = toProductId(req.body && req.body.productId);
  if (!productId) return res.status(400).json({ error: 'productId must be a product id' });

  const { data: product, error: productError } = await supabase
    .from('product_catalog')
    .select('id')
    .eq('id', productId)
    .maybeSingle();
  if (productError) return serverError(res, productError);
  if (!product) return res.status(404).json({ error: 'Product not found' });

  const { error } = await supabase
    .from('wishlist_items')
    .insert({ user_id: req.user.id, product_id: productId });
  if (error) {
    // 23505 = already in the list (primary key user_id + product_id). Same answer as adding it.
    if (error.code === '23505') return res.status(200).json({ productId, added: false });
    return serverError(res, error);
  }
  return res.status(201).json({ productId, added: true });
}

// DELETE /wishlist/:productId -> 204
async function removeFromWishlist(req, res) {
  const productId = toProductId(req.params.productId);
  if (!productId) return res.status(400).json({ error: 'Invalid product id' });

  const { error } = await supabase
    .from('wishlist_items')
    .delete()
    .eq('user_id', req.user.id)
    .eq('product_id', productId);
  if (error) return serverError(res, error);
  return res.status(204).end();
}

module.exports = { getWishlist, addToWishlist, removeFromWishlist, MAX_WISHLIST };
