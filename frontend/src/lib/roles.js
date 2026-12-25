// Who may open the admin panel (Jira DP-106).
// The same roles are used by RequireAuth in App.jsx; the backend checks them again on every request.
export const STAFF_ROLES = ['product_manager', 'sales_manager', 'support_agent']

// true when the logged-in user is a manager or a support agent
export const isStaff = (user) => Boolean(user && STAFF_ROLES.includes(user.role))
