// Input rules for the product manager's catalog screens (Madde 9, 12) and the sales
// manager's prices (Madde 11). Pure functions, so they are easy to test.

const SLUG_FORMAT = /^[a-z0-9-]+$/;
const MAX_TEXT = 200;
const MAX_DESCRIPTION = 2000;
const MAX_PRICE = 100000;
const MAX_STOCK = 100000;
const MAX_BADGES = 6;

// Madde 9: every product has these. price is set once by the product manager when the
// product is added; after that only the sales manager changes it (Madde 11).
const TEXT_FIELDS = {
  name: 'Name',
  brand: 'Brand',
  model: 'Model',
  serialNumber: 'Serial number',
  warrantyStatus: 'Warranty status',
  distributor: 'Distributor',
};

const COLUMN = {
  name: 'name',
  brand: 'brand',
  model: 'model',
  serialNumber: 'serial_number',
  warrantyStatus: 'warranty_status',
  distributor: 'distributor',
  description: 'description',
  categoryId: 'category_id',
  price: 'price',
  cost: 'cost',
  stock: 'stock',
  skinType: 'skin_type',
  badges: 'badges',
  emoji: 'emoji',
  imageUrl: 'image_url',
};

// A number from 0 to max with at most 2 decimals (12.99 yes, 12.999 no)
const isMoney = (value, max) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max
  && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

// Checks POST (partial = false: everything required) or PATCH (partial = true) of a product.
// Returns { values } with database column names, or { error }.
function cleanProduct(body, { partial = false } = {}) {
  const input = body && typeof body === 'object' ? body : {};
  const values = {};
  const has = (key) => input[key] !== undefined;

  for (const [key, label] of Object.entries(TEXT_FIELDS)) {
    if (!has(key)) {
      if (!partial) return { error: `${label} is required` };
      continue;
    }
    if (typeof input[key] !== 'string' || input[key].trim() === '') return { error: `${label} is required` };
    if (input[key].trim().length > MAX_TEXT) return { error: `${label} must be at most ${MAX_TEXT} characters` };
    values[COLUMN[key]] = input[key].trim();
  }

  if (has('description') || !partial) {
    if (typeof input.description !== 'string' || input.description.trim() === '') return { error: 'Description is required' };
    if (input.description.trim().length > MAX_DESCRIPTION) return { error: `Description must be at most ${MAX_DESCRIPTION} characters` };
    values.description = input.description.trim();
  }

  if (has('categoryId') || !partial) {
    const id = Number(input.categoryId);
    if (!Number.isInteger(id) || id <= 0) return { error: 'Choose a category' };
    values.category_id = id;
  }

  if (!partial) {
    if (!isMoney(input.price, MAX_PRICE) || input.price === 0) return { error: 'Price must be a positive amount with at most 2 decimals' };
    values.price = input.price;
  } else if (has('price')) {
    return { error: 'Prices are set by the sales manager' };
  }

  // Cost for profit reports (Madde 11). Empty = 50% of the sale price is used.
  if (has('cost')) {
    if (input.cost === null || input.cost === '') values.cost = null;
    else if (!isMoney(input.cost, MAX_PRICE)) return { error: 'Cost must be an amount with at most 2 decimals' };
    else values.cost = input.cost;
  }

  // Stock is set when the product is added; later changes go through the stock endpoint.
  if (!partial) {
    const stock = input.stock === undefined ? 0 : input.stock;
    if (!Number.isInteger(stock) || stock < 0 || stock > MAX_STOCK) return { error: `Stock must be a whole number from 0 to ${MAX_STOCK}` };
    values.stock = stock;
  } else if (has('stock')) {
    return { error: 'Use the stock buttons to change the stock' };
  }

  if (has('skinType')) {
    if (input.skinType !== null && typeof input.skinType !== 'string') return { error: 'Skin type must be text' };
    values.skin_type = input.skinType ? input.skinType.trim().slice(0, 50) || null : null;
  }
  if (has('badges')) {
    if (!Array.isArray(input.badges) || input.badges.length > MAX_BADGES
      || !input.badges.every((b) => typeof b === 'string' && b.trim() !== '' && b.trim().length <= 30)) {
      return { error: `Badges must be a list of at most ${MAX_BADGES} short labels` };
    }
    values.badges = [...new Set(input.badges.map((b) => b.trim()))]; // the same label twice is shown once
  }
  if (has('emoji')) {
    if (typeof input.emoji !== 'string' || input.emoji.trim() === '' || input.emoji.length > 8) return { error: 'Emoji must be one emoji' };
    values.emoji = input.emoji.trim();
  }
  if (has('imageUrl')) {
    if (input.imageUrl === null || input.imageUrl === '') values.image_url = null;
    else if (typeof input.imageUrl !== 'string' || !/^https:\/\/\S{1,500}$/.test(input.imageUrl.trim())) {
      return { error: 'Image URL must start with https://' };
    } else values.image_url = input.imageUrl.trim();
  }

  if (partial && Object.keys(values).length === 0) return { error: 'Nothing to update' };
  return { values };
}

