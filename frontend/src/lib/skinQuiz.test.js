// Skin quiz scoring and storage (Sprint 5)
import { describe, expect, test } from 'vitest'
import {
  QUESTIONS, SKIN_PROFILE_KEY, clearSkinProfile, isComplete, loadSkinProfile, pickForSkin, saveSkinProfile, skinLabel, skinProfile, suitsSkin,
} from './skinQuiz.js'

// A tiny in-memory stand-in for window.localStorage
const memoryStorage = (initial = {}) => {
  const data = { ...initial }
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v) },
    removeItem: (k) => { delete data[k] },
    data,
  }
}

const answers = (feel, reaction = 'rarely', concern = 'dullness') => ({ feel, reaction, concern })

describe('skin quiz questions', () => {
  test('there are three questions, each with its own answers', () => {
    expect(QUESTIONS).toHaveLength(3)
    QUESTIONS.forEach((q) => expect(q.options.length).toBeGreaterThanOrEqual(3))
  })

  test('the quiz is complete only when every question has a valid answer', () => {
    expect(isComplete(answers('Dry'))).toBe(true)
    expect(isComplete({ feel: 'Dry', reaction: 'rarely' })).toBe(false)
    expect(isComplete(answers('Greasy'))).toBe(false)
    expect(isComplete(null)).toBe(false)
  })
})

describe('skinProfile', () => {
  test('the first answer gives the skin type', () => {
    expect(skinProfile(answers('Oily'))).toEqual({ type: 'Oily', sensitive: false, concern: 'dullness' })
  })

  test('skin that often reacts is sensitive', () => {
    expect(skinProfile(answers('Dry', 'often')).sensitive).toBe(true)
  })

  test('sometimes reacting counts as sensitive only when redness is the main concern', () => {
    expect(skinProfile(answers('Normal', 'sometimes', 'redness')).sensitive).toBe(true)
    expect(skinProfile(answers('Normal', 'sometimes', 'acne')).sensitive).toBe(false)
  })

  test('an unfinished quiz has no result', () => {
    expect(skinProfile({ feel: 'Dry' })).toBeNull()
  })

  test('the label adds "sensitive" when it applies', () => {
    expect(skinLabel({ type: 'Dry', sensitive: true })).toBe('Dry and sensitive')
    expect(skinLabel({ type: 'Oily', sensitive: false })).toBe('Oily')
    expect(skinLabel(null)).toBe('')
  })
})

describe('suitsSkin', () => {
  const dry = { type: 'Dry', sensitive: false }
  const combination = { type: 'Combination', sensitive: true }

  test('a product for the same skin type suits her, in any letter case', () => {
    expect(suitsSkin({ skin: 'Dry' }, dry)).toBe(true)
    expect(suitsSkin({ skin: ' dry ' }, dry)).toBe(true)
    expect(suitsSkin({ skin: 'Oily' }, dry)).toBe(false)
  })

  test('"All" products suit everyone; "Sensitive" ones only sensitive skin', () => {
    expect(suitsSkin({ skin: 'All' }, dry)).toBe(true)
    expect(suitsSkin({ skin: 'Sensitive' }, dry)).toBe(false)
    expect(suitsSkin({ skin: 'Sensitive' }, combination)).toBe(true)
  })

  test('combination skin can use products for normal skin', () => {
    expect(suitsSkin({ skin: 'Normal' }, combination)).toBe(true)
    expect(suitsSkin({ skin: 'Combination' }, combination)).toBe(true)
  })

  test('no quiz or no skin type on the product means no match', () => {
    expect(suitsSkin({ skin: 'Dry' }, null)).toBe(false)
    expect(suitsSkin({ skin: null }, dry)).toBe(false)
    expect(suitsSkin({}, dry)).toBe(false)
  })
})

describe('saving the result in the browser', () => {
  test('a saved result is read back', () => {
    const storage = memoryStorage()
    saveSkinProfile({ type: 'Oily', sensitive: true, concern: 'acne' }, storage)
    expect(loadSkinProfile(storage)).toEqual({ type: 'Oily', sensitive: true, concern: 'acne' })
  })

  test('broken or unknown data counts as no quiz taken', () => {
    expect(loadSkinProfile(memoryStorage())).toBeNull()
    expect(loadSkinProfile(memoryStorage({ [SKIN_PROFILE_KEY]: '{not json' }))).toBeNull()
    expect(loadSkinProfile(memoryStorage({ [SKIN_PROFILE_KEY]: '{"type":"Purple","sensitive":false}' }))).toBeNull()
  })

  test('clearing forgets the result', () => {
    const storage = memoryStorage()
    saveSkinProfile({ type: 'Dry', sensitive: false, concern: 'dryness' }, storage)
    clearSkinProfile(storage)
    expect(loadSkinProfile(storage)).toBeNull()
  })

  test('a blocked browser storage does not break the page', () => {
    const blocked = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') }, removeItem: () => { throw new Error('blocked') } }
    expect(loadSkinProfile(blocked)).toBeNull()
    expect(() => saveSkinProfile({ type: 'Dry', sensitive: false }, blocked)).not.toThrow()
    expect(() => clearSkinProfile(blocked)).not.toThrow()
  })
})

describe('pickForSkin (home page "Picked for your skin")', () => {
  const dry = { type: 'Dry', sensitive: false }
  const list = [
    { id: 1, skin: 'Oily', stock: 5, rating: 5 },
    { id: 2, skin: 'Dry', stock: 0, rating: 5 },
    { id: 3, skin: 'All', stock: 4, rating: 3 },
    { id: 4, skin: 'Dry', stock: 9, rating: 4 },
  ]

  test('only products for her skin, in-stock and better rated first', () => {
    expect(pickForSkin(list, dry).map((p) => p.id)).toEqual([4, 3, 2])
  })

  test('keeps to the count and is empty without a quiz result', () => {
    expect(pickForSkin(list, dry, 1).map((p) => p.id)).toEqual([4])
    expect(pickForSkin(list, null)).toEqual([])
  })
})
