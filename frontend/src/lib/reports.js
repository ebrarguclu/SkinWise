// Helpers for the manager reports (Madde 11). Pure functions, easy to test.

// Date -> "2026-12-11" in Istanbul time, the same days the backend uses
export function istanbulDay(date = new Date()) {
  return new Date(new Date(date).getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

// Default range: the last 30 days, today included
export function lastDays(count = 30, now = new Date()) {
  const to = istanbulDay(now)
  const from = istanbulDay(new Date(new Date(now).getTime() - (count - 1) * 24 * 60 * 60 * 1000))
  return { from, to }
}

// '' when the range is fine, otherwise what is wrong
export function rangeProblem(from, to) {
  if (!from || !to) return 'Choose both dates'
  if (to < from) return 'The end date must be on or after the start date'
  return ''
}

// A "nice" top for the chart's axis: 0..max rounded up to 1, 2, 2.5 or 5 x 10^n
// True when the dates hold at least one sale or cost; otherwise the chart would be empty (DP-141)
export function hasSales(days) {
  return Array.isArray(days) && days.some((d) => Number(d.revenue) !== 0 || Number(d.cost) !== 0 || Number(d.profit) !== 0)
}

export function niceMax(value) {
  const v = Math.abs(Number(value)) || 0
  if (v === 0) return 10
  const power = 10 ** Math.floor(Math.log10(v))
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * power >= v) return step * power
  }
  return 10 * power
}

// Chart scale for days that may have negative profit (refunds): { top, bottom }
export function chartScale(days) {
  const values = days.flatMap((d) => [d.revenue, d.cost, d.profit])
  const top = niceMax(Math.max(0, ...values))
  const lowest = Math.min(0, ...values)
  const bottom = lowest < 0 ? -niceMax(lowest) : 0
  return { top, bottom }
}

// Groups days into weeks when the range is long, so the bars stay readable
export function groupDays(days, maxBars = 45) {
  if (days.length <= maxBars) return days.map((d) => ({ ...d, label: d.date.slice(5) }))
  const size = Math.ceil(days.length / maxBars)
  const groups = []
  for (let i = 0; i < days.length; i += size) {
    const part = days.slice(i, i + size)
    const sum = (key) => Math.round(part.reduce((s, d) => s + d[key] * 100, 0)) / 100
    groups.push({ date: part[0].date, label: part[0].date.slice(5), revenue: sum('revenue'), cost: sum('cost'), profit: sum('profit') })
  }
  return groups
}

// Opens a file (Blob) in a new tab, e.g. a PDF to print
export function openBlob(blob) {
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank', 'noopener')
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// Saves a file (Blob) with the given name
export function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
