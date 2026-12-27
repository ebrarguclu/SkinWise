// Skin quiz (Sprint 5): three questions -> the customer's skin profile.
// Products already carry a skin type (products.skin_type: Dry, Oily, Normal, Combination, Sensitive, All),
// so the result is used to mark the products that suit her. The result is kept in this browser
// (localStorage), so guests can take the quiz too and no database change is needed.

export const SKIN_PROFILE_KEY = 'sw_skin_profile'

export const SKIN_TYPES = ['Dry', 'Oily', 'Combination', 'Normal']

export const QUESTIONS = [
  {
    id: 'feel',
    text: 'How does your skin feel a few hours after washing your face?',
    options: [
      { value: 'Dry', label: 'Tight, rough or flaky' },
      { value: 'Oily', label: 'Shiny all over' },
      { value: 'Combination', label: 'Shiny forehead and nose, dry cheeks' },
      { value: 'Normal', label: 'Comfortable, neither dry nor shiny' },
    ],
  },
  {
    id: 'reaction',
    text: 'How does your skin react to new products?',
    options: [
      { value: 'often', label: 'It often turns red, itches or stings' },
      { value: 'sometimes', label: 'Sometimes, with strong products' },
      { value: 'rarely', label: 'Rarely or never' },
    ],
  },
  {
    id: 'concern',
    text: 'What would you most like to improve?',
    options: [
      { value: 'acne', label: 'Breakouts and shine' },
      { value: 'dryness', label: 'Dryness' },
      { value: 'redness', label: 'Redness and irritation' },
      { value: 'dullness', label: 'Dull or uneven tone' },
    ],
  },
]

// True when every question has one of its own answers.
export function isComplete(answers) {
  return QUESTIONS.every((q) => q.options.some((o) => o.value === answers?.[q.id]))
}

// Answers -> { type, sensitive, concern }. Returns null while the quiz is not finished.
// Sensitive: her skin reacts often, or she reacts sometimes and redness is what bothers her most.
export function skinProfile(answers) {
  if (!isComplete(answers)) return null
  const sensitive = answers.reaction === 'often' || (answers.reaction === 'sometimes' && answers.concern === 'redness')
  return { type: answers.feel, sensitive, concern: answers.concern }
}

// "Dry" / "Dry and sensitive"
export function skinLabel(profile) {
  if (!profile) return ''
  return profile.sensitive ? `${profile.type} and sensitive` : profile.type
}

// Does this product suit her skin? "All" products suit everyone; "Sensitive" products suit sensitive skin.
// A combination skin can use products made for normal skin too.
export function suitsSkin(product, profile) {
  const skin = String(product?.skin ?? '').trim().toLowerCase()
  if (!profile || !skin) return false
  if (skin === 'all') return true
  if (skin === 'sensitive') return profile.sensitive
  const type = profile.type.toLowerCase()
  return skin === type || (type === 'combination' && skin === 'normal')
}

// The URL flag for "Only for my skin" on the shop page: /products?forme=1
export const FOR_ME_PARAM = 'forme'

// Up to `count` products that suit her skin, in-stock ones first (home page "Picked for your skin").
export function pickForSkin(products, profile, count = 4) {
  return products
    .filter((p) => suitsSkin(p, profile))
    .sort((a, b) => (b.stock > 0) - (a.stock > 0) || (b.rating || 0) - (a.rating || 0))
    .slice(0, count)
}

// Reads the saved result; anything broken or unknown counts as "no quiz taken".
export function loadSkinProfile(storage = window.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(SKIN_PROFILE_KEY))
    if (!saved || !SKIN_TYPES.includes(saved.type) || typeof saved.sensitive !== 'boolean') return null
    return { type: saved.type, sensitive: saved.sensitive, concern: saved.concern ?? null }
  } catch {
    return null
  }
}

export function saveSkinProfile(profile, storage = window.localStorage) {
  try { storage.setItem(SKIN_PROFILE_KEY, JSON.stringify(profile)) } catch { /* storage full or blocked */ }
}

export function clearSkinProfile(storage = window.localStorage) {
  try { storage.removeItem(SKIN_PROFILE_KEY) } catch { /* storage blocked */ }
}
