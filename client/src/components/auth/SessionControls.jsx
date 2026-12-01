import { useSession } from './SessionContext.jsx'
import './SessionControls.css'

export default function SessionControls() {
  const { user, onLogout, logoutPending, logoutError } = useSession()
  return (
    <div className="sc-session">
      <div className="sc-session-actions">
        <span className="sc-session-user" title={user.username}>Signed in as <strong>{user.username}</strong></span>
        <button type="button" onClick={onLogout} disabled={logoutPending}>
          {logoutPending ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
      {logoutError && <p className="sc-session-error" role="alert">{logoutError} You are still signed in; try signing out again.</p>}
    </div>
  )
}
