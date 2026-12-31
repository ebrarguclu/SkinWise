import { useSearchParams } from 'react-router-dom'
import { useProducts } from '../hooks/useProducts.js'
import { useCategories } from '../hooks/useCategories.js'
import { resultsText, SORT_OPTIONS } from '../lib/search.js'
import ProductCard from '../components/ProductCard.jsx'
import PageHeader from '../components/PageHeader.jsx'
import EmptyState from '../components/EmptyState.jsx'
import Loader from '../components/Loader.jsx'
import { FOR_ME_PARAM, skinLabel, suitsSkin } from '../lib/skinQuiz.js'
import { useSkinProfile } from '../hooks/useSkinProfile.js'
import './Products.css'

// Product list and search results page (Jira: Safiye, Catalog & Search).
// Everything the customer picks lives in the URL, so the page can be shared or refreshed
// and the navbar search and home page category links open the right list:
//   /products?category=serum            products of one category
//   /products?q=vitamin c               search results (name, description or brand)
//   /products?q=rice&sort=price-asc     search results, cheapest first
// Filtering, searching and sorting are all done by the backend: GET /products?category=&q=&sort=
// Sold-out products are shown in the results, but ProductCard does not let them be added to the cart.
export default function Products() {
  const [params, setParams] = useSearchParams()
  const q = (params.get('q') || '').trim()
  const category = params.get('category') || ''
  const sort = params.get('sort') || ''
  // "Only for my skin" (Sprint 5): /products?forme=1, filtered here with the skin quiz result
  const skin = useSkinProfile()
  const forMe = Boolean(skin) && params.get(FOR_ME_PARAM) === '1'

  const { products: loaded, loading, error } = useProducts(category, { q, sort })
  const products = forMe ? loaded.filter((p) => suitsSkin(p, skin)) : loaded
  const { categories, loading: categoriesLoading } = useCategories()
  const current = categories.find((c) => c.slug === category)
  // A category in the link that does not exist (old or mistyped link)
  const unknownCategory = Boolean(category) && !categoriesLoading && categories.length > 0 && !current

  const set = (key, value) => {
    const next = new URLSearchParams(params)
    value ? next.set(key, value) : next.delete(key)
    setParams(next)
  }

  const title = q ? 'Search results' : current ? current.name : unknownCategory ? 'Category not found' : 'Shop'
  const subtitle = loading || error ? '' : resultsText(products.length, q, current?.name)
  const params2 = new URLSearchParams(params); params2.delete(FOR_ME_PARAM)
  const withoutForMe = `/products${params2.toString() ? `?${params2}` : ''}`

  return (
    <>
      <PageHeader title={title} subtitle={subtitle}>
        <div className="list-tools">
          {skin && (
            <button
              type="button"
              className={`cat-chip${forMe ? ' active' : ''}`}
              aria-pressed={forMe}
              onClick={() => set(FOR_ME_PARAM, forMe ? '' : '1')}
            >
              Only for my skin ({skinLabel(skin).toLowerCase()})
            </button>
          )}
          <select value={sort} onChange={(e) => set('sort', e.target.value)} aria-label="Sort">
            {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </PageHeader>

      {/* Screen readers hear how many products are left when the skin filter changes */}
      <p className="sr-only" role="status">{forMe && !loading && !error ? `${products.length} products for your skin` : ''}</p>

      {q && (
        <p className="search-note">
          <button type="button" className="link-btn" onClick={() => set('q', '')}>✕ Clear search</button>
        </p>
      )}

      {/* Category menu: "All" + one button per category from GET /categories */}
      <nav className="cat-menu" aria-label="Product categories">
        <button
          type="button"
          className={`cat-chip${category ? '' : ' active'}`}
          aria-pressed={!category}
          onClick={() => set('category', '')}
        >
          <span aria-hidden="true">🛍️</span> All
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`cat-chip${c.slug === category ? ' active' : ''}`}
            aria-pressed={c.slug === category}
            onClick={() => set('category', c.slug)}
          >
            <span aria-hidden="true">{c.icon}</span> {c.name}
          </button>
        ))}
      </nav>

      {loading ? (
        <Loader label="Loading products…" />
      ) : error ? (
        <EmptyState icon="⚠️" title="Products could not be loaded" text={error.status === 400 ? error.message : 'Please try again later.'} actionLabel="Show all products" actionTo="/products" />
      ) : products.length === 0 && forMe && loaded.length > 0 ? (
        <EmptyState
          icon="🔍"
          title="No products for your skin here"
          text="None of these products is marked for your skin type. Turn off the filter to see them all."
          actionLabel="Show all of them"
          actionTo={withoutForMe}
        />
      ) : products.length === 0 ? (
        <EmptyState
          icon="🔍"
          title={q ? `No results for “${q}”` : 'No products found'}
          text={q
            ? 'Check the spelling, try fewer words or search in all categories.'
            : current ? `There are no products in ${current.name} yet.`
              : unknownCategory ? 'This category does not exist. Pick one from the menu above.' : 'Try another category.'}
          actionLabel="Show all products"
          actionTo="/products"
        />
      ) : (
        <div className="grid">{products.map((p) => <ProductCard key={p.id} product={p} />)}</div>
      )}
    </>
  )
}
