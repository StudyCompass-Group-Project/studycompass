import { useEffect, useRef, useState } from 'react'
import { assignmentInput, assignmentValues, futureGeneratedSessions } from '../../utils/assignments.js'
import { eventTimeLabel, formatDate, fromDateKey } from '../../utils/calendar.js'
import './AssignmentEditor.css'

export default function AssignmentEditor({ assignment, event, courseId, courses, sessions, timeZone,
  busy, needsReload, onSave, onComplete, onDelete, onClose, onReload }) {
  const [original] = useState(assignment)
  const [initial] = useState(() => assignmentValues(assignment, timeZone, courseId ?? courses[0]?.id ?? ''))
  const [values, setValues] = useState(initial)
  const [removeFuture, setRemoveFuture] = useState(false)
  const [mode, setMode] = useState('edit')
  const [errors, setErrors] = useState({}), [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const workingRef = useRef(false), dialog = useRef(null), form = useRef(null)
  const [openedAt] = useState(Date.now)
  const future = original ? futureGeneratedSessions(sessions, original.id, openedAt) : []
  const linked = original ? sessions.filter(s => s.assignment_id === original.id) : []
  const pending = busy || working
  const disabled = pending || needsReload
  const dirty = JSON.stringify(values) !== JSON.stringify(initial) || removeFuture
  const parsed = assignmentInput(values, original, timeZone)
  const canSave = !original || Object.keys(parsed.payload).length > 0 || removeFuture
  const dates = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })

  useEffect(() => {
    const node = dialog.current
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => {
    if (!dirty && !pending) return
    const warn = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, pending])

  function close() {
    if (pending) return
    if (mode === 'edit' && dirty && !window.confirm('Discard your unsaved assignment changes?')) return
    dialog.current.close(); onClose()
  }
  function change(name, value) {
    setValues(current => ({ ...current, [name]: value }))
    setErrors(current => ({ ...current, [name]: undefined })); setError('')
  }
  function reset() { setValues(initial); setRemoveFuture(false); setErrors({}); setError('') }
  async function run(action) {
    if (disabled || workingRef.current) return
    workingRef.current = true; setWorking(true); setError('')
    try {
      const problem = await action()
      if (problem) setError(problem)
      else { dialog.current.close(); onClose() }
    } catch { setError('The change could not be confirmed. Reload saved coursework before trying again.') }
    finally { workingRef.current = false; setWorking(false) }
  }
  async function submit(e) {
    e.preventDefault()
    if (disabled || workingRef.current) return
    const nextErrors = parsed.errors
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length) {
      form.current.querySelector(`[data-field="${Object.keys(nextErrors)[0]}"]`)?.focus()
      return
    }
    await run(() => onSave(values, original, removeFuture))
  }
  function confirm(action) {
    if (disabled || dirty) return
    setError(''); setRemoveFuture(future.length > 0 && action !== 'reopen'); setMode(action)
  }
  const fieldError = name => errors[name] && <span className="ae-error" id={`ae-${name}-error`}>{errors[name]}</span>
  const inputProps = name => ({ id: `ae-${name}`, 'data-field': name, 'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `ae-${name}-error` : undefined })
  const removalChoice = <div className="ae-session-choice">
    <label className="ae-check"><input type="checkbox" checked={removeFuture} disabled={disabled}
      onChange={e => setRemoveFuture(e.target.checked)} />
      <span>Remove upcoming, unfinished generated sessions for this assignment ({future.length} currently shown).</span></label>
    <p className="ae-muted">Past, completed, manual, and already-started sessions are kept. New study time requires a fresh plan preview.</p>
    {future.length > 0 && <details><summary>View sessions that can be removed</summary><ul className="ae-session-list">
      {future.map(s => <li key={s.id}><strong>{s.title}</strong><span>{dates.format(new Date(s.start_time))} – {dates.format(new Date(s.end_time))}</span></li>)}
    </ul></details>}
  </div>

  return <dialog ref={dialog} className="ae-dialog" aria-labelledby="ae-title" aria-describedby="ae-intro"
    onCancel={e => { e.preventDefault(); close() }} aria-busy={pending}>
    <div className="ae-heading"><div><p className="ae-eyebrow">{original ? original.completed ? 'Completed assignment' : 'Unfinished assignment' : 'New coursework'}</p>
      <h2 id="ae-title">{mode === 'delete' ? 'Delete assignment?' : mode === 'complete' ? 'Complete assignment?' : mode === 'reopen' ? 'Reopen assignment?' : original ? 'Edit assignment' : 'Add assignment'}</h2></div>
      <button type="button" className="ae-close" aria-label="Close assignment editor" disabled={pending} onClick={close}>×</button></div>
    <p id="ae-intro" className="ae-muted">Times use {timeZone}. Saved changes update Courses, your calendar, and future plan previews.</p>
    {error && <p className="ae-error-box" role="alert">{error}</p>}
    {needsReload && <div className="ae-error-box"><p>Reload saved coursework to check the current result. Your draft has not been submitted again.</p>
      <button type="button" className="ae-button" disabled={pending} onClick={() => {
        if (dirty && !window.confirm('Discard this draft and reload the saved coursework?')) return
        dialog.current.close(); onClose(); onReload()
      }}>Reload saved coursework</button></div>}
    {mode === 'edit' ? <>
      {event && <p className="ae-current-due"><strong>Current deadline:</strong> {formatDate(fromDateKey(event.date), { month: 'short', day: 'numeric', year: 'numeric' })} · {eventTimeLabel(event)}
        {!event.start && <span className="ae-secondary">Planning cutoff: {dates.format(new Date(original.due_date))}. Editing other fields preserves the unspecified due time.</span>}</p>}
      <form ref={form} onSubmit={submit} noValidate>
        <fieldset disabled={disabled} className="ae-fields">
          <label htmlFor="ae-courseId">Course<select {...inputProps('courseId')} value={values.courseId} disabled={Boolean(original) || disabled} onChange={e => change('courseId', e.target.value)}>
            <option value="">Choose a course</option>{courses.map(c => <option value={c.id} key={c.id}>{[c.code, c.name, c.semester].filter(Boolean).join(' · ')}</option>)}</select>{fieldError('courseId')}</label>
          <label htmlFor="ae-title-input">Assignment title<input id="ae-title-input" data-field="title" type="text" maxLength={255} value={values.title}
            onChange={e => change('title', e.target.value)} required aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? 'ae-title-error' : undefined} />{fieldError('title')}</label>
          <label htmlFor="ae-description">Description / notes<textarea {...inputProps('description')} rows={3} maxLength={10000} value={values.description} onChange={e => change('description', e.target.value)} />{fieldError('description')}</label>
          {original && <label className="ae-check"><input type="checkbox" checked={values.changeDeadline} onChange={e => {
            setValues(current => ({ ...current, changeDeadline: e.target.checked, dueDate: initial.dueDate,
              dueTime: e.target.checked && !event?.start ? '' : initial.dueTime }))
            setErrors({}); setError('')
          }} /><span>Change the due date or time</span></label>}
          {(!original || values.changeDeadline) && <div className="ae-columns">
            <label htmlFor="ae-dueDate">Due date<input {...inputProps('dueDate')} type="date" required value={values.dueDate} onChange={e => change('dueDate', e.target.value)} />{fieldError('dueDate')}</label>
            <label htmlFor="ae-dueTime">Due time<input {...inputProps('dueTime')} type="time" step="60" required value={values.dueTime} onChange={e => change('dueTime', e.target.value)} />{fieldError('dueTime')}</label>
          </div>}
          {(!original || values.changeDeadline) && <p className="ae-muted">Enter an explicit due time for a new or changed deadline. Saved study sessions keep their times unless you choose to remove upcoming generated sessions below.</p>}
          <label htmlFor="ae-estimatedHours">Total estimated study hours<input {...inputProps('estimatedHours')} type="number" min="0" max="99.99" step="0.25" placeholder="2 (default)" value={values.estimatedHours} onChange={e => change('estimatedHours', e.target.value)} />{fieldError('estimatedHours')}</label>
          <p className="ae-muted">Blank uses the planner’s 2-hour default. Zero means no study time is needed. Completed study sessions count toward this total.</p>
          {original && linked.length > 0 && removalChoice}
          <div className="ae-actions"><button type="submit" className="ae-button ae-primary" disabled={!canSave}>{pending ? 'Saving…' : original ? 'Save changes' : 'Add assignment'}</button>
            {dirty && <button type="button" className="ae-button" onClick={reset}>Reset changes</button>}</div>
        </fieldset>
      </form>
      {original && <div className="ae-management">
        <p className="ae-muted">{dirty ? 'Save or reset your edits before changing completion or deleting.' : 'Completing an assignment stops the planner from assigning it more study time.'}</p>
        <div className="ae-actions"><button type="button" className="ae-button" disabled={disabled || dirty} onClick={() => confirm(original.completed ? 'reopen' : 'complete')}>{original.completed ? 'Mark unfinished' : 'Mark completed'}</button>
          <button type="button" className="ae-button ae-danger" disabled={disabled || dirty} onClick={() => confirm('delete')}>Delete assignment</button></div>
      </div>}
    </> : <div className="ae-confirmation">
      <p><strong>{original.title}</strong></p>
      <p>{mode === 'delete' ? 'This removes the assignment and its deadline from Courses and the calendar. This cannot be undone.'
        : mode === 'complete' ? 'This updates course progress and stops new study planning for this assignment.' : 'This marks the assignment unfinished and makes it eligible for planning again.'}</p>
      {mode !== 'reopen' && removalChoice}
      {mode === 'delete' && <p className="ae-muted">Retained study sessions stay on the calendar as history or standalone study time.</p>}
      <div className="ae-actions"><button type="button" className={`ae-button ${mode === 'delete' ? 'ae-danger' : 'ae-primary'}`} disabled={disabled}
        onClick={() => run(() => mode === 'delete' ? onDelete(original, true, removeFuture) : onComplete(original, mode === 'complete', removeFuture))}>
        {pending ? 'Saving…' : mode === 'delete' ? 'Delete assignment' : mode === 'complete' ? 'Confirm completion' : 'Mark unfinished'}</button>
        <button type="button" className="ae-button" disabled={pending} onClick={() => { setMode('edit'); setRemoveFuture(false); setError('') }}>Back to editor</button></div>
    </div>}
    <div className="ae-footer"><button type="button" className="ae-button" disabled={pending} onClick={close}>Close</button></div>
  </dialog>
}
