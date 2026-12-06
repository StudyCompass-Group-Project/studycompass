// Preview data is still tab-local, but each authenticated account gets its own
// namespace. Do not migrate anonymous preview data into a real account.
export function createAccountStorage(userId, getStorage = () => window.sessionStorage) {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new Error('An account ID is required.')
  const prefix = `studycompass.account.${userId}.`
  return {
    getItem: key => getStorage().getItem(`${prefix}${key}`),
    setItem: (key, value) => getStorage().setItem(`${prefix}${key}`, value),
  }
}

export const workspaceRoutes = ['onboarding-study-availability', 'calendar-dashboard', 'syllabus-upload', 'syllabus-review', 'courses', 'study-plan', 'settings']

export function initialWorkspaceRoute(requested, availability, syllabus) {
  if (workspaceRoutes.includes(requested)) return requested
  if (availability.completed && syllabus.draft) return 'syllabus-review'
  if (syllabus.courses.length) return 'calendar-dashboard'
  if (availability.completed) return 'syllabus-upload'
  return 'onboarding-study-availability'
}
