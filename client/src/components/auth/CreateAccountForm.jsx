import { useState } from 'react'
import { getPasswordRequirements, validateCreateAccount } from '../../utils/auth.js'
import AuthField from './AuthField.jsx'
import AuthIcon from './AuthIcon.jsx'
import { AccountCreatedError } from '../../services/authApi.js'

export default function CreateAccountForm({ onRegister, onSignInTab, busy }) {
  const [values, setValues] = useState({
    email: '', username: '', password: '', confirmPassword: '', permission: false,
  })
  const [submitted, setSubmitted] = useState(false)
  const [message, setMessage] = useState('')
  const [accountCreated, setAccountCreated] = useState(false)
  const errors = submitted ? validateCreateAccount(values) : {}
  const requirements = getPasswordRequirements(values.password)
  const completed = requirements.filter(rule => rule.met).length

  function handleChange(event) {
    const { name, value, type, checked } = event.target
    setValues(current => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
    setMessage('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy || accountCreated) return
    setSubmitted(true)
    const firstError = Object.keys(validateCreateAccount(values))[0]
    if (firstError) {
      event.currentTarget.elements.namedItem(firstError)?.focus()
      return
    }
    setMessage('')
    try {
      await onRegister({ email: values.email, username: values.username, password: values.password })
    } catch (error) {
      if (error instanceof AccountCreatedError) {
        setAccountCreated(true)
        setValues(current => ({ ...current, password: '', confirmPassword: '' }))
        setSubmitted(false)
      }
      setMessage(error.message)
    }
  }

  return (
    <form className="sc-auth-form" noValidate onSubmit={handleSubmit} aria-label="Create account"
      aria-describedby="sc-auth-session-note" aria-busy={busy}>
      <fieldset className="sc-auth-fields" disabled={busy || accountCreated}>
        <AuthField id="signup-email" name="email" label="Institutional or Personal Email"
          type="email" icon="email" value={values.email} onChange={handleChange}
          autoComplete="email" placeholder="name@university.edu" error={errors.email} />
        <AuthField id="signup-username" name="username" label="Academic Username"
          icon="person" value={values.username} onChange={handleChange} autoComplete="username"
          placeholder="your_username" hint="3–50 letters, numbers, underscores, dots, or hyphens." error={errors.username} />
        <div className="sc-auth-password-grid">
          <AuthField id="signup-password" name="password" label="Password" type="password"
            value={values.password} onChange={handleChange} autoComplete="new-password"
            placeholder="Minimum 8 characters" error={errors.password} describedBy="sc-auth-password-rules" />
          <AuthField id="signup-confirm" name="confirmPassword" label="Confirm Password" type="password"
            value={values.confirmPassword} onChange={handleChange} autoComplete="new-password"
            placeholder="Repeat password" error={errors.confirmPassword} />
        </div>
        <div className="sc-auth-requirements" id="sc-auth-password-rules">
          <div className="sc-auth-requirements-heading">
            <span>Password requirements</span>
            <strong>{values.password ? `${completed} of 3 met` : 'Awaiting input'}</strong>
          </div>
          <div className="sc-auth-meter" aria-hidden="true">
            {requirements.map((rule, index) => <span key={rule.label} data-filled={index < completed} />)}
          </div>
          <ul>
            {requirements.map(rule => (
              <li key={rule.label} data-met={rule.met}>
                <span aria-hidden="true">{rule.met ? '✓' : '•'}</span>
                <span className="sc-auth-sr-only">{rule.met ? 'Met: ' : 'Not met: '}</span>
                {rule.label}
              </li>
            ))}
          </ul>
        </div>
        <div className="sc-auth-permission">
          <label className="sc-auth-checkbox">
            <input type="checkbox" name="permission" checked={values.permission} onChange={handleChange}
              required aria-invalid={errors.permission ? true : undefined}
              aria-describedby={errors.permission ? 'signup-permission-error' : undefined} />
            <span>I have permission to upload and process my course syllabi.</span>
          </label>
          {errors.permission && <p className="sc-auth-error" id="signup-permission-error">{errors.permission}</p>}
        </div>
        <button className="sc-auth-submit" type="submit">
          {busy ? 'Creating your account…' : 'Create Account & Start Planning'} <AuthIcon name="check" size={18} />
        </button>
      </fieldset>
      <div className="sc-auth-feedback" role="status" aria-atomic="true">
        {message && <p>{message}</p>}
      </div>
      {accountCreated && <button type="button" className="sc-auth-submit" onClick={onSignInTab}>Go to Sign In</button>}
    </form>
  )
}
