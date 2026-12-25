import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.jsx'
import { isStaff } from '../lib/roles.js'

export default function Footer() {
  const { user } = useAuth()

  return (
    <footer className="footer">
      <div className="container footer-grid">
        <div>
          <div className="logo">Skin<span>Wise</span></div>
          <p className="muted">Skincare shopping personalised to your skin.</p>
        </div>
        <div>
          <h4>Shop</h4>
          <Link to="/products">All products</Link>
          <Link to="/wishlist">Wishlist</Link>
          <Link to="/cart">Cart</Link>
        </div>
        <div>
          <h4>Account</h4>
          <Link to="/profile">Profile</Link>
          <Link to="/orders">My orders</Link>
          {!user && <Link to="/login">Log in</Link>}
        </div>
        {/* Only managers and support agents see the admin link (DP-106) */}
        {isStaff(user) && (
          <div>
            <h4>Management</h4>
            <Link to="/admin">Admin panel</Link>
          </div>
        )}
      </div>
      <div className="footer-bottom">© 2026 SkinWise · CS 308 Software Engineering · Sabancı University</div>
    </footer>
  )
}