// Stock change by the product manager: +5 when a delivery arrives, -2 for broken items.
function cleanStockChange(body) {
  const change = body && body.change;
  if (!Number.isInteger(change) || change === 0 || Math.abs(change) > MAX_STOCK) {
    return { error: `Change must be a whole number other than 0 (at most ${MAX_STOCK})` };
  }
  return { change };
}

const MAX_SLUG = 50;

// Letters that NFKD cannot split into a basic letter + accent. Without this the Turkish
// "Bakımı" became "bak-m" in the address of the category page.
const SPECIAL_LETTERS = { ı: 'i', ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd' };

// "Sun Care" -> "sun-care", "Göz Bakımı" -> "goz-bakimi"
function slugify(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ıßøæœłđ]/g, (letter) => SPECIAL_LETTERS[letter])
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_SLUG)
    .replace(/^-+|-+$/g, '');
}

function cleanCategory(body) {
  const input = body && typeof body === 'object' ? body : {};
  if (typeof input.name !== 'string' || input.name.trim() === '') return { error: 'Category name is required' };
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (name.length > 50) return { error: 'Category name must be at most 50 characters' };

  // The slug may be typed; when it is empty it is made from the name
  const typed = typeof input.slug === 'string' ? input.slug.trim() : '';
  const slug = typed || slugify(name);
  if (!slug) return { error: 'Type a slug for this category: small letters, numbers and dashes' }; // e.g. a name in Japanese
  if (!SLUG_FORMAT.test(slug)) return { error: 'Slug may only use small letters, numbers and dashes' };
  if (slug.length > MAX_SLUG) return { error: `Slug must be at most ${MAX_SLUG} characters` };

  const icon = typeof input.icon === 'string' && input.icon.trim() ? input.icon.trim().slice(0, 8) : '🧴';
  return { values: { name, slug, icon } };
}

// Two categories that customers cannot tell apart ("Serums" and "serums") are not allowed.
// The database only stops names that are exactly the same.
// -> the category that already uses the name or the slug, or null
const sameText = (a, b) => String(a).trim().toLocaleLowerCase('en') === String(b).trim().toLocaleLowerCase('en');
function findSameCategory(categories, { name, slug }) {
  return (categories || []).find((c) => sameText(c.name, name) || c.slug === slug) || null;
}

// Sales manager (Madde 11): a new price, and a discount rate for some products.
function cleanPrice(body) {
  const price = body && body.price;
  if (!isMoney(price, MAX_PRICE) || price === 0) return { error: 'Price must be a positive amount with at most 2 decimals' };
  return { price };
}

function cleanDiscount(body) {
  const input = body && typeof body === 'object' ? body : {};
  const rate = input.rate;
  if (!isMoney(rate, 99.99)) {
    return { error: 'Discount rate must be from 0 to 99.99 percent' };
  }
  const ids = Array.isArray(input.productIds) ? input.productIds : [];
  if (ids.length === 0 || ids.length > 200) return { error: 'Choose between 1 and 200 products' };
  if (!ids.every((id) => Number.isInteger(id) && id > 0)) return { error: 'Product ids must be numbers' };
  return { rate, productIds: [...new Set(ids)] };
}

// Price after discount, as the product_catalog view works it out (rounded to cents)
const discountedPrice = (price, rate) => Math.round(Number(price) * (1 - rate / 100) * 100) / 100;

module.exports = {
  cleanProduct,
  cleanStockChange,
  cleanCategory,
  findSameCategory,
  cleanPrice,
  cleanDiscount,
  discountedPrice,
  slugify,
  MAX_STOCK,
};
