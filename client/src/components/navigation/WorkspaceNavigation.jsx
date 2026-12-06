import Icon from '../calendar/Icon.jsx'

const pages = [
  ['calendar-dashboard', 'Calendar Dashboard', 'calendar'],
  ['courses', 'My Courses', 'book'],
  ['study-plan', 'Study Plan', 'compass'],
  ['onboarding-study-availability', 'Study Availability', 'clock'],
  ['settings', 'Settings', 'settings'],
]

export default function WorkspaceNavigation({ current, mobile = false }) {
  return (
    <nav aria-label={mobile ? 'Mobile navigation' : 'Main navigation'}
      className={mobile
        ? 'grid grid-cols-2 gap-1 border-b border-gray-200 bg-white p-3 lg:hidden'
        : 'flex flex-col gap-1'}>
      {pages.map(([route, label, icon]) => (
        <a key={route} href={`#/${route}`} aria-current={route === current ? 'page' : undefined}
          className={`flex items-center gap-2 rounded-lg px-3 py-3 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 ${route === current
            ? 'bg-gray-900 text-white'
            : 'text-gray-600 hover:bg-gray-100 hover:text-black'}`}>
          <Icon name={icon} size={18} />{label}
        </a>
      ))}
    </nav>
  )
}
