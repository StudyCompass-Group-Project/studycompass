// Client-side feedback complements the existing server's validation. These
// checks never establish a session; only the authentication API can do that.
export function getPasswordRequirements(password) {
  return [
    { label: '8+ characters', met: [...password].length >= 8 },
    { label: '1+ number', met: /[0-9]/.test(password) },
    { label: '1+ symbol', met: /[\p{P}\p{S}]/u.test(password) },
  ]
}

export function validateSignIn({ identity = '', password = '' } = {}) {
  const errors = {}
  if (!identity.trim()) errors.identity = 'Enter your email or academic username.'
  // Do not apply new-account password rules to an existing account's password.
  if (!password) errors.password = 'Enter your password.'
  return errors
}

export function validateCreateAccount({
  email = '', username = '', password = '', confirmPassword = '', permission = false,
} = {}) {
  const errors = {}
  if (!email.trim()) errors.email = 'Enter your email address.'
  else if (email.trim().length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    errors.email = 'Enter a valid email address, such as name@university.edu.'
  }
  if (!username.trim()) errors.username = 'Choose an academic username.'
  else if (!/^[a-zA-Z0-9_.-]{3,50}$/.test(username.trim())) {
    errors.username = 'Use 3–50 letters, numbers, underscores, dots, or hyphens.'
  }
  if (!password) errors.password = 'Create a password.'
  else if (!getPasswordRequirements(password).every(rule => rule.met)) {
    errors.password = 'Use at least 8 characters, one number, and one symbol.'
  }
  else if (new TextEncoder().encode(password).length > 72) {
    errors.password = 'Use a shorter password (at most 72 bytes; emoji and accented characters can use more than one byte).'
  }
  if (!confirmPassword) errors.confirmPassword = 'Repeat your password.'
  else if (password !== confirmPassword) errors.confirmPassword = 'Passwords do not match.'
  if (!permission) errors.permission = 'Confirm you have permission to use your course syllabi.'
  return errors
}
