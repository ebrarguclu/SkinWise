// Prices a customer sees (Jira DP-64, Safiye - Catalog & Search).
// The backend sends both price (normal price) and final_price (after the discount).
// The customer always pays final_price, so product cards and the guest cart must
// show it too, not the normal price.

const toNumber = (value) => (value === null || value === undefined || value === '' ? NaN : Number(value))

// { price, finalPrice, discounted }
// discounted is true only when final_price is really lower than the normal price;
// then the card shows the normal price struck through next to it.
export function priceInfo(product = {}) {
  const price = toNumber(product.price)
  const finalPrice = toNumber(product.final_price ?? product.finalPrice)
  const discounted = Number.isFinite(price) && Number.isFinite(finalPrice) && finalPrice < price
  return { price, finalPrice: discounted ? finalPrice : price, discounted }
}

// The price the customer pays for one item: final_price when there is a discount,
// otherwise the normal price.
export const customerPrice = (product) => priceInfo(product).finalPrice
