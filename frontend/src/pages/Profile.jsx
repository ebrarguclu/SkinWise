import { useState } from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { useToast } from '../context/ToastContext.jsx'
import PageHeader from '../components/PageHeader.jsx'
import Button from '../components/Button.jsx'

// Profile page (Madde 14): the customer sees her name, email address and home address,
// and can fill in or change her name, tax ID and home address.
export default function Profile() {
  const { user, updateProfile } = useAuth()
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({ name: user.name || '', taxId: user.taxId || '', address: user.address || '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const on = (key) => (e) => setForm({ ...form, [key]: e.target.value })

  const start = () => {
    setForm({ name: user.name || '', taxId: user.taxId || '', address: user.address || '' })
    setError('')
    setEditing(true)
  }

  const save = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return setError('Please enter your name')
    const taxId = form.taxId.replace(/\s+/g, '')
    if (taxId && !/^[0-9]{10,11}$/.test(taxId)) return setError('Tax ID must be 10 or 11 digits')
    setBusy(true)
    setError('')
    try {
      await updateProfile({ name: form.name.trim(), taxId, address: form.address.trim() })
      toast.success('Profile saved')
      setEditing(false)
    } catch (err) {
      setError(err.status ? err.message : 'Could not reach the server. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const missing = !user.address || !user.taxId
  return (
    <>
      <PageHeader title="My Profile" />
      {!editing ? (
        <div className="card pad auth">
          <div><small className="muted block">Full name</small>{user.name || '—'}</div>
          <div><small className="muted block">Email</small>{user.email}</div>
          <div><small className="muted block">Home address</small><span style={{ whiteSpace: 'pre-wrap' }}>{user.address || 'Not added yet'}</span></div>
          <div><small className="muted block">Tax ID</small>{user.taxId || 'Not added yet'}</div>
          {missing && <p className="muted" style={{ margin: 0 }}>Add your home address and tax ID so they appear on your invoices and checkout.</p>}
          <Button variant="outline" onClick={start}>Edit profile</Button>
        </div>
      ) : (
        <form className="card pad auth" onSubmit={save} noValidate>
          <label>Full name<input value={form.name} onChange={on('name')} maxLength={100} autoComplete="name" /></label>
          <label>Email<input value={user.email} disabled /></label>
          <label>Home address<textarea rows={3} value={form.address} onChange={on('address')} maxLength={500} autoComplete="street-address" /></label>
          <label>Tax ID <small className="muted">(10 or 11 digits)</small><input value={form.taxId} onChange={on('taxId')} inputMode="numeric" maxLength={14} /></label>
          {error && <p className="stock out" role="alert" style={{ margin: 0 }}>{error}</p>}
          <div className="row gap-s">
            <Button type="submit" loading={busy}>Save</Button>
            <Button variant="outline" onClick={() => setEditing(false)} disabled={busy}>Cancel</Button>
          </div>
        </form>
      )}
    </>
  )
}
