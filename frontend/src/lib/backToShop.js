// "Back to shop" on the product page (Jira DP-68, Safiye - Catalog & Search).
// Product cards remember the list the customer came from (its search, category and
// sort) in the link state, so going back opens the same list instead of all products.

// Link state for a product card: <Link to=... state={shopLinkState(location)}>
export const shopLinkState = (location) => ({ backTo: `${location.pathname}${location.search}` })

// Where "Back to shop" goes. Only paths inside this site are used ("/..." but not
// "//other-site"), so a strange state can never send the customer elsewhere.
export function backToShopPath(state) {
  const to = state && state.backTo
  return typeof to === 'string' && to.startsWith('/') && !to.startsWith('//') ? to : '/products'
}
