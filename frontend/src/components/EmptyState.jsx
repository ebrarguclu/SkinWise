import { Link } from 'react-router-dom'

export default function EmptyState({ icon = '🧴', title, text, actionLabel, actionTo }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden="true">{icon}</div>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
      {actionLabel && <Link to={actionTo} className="btn btn-primary">{actionLabel}</Link>}
    </div>
  )
}
