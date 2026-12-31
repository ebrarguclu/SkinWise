import { useEffect, useState } from 'react'
import PageHeader from '../../components/PageHeader.jsx'
import Loader from '../../components/Loader.jsx'
import ErrorMessage from '../../components/ErrorMessage.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import Button from '../../components/Button.jsx'
import { fetchRevenue } from '../../api/sales.js'
import { formatPrice } from '../../data/products.js'
import { chartScale, groupDays, hasSales, lastDays, rangeProblem } from '../../lib/reports.js'
import './Admin.css'

const COLORS = { revenue: '#2f7d5b', cost: '#c9d3cd', profit: '#d0864b' }

// Bars: revenue and cost of each day (or week); line: profit. Plain SVG, no chart library.
function RevenueChart({ days }) {
  const bars = groupDays(days)
  const { top, bottom } = chartScale(bars)
  const W = 760
  const H = 280
  const pad = { left: 64, right: 12, top: 12, bottom: 34 }
  const plotW = W - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom
  const y = (v) => pad.top + ((top - v) / (top - bottom)) * plotH
  const slot = plotW / bars.length
  const barW = Math.max(Math.min(slot / 2.6, 18), 1.5)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => bottom + (top - bottom) * t)
  const labelEvery = Math.ceil(bars.length / 10)
  const profitPath = bars.map((d, i) => `${i === 0 ? 'M' : 'L'}${pad.left + slot * i + slot / 2},${y(d.profit)}`).join(' ')

  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="adm-chart" role="img" aria-label="Revenue, cost and profit chart">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#9aa59f' : '#e3e8e5'} />
            <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#6b7770">${Math.round(t).toLocaleString('en-US')}</text>
          </g>
        ))}
        {bars.map((d, i) => {
          const x = pad.left + slot * i + slot / 2
          return (
            <g key={d.date}>
              <title>{`${d.date}: revenue ${formatPrice(d.revenue)}, cost ${formatPrice(d.cost)}, profit ${formatPrice(d.profit)}`}</title>
              <rect x={x - barW} y={Math.min(y(d.revenue), y(0))} width={barW} height={Math.abs(y(0) - y(d.revenue))} fill={COLORS.revenue} rx="2" />
              <rect x={x} y={Math.min(y(d.cost), y(0))} width={barW} height={Math.abs(y(0) - y(d.cost))} fill={COLORS.cost} rx="2" />
              {i % labelEvery === 0 && <text x={x} y={H - 12} textAnchor="middle" fontSize="11" fill="#6b7770">{d.label}</text>}
            </g>
          )
        })}
        <path d={profitPath} fill="none" stroke={COLORS.profit} strokeWidth="2.2" />
        {bars.map((d, i) => <circle key={d.date} cx={pad.left + slot * i + slot / 2} cy={y(d.profit)} r="2.6" fill={COLORS.profit} />)}
      </svg>
      <figcaption className="adm-legend">
        <span style={{ '--c': COLORS.revenue }}>Revenue</span>
        <span style={{ '--c': COLORS.cost }}>Cost</span>
        <span style={{ '--c': COLORS.profit }}>Profit / loss</span>
        {bars.length < days.length && <small className="muted">Each bar is {Math.ceil(days.length / bars.length)} days</small>}
      </figcaption>
    </figure>
  )
}

// Sales manager (Madde 11): revenue, cost and profit or loss between two dates, with a chart.
// Cost = the product's cost, or 50% of the price paid when the product manager left it empty.
export default function AdminReports() {
  const [range, setRange] = useState(lastDays(30))
  const [report, setReport] = useState(null)
  const [state, setState] = useState('loading')
  const [error, setError] = useState('')

  const load = async (r = range) => {
    const problem = rangeProblem(r.from, r.to)
    if (problem) { setError(problem); return }
    setError('')
    setState('loading')
    try {
      setReport(await fetchRevenue(r.from, r.to))
      setState('ready')
    } catch (e) {
      setError(e.status === 400 ? e.message : '')
      setState('error')
    }
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const preset = (count) => { const r = lastDays(count); setRange(r); load(r) }
  const t = report?.totals

  return (
    <>
      <PageHeader title="Revenue & Profit" subtitle="Money from orders minus product cost, between two dates. Approved refunds are taken off on the day they are approved." />

      <form className="adm-range" onSubmit={(e) => { e.preventDefault(); load() }}>
        <label>From<input type="date" value={range.from} max={range.to} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label>To<input type="date" value={range.to} min={range.from} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        <Button type="submit">Show</Button>
        <Button variant="ghost" size="sm" onClick={() => preset(7)}>Last 7 days</Button>
        <Button variant="ghost" size="sm" onClick={() => preset(30)}>Last 30 days</Button>
        <Button variant="ghost" size="sm" onClick={() => preset(365)}>Last year</Button>
      </form>
      {error && <p className="stock out" role="alert">{error}</p>}

      {state === 'loading' && <Loader label="Working out the numbers…" />}
      {state === 'error' && !error && <ErrorMessage title="The report could not be loaded" onRetry={() => load()} />}
      {state === 'ready' && report && (
        <>
          <div className="adm-totals">
            <div className="card"><small className="muted">Revenue</small><strong>{formatPrice(t.revenue)}</strong><small className="muted">{t.orders} orders</small></div>
            <div className="card"><small className="muted">Cost</small><strong>{formatPrice(t.cost)}</strong></div>
            <div className="card"><small className="muted">{t.profit < 0 ? 'Loss' : 'Profit'}</small><strong className={t.profit < 0 ? 'adm-profit-neg' : ''}>{formatPrice(t.profit)}</strong></div>
            <div className="card"><small className="muted">Refunds approved</small><strong>{t.refunds}</strong></div>
          </div>
          {hasSales(report.days)
            ? <div className="card pad"><RevenueChart days={report.days} /></div>
            : <EmptyState icon="📊" title="No sales in these dates" text="Pick a wider date range to see the chart." />}
        </>
      )}
    </>
  )
}
