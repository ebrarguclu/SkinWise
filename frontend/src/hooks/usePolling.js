import { useEffect, useRef } from 'react'

// Calls fn now and then every `ms` while `enabled` is true (used for new chat messages).
// The latest fn is always used, so it can read fresh state without restarting the timer.
// A slow request is never overlapped by the next one.
export function usePolling(fn, ms, enabled = true) {
  const latest = useRef(fn)
  latest.current = fn

  useEffect(() => {
    if (!enabled) return undefined
    let stopped = false
    let timer = null
    const tick = async () => {
      try { await latest.current() } catch { /* the screen shows its own error */ }
      if (!stopped) timer = setTimeout(tick, ms)
    }
    tick()
    return () => { stopped = true; clearTimeout(timer) }
  }, [ms, enabled])
}
