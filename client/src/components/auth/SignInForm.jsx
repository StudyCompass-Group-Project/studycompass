import { useState } from 'react'
import { validateSignIn } from '../../utils/auth.js'
import AuthField from './AuthField.jsx'
import AuthIcon from './AuthIcon.jsx'

export default function SignInForm({ onForgotPassword, onSignIn, busy }) {
  const [values, setValues] = useState({ identity: '', password: '' })
  const [submitted, setSubmitted] = useState(false)
  const [message, setMessage] = useState('')
  const errors = submitted ? validateSignIn(values) : {}

  function handleChange(event) {
    const { name, value, type, checked } = event.target
    setValues(current => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
    setMessage('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy) return
    setSubmitted(true)
    const firstError = Object.keys(validateSignIn(values))[0]
    if (firstError) {
      event.currentTarget.elements.namedItem(firstError)?.focus()
      return
    }
    setMessage('')
    try {
      await onSignIn({ identifier: values.identity, password: values.password })
    } catch (error) {
      setMessage(error.message)
    }
  }

  return (
    <form className="sc-auth-form" noValidate onSubmit={handleSubmit} aria-label="Sign in"
      aria-describedby="sc-auth-session-note" aria-busy={busy}>
      <fieldset className="sc-auth-fields" disabled={busy}>
        <AuthField id="signin-identity" name="identity" label="Email or Academic Username"
          icon="school" value={values.identity} onChange={handleChange} autoComplete="username"
          placeholder="name@university.edu or username" error={errors.identity} />
        <AuthField id="signin-password" name="password" label="Password" type="password"
          icon="lock" value={values.password} onChange={handleChange} autoComplete="current-password"
          placeholder="Enter your password" error={errors.password}
          action={<button type="button" className="sc-auth-text-button" onClick={onForgotPassword}>
            Forgot password?
          </button>} />
        <p className="sc-auth-hint">Your session lasts up to 7 days. Sign out when you finish on a shared computer.</p>
        <button className="sc-auth-submit" type="submit">
          {busy ? 'Signing in…' : 'Sign In to StudyCompass'} <AuthIcon name="arrow" size={18} />
        </button>
      </fieldset>
      <div className="sc-auth-feedback" role="status" aria-atomic="true">
        {message && <p>{message}</p>}
      </div>
    </form>
  )
}
