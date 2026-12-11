// Runs before every test file.
// Adds matchers like toBeInTheDocument() and cleans the fake page between tests.
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => cleanup())

// Node 22+ has its own experimental localStorage, which is undefined unless Node is started
// with --localstorage-file, and it hides jsdom's. Tests then fail with "reading 'clear'".
// Give the tests a simple in-memory storage in that case (browsers are not affected).
function memoryStorage() {
  let data = new Map()
  return {
    getItem: (k) => (data.has(String(k)) ? data.get(String(k)) : null),
    setItem: (k, v) => { data.set(String(k), String(v)) },
    removeItem: (k) => { data.delete(String(k)) },
    clear: () => { data = new Map() },
    key: (i) => [...data.keys()][i] ?? null,
    get length() { return data.size },
  }
}
for (const name of ['localStorage', 'sessionStorage']) {
  let works = false
  try { works = typeof globalThis[name]?.clear === 'function' } catch { works = false }
  if (!works) {
    const storage = memoryStorage()
    // window and globalThis must share one storage, or the code and the test see different data
    for (const target of new Set([globalThis, globalThis.window].filter(Boolean))) {
      Object.defineProperty(target, name, { value: storage, configurable: true, writable: true })
    }
  }
}

// Pass to <MemoryRouter future={routerFuture}> in tests to opt in to React Router v7
// behaviour early, which also hides its "future flag" warnings in the test output.
export const routerFuture = { v7_startTransition: true, v7_relativeSplatPath: true }
