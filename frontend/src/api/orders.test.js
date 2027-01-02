// @vitest-environment node
// (Node, not jsdom: jsdom's Blob has no .text(), and these tests only need fetch and storage.)
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fetchInvoicePdf } from './orders.js'

// Bug fix: Download PDF must refresh an expired login like every other request.
const pdfResponse = () => new Response('%PDF-1.7', { status: 200, headers: { 'Content-Type': 'application/pdf' } })
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

beforeEach(() => {
  localStorage.setItem('sw_session', JSON.stringify({ accessToken: 'old', refreshToken: 'r1' }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

describe('fetchInvoicePdf', () => {
  test('returns the PDF file and sends the login token', async () => {
    const fetchMock = vi.fn(async () => pdfResponse())
    vi.stubGlobal('fetch', fetchMock)

    const file = await fetchInvoicePdf(42)

    // size + type instead of file.text(): text() is missing on Blob in some Node versions
    expect(file.size).toBe('%PDF-1.7'.length)
    expect(file.type).toBe('application/pdf')
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/orders\/42\/invoice\/pdf$/)
    expect(options.headers.Authorization).toBe('Bearer old')
  })

  test('refreshes an expired login and tries again instead of failing with "session expired"', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(401, { error: 'Invalid or expired token' }))
      .mockResolvedValueOnce(json(200, { session: { accessToken: 'new', refreshToken: 'r2' } }))
      .mockResolvedValueOnce(pdfResponse())
    vi.stubGlobal('fetch', fetchMock)

    const file = await fetchInvoicePdf(42)

    // size + type instead of file.text(): text() is missing on Blob in some Node versions
    expect(file.size).toBe('%PDF-1.7'.length)
    expect(file.type).toBe('application/pdf')
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/auth\/refresh$/)
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer new')
  })

  test('passes on other errors with their status, e.g. 404 for someone else\'s order', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(404, { error: 'Order not found' })))

    await expect(fetchInvoicePdf(42)).rejects.toMatchObject({ status: 404, message: 'Order not found' })
  })
})
