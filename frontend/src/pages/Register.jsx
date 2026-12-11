import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../context/ToastContext.jsx'

// Sign-up (Madde 14): name, email and password are needed; tax ID and home address
// are optional here and can be added later on the profile page.
// No confirmation email is sent: the account works at once.
const REQUIRED = ['name', 'email', 'password']

export default function Register() {
  const [f, setF] = useState({ name: '', email: '', password: '', taxId: '', address: '' })
  const [busy, setBusy] = useState(false)
  const { user, register } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const on = (k) => (e) => setF({ ...f, [k]: e.target.value })

  // A guest who came from checkout goes back there after signing up.
  if (user) return <Navigate to={location.state?.from || '/'} replace />

  const submit = async (e) => {
    e.preventDefault()
    if (REQUIRED.some((k) => !f[k].trim())) return toast.error('Please fill in your name, email and password')
    if (f.password.length < 8) return toast.error('Password must be at least 8 characters')
    const taxId = f.taxId.replace(/\s+/g, '')
    if (taxId && !/^[0-9]{10,11}$/.test(taxId)) return toast.error('Tax ID must be 10 or 11 digits')
    setBusy(true)
    try {
      const form = { name: f.name, email: f.email, password: f.password }
      if (taxId) form.taxId = taxId
      if (f.address.trim()) form.address = f.address.trim()
      if (await register(form)) {
        toast.success('Account created')
      } else {
        toast.success('Account created. Please log in.')
        navigate('/login', { state: location.state })
      }
    } catch (error) {
      toast.error(error.status ? error.message : 'Could not reach the server. Please try again.')
      setBusy(false)
    }
  }

  return (
    <form className="card pad auth" onSubmit={submit}>
      <h1>Sign up</h1>
      <label>Full name<input value={f.name} onChange={on('name')} /></label>
      <label>Email<input type="email" value={f.email} onChange={on('email')} /></label>
      <label>Password<input type="password" value={f.password} onChange={on('password')} autoComplete="new-password" /></label>
      <label>Home address <small className="muted">(optional)</small><textarea rows={2} value={f.address} onChange={on('address')} maxLength={500} autoComplete="street-address" /></label>
      <label>Tax ID <small className="muted">(optional, 10 or 11 digits)</small><input value={f.taxId} onChange={on('taxId')} inputMode="numeric" maxLength={14} /></label>
      <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Signing up…' : 'Sign up'}</button>
      <p className="muted center-text">Already have an account? <Link to="/login" state={location.state} className="link">Log in</Link></p>
    </form>
  )
}
