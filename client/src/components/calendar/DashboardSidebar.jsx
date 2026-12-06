import Icon from './Icon.jsx'
import { useSession } from '../auth/SessionContext.jsx'

export default function DashboardSidebar({ availabilityEnabled = false, syllabusEnabled = false }) {
  const { user } = useSession()
  return (
    <aside className="sc-sidebar">
      <a
        className="sc-brand"
        href={availabilityEnabled ? '#/calendar-dashboard' : '#calendar-dashboard'}
        aria-label="StudyCompass calendar dashboard"
      >
        <Icon name="compass" size={32} />
        <span>
          <strong>StudyCompass</strong>
          <small>ACADEMIC OS</small>
        </span>
      </a>
      {syllabusEnabled ? <a className="sc-button sc-button-dark sc-upload" href="#/syllabus-upload"><Icon name="plus" size={17} /> Upload Syllabus</a> : <button
        className="sc-button sc-button-dark sc-upload"
        type="button"
        disabled
        title="Syllabus upload will be connected in a later task"
      >
        <Icon name="plus" size={17} /> Upload Syllabus
      </button>}
      <nav aria-label="Main navigation" className="sc-navigation">
        <a href={availabilityEnabled ? '#/calendar-dashboard' : '#calendar-dashboard'} aria-current="page">
          <Icon name="calendar" />
          Calendar Dashboard
        </a>
        <a href="#/courses">
          <Icon name="book" />
          My Courses
        </a>
        <a href="#/study-plan"><Icon name="compass" />Study Plan</a>
        {availabilityEnabled ? <a href="#/onboarding-study-availability">
          <Icon name="clock" /> Study Availability
        </a> : <button
          type="button"
          disabled
          title="Availability page is in development"
        >
          <Icon name="clock" />
          Study Availability
        </button>}
        <a href="#/settings">
          <Icon name="settings" />
          Settings
        </a>
      </nav>
      <p className="sc-nav-note">Your availability, approved coursework, and study sessions are saved to your account. Review a plan before saving it to your calendar.</p>
      <div className="sc-profile">
        <span className="sc-avatar">
          <Icon name="book" />
        </span>
        <div>
          <strong style={{ overflowWrap: 'anywhere' }}>{user.username}</strong>
          <small>Your academic workspace</small>
        </div>
      </div>
    </aside>
  )
}
