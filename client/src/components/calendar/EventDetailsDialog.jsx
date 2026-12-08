import { useEffect, useRef, useState } from 'react'
import {
  EVENT_TYPES,
  eventTimeLabel,
  formatDate,
  fromDateKey,
  timeToMinutes,
} from '../../utils/calendar.js'
import Icon from './Icon.jsx'

export default function EventDetailsDialog({ event, onClose, isDemo, timeZone, onComplete, busy, onEditAssignment, assignmentBusy }) {
  const dialogRef = useRef(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    // Native dialog traps focus and restores focus to the triggering button.
    return () => dialog.close()
  }, [])

  function closeDialog() {
    // Close before React removes the dialog, so the browser can restore focus.
    dialogRef.current.close()
    onClose()
  }

  return (
    <dialog
      className="sc-dialog"
      ref={dialogRef}
      aria-labelledby="event-title"
      onCancel={(e) => {
        e.preventDefault()
        closeDialog()
      }}
    >
      <div className="sc-dialog-top">
        <span className="sc-eyebrow">{EVENT_TYPES[event.type]}</span>
        <button
          type="button"
          className="sc-icon-button"
          aria-label="Close details"
          onClick={closeDialog}
        >
          <Icon name="close" />
        </button>
      </div>
      <h2 id="event-title">{event.title}</h2>
      <p className="sc-dialog-course">{event.course || 'Personal'}</p>
      <dl className="sc-event-details">
        <div>
          <dt>Date</dt>
          <dd>
            {formatDate(fromDateKey(event.date), {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}
          </dd>
        </div>
        <div>
          <dt>{event.type === 'deadline' ? 'Due time' : 'Time'}</dt>
          <dd>
            {eventTimeLabel(event)} {event.start && <small>({timeZone || 'local time'})</small>}
          </dd>
        </div>
        {event.end && (
          <div>
            <dt>Duration</dt>
            <dd>
              {event.sessionStart ? Math.round((Date.parse(event.sessionEnd) - Date.parse(event.sessionStart)) / 60000) : event.durationMinutes ?? timeToMinutes(event.end) - timeToMinutes(event.start)} minutes
            </dd>
          </div>
        )}
        {event.location && (
          <div>
            <dt>Location</dt>
            <dd>{event.location}</dd>
          </div>
        )}
        <div>
          <dt>Status</dt>
          <dd>
            {event.availabilityBlockId ? 'Blocked for study' : event.completed
              ? 'Completed'
              : event.type === 'deadline'
                ? 'Not completed'
                : 'Scheduled'}
          </dd>
        </div>
      </dl>
      {event.sessionStart && <p className="sc-muted">Full session: {new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'long' }).format(new Date(event.sessionStart))} – {new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'long' }).format(new Date(event.sessionEnd))}</p>}
      {error && <p role="alert" className="sy-error">{error}</p>}
      {event.timingWarning && <p role="alert" className="sy-error">{event.timingWarning}</p>}
      {event.scheduleWarning && <p role="alert" className="sy-error">{event.scheduleWarning}</p>}
      {event.description && (
        <p className="sc-event-description">{event.description}</p>
      )}
      {event.isSample && <p className="sc-muted">Sample data saved after review. These details were not extracted from your file.</p>}
      {isDemo && !event.isSample && (
        <p className="sc-muted">
          This is sample data. Editing and saving will be connected in a later
          task.
        </p>
      )}
      <div className="sc-dialog-footer">
        {onEditAssignment && <button type="button" className="sc-button" disabled={assignmentBusy} onClick={() => { dialogRef.current.close(); onEditAssignment() }}>Open assignment</button>}
        {event.sessionId && onComplete && <button type="button" className="sc-button sc-button-dark" disabled={busy} onClick={async () => {
          setError(''); setError(await onComplete(event.sessionId, !event.completed) || '')
        }}>{busy ? 'Saving…' : event.completed ? 'Mark unfinished' : 'Mark completed'}</button>}
        {event.availabilityBlockId && <a className="sc-button" href="#/onboarding-study-availability">Edit blocked hours</a>}
        <button
          type="button"
          className="sc-button sc-button-dark"
          onClick={closeDialog}
        >
          Close details
        </button>
      </div>
    </dialog>
  )
}
