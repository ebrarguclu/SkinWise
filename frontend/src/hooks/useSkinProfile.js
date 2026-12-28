import { useEffect, useState } from 'react'
import { SKIN_PROFILE_KEY, loadSkinProfile } from '../lib/skinQuiz.js'

// The skin quiz result saved in this browser (null before the quiz).
// Follows a change made in another tab, e.g. the quiz retaken there.
export function useSkinProfile() {
  const [profile, setProfile] = useState(() => loadSkinProfile())
  useEffect(() => {
    const onStorage = (e) => { if (e.key === null || e.key === SKIN_PROFILE_KEY) setProfile(loadSkinProfile()) }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  return profile
}
