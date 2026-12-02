import { useRef, useState } from 'react'
import SyllabusLayout from '../components/syllabus/SyllabusLayout.jsx'
import SyllabusSource from '../components/syllabus/SyllabusSource.jsx'
import Icon from '../components/calendar/Icon.jsx'
import { DEADLINE_KINDS, validateSyllabusForSave } from '../utils/syllabus.js'

function ReviewField({ label, name, value, onChange, error, type = 'text', multiline = false, hint, ...props }) {
  const id = `sy-${name}`
  const Component = multiline ? 'textarea' : 'input'
  return <div className="sy-field">
    <label htmlFor={id}>{label}</label>
    <Component {...props} id={id} name={name} type={multiline ? undefined : type} value={value}
      maxLength={type === 'text' ? 4000 : undefined}
      rows={multiline ? 3 : undefined} onChange={event => onChange(event.target.value)}
      aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined} />
    {hint && <p className="sy-muted" id={`${id}-hint`}>{hint}</p>}
    {error && <p className="sy-error" id={`${id}-error`}>{error}</p>}
  </div>
}

export default function SyllabusManualReview({ draft, file, onFile, onChange, onApprove, saveError, busy, timeZone }) {
  const [confirmed, setConfirmed] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [actionError, setActionError] = useState('')
  const [removed, setRemoved] = useState(null)
  const [notice, setNotice] = useState('')
  const submitting = useRef(false)
  const errors = submitted && draft ? validateSyllabusForSave(draft, timeZone) : {}

  function change(next) {
    if (busy || submitting.current) return
    setConfirmed(false)
    setActionError('')
    onChange(next)
  }

  function courseField(field, value) {
    change({ ...draft, course: { ...draft.course, [field]: value } })
  }

  function deadlineField(id, field, value) {
    change({ ...draft, deadlines: draft.deadlines.map(item => item.id === id ? { ...item, [field]: value } : item) })
  }

  async function submit(event) {
    event.preventDefault()
    if (busy || submitting.current) return
    setSubmitted(true)
    const first = Object.keys(validateSyllabusForSave(draft, timeZone))[0]
    if (first) {
      setActionError('Check the highlighted fields before continuing.')
      document.getElementById(`sy-${first}`)?.focus()
      return
    }
    if (!confirmed) {
      setActionError('Confirm that you have reviewed the information before continuing.')
      document.getElementById('sy-confirm').focus()
      return
    }
    submitting.current = true
    try { setActionError(await onApprove(draft, confirmed) || '') }
    catch (error) { setActionError(error.message || 'The review could not be saved. Reload saved coursework before trying again.') }
    finally { submitting.current = false }
  }

  return (
    <SyllabusLayout step={3} title="Check the details. Make them yours."
      description="Compare the information with your syllabus. Correct anything that looks wrong, add missing deadlines, and remove items you don’t need.">
      {!draft ? <section className="sy-card sy-empty"><h2>No syllabus is waiting for review</h2><p>Upload a syllabus to start a review. Already confirmed items are on your calendar.</p><div className="sy-actions"><a className="sy-button sy-primary" href="#/syllabus-upload">Upload a syllabus</a><a className="sy-button" href="#/calendar-dashboard">View calendar</a></div></section>
        : <>
          <div className="sy-notice" role="status"><Icon name="check" size={22} /><div>
            <strong>{draft.isSample ? 'Sample information is ready to review' : 'Enter the details from your syllabus'}</strong>
            <p>{draft.isSample ? 'These details are examples, not extracted from your file. Edit them to match your syllabus.' : 'Use the document beside this form to enter your course and deadlines.'} Approving this review saves it to your account.</p>
          </div></div>
          <div className="sy-review-grid">
            <SyllabusSource file={file} source={draft.source} onFile={onFile} />
            <form className="sy-review-form" noValidate onSubmit={submit} aria-label="Review syllabus information" aria-busy={busy}>
              <fieldset className="sy-form-fields" disabled={busy}>
              <section className="sy-card" aria-labelledby="sy-course-heading">
                <div className="sy-section-heading"><h2 id="sy-course-heading">Course information</h2><span className="sy-badge">Editable</span></div>
                <div className="sy-field-grid">
                  <div className="sy-full"><ReviewField label="Course name (required)" name="course.name" value={draft.course.name} onChange={value => courseField('name', value)} error={errors['course.name']} /></div>
                  <ReviewField label="Course code" name="course.code" value={draft.course.code} error={errors['course.code']} onChange={value => courseField('code', value)} />
                  <ReviewField label="Term / semester" name="course.term" value={draft.course.term} error={errors['course.term']} onChange={value => courseField('term', value)} />
                  <div className="sy-full"><ReviewField label="Instructor" name="course.instructor" value={draft.course.instructor} error={errors['course.instructor']} onChange={value => courseField('instructor', value)} /></div>
                  <div className="sy-full"><ReviewField label="Course topics" name="course.topics" multiline value={draft.course.topics} onChange={value => courseField('topics', value)} hint="List one topic per line. Correct names or add topics that are missing." /></div>
                  <div className="sy-full"><ReviewField label="Course notes" name="course.notes" multiline value={draft.course.notes} onChange={value => courseField('notes', value)} /></div>
                </div>
              </section>
              <section className="sy-card" aria-labelledby="sy-deadlines-heading">
                <div className="sy-section-heading"><h2 id="sy-deadlines-heading">Deadlines & assignments</h2><span className="sy-badge">{draft.deadlines.length} items</span></div>
                <p className="sy-muted">Times use your account time zone: {timeZone}. If the syllabus gives no due time, choose a planning cutoff for scheduling; the calendar will still label the due time as unspecified.</p>
                {draft.reviewTimeZone && draft.reviewTimeZone !== timeZone && <p className="sy-error">This pending review was created in {draft.reviewTimeZone}. Check its dates and times before saving in {timeZone}.</p>}
                <div className="sy-deadlines">
                  {draft.deadlines.map((item, index) => {
                    const prefix = `deadlines.${item.id}`
                    return <fieldset className="sy-deadline" key={item.id}>
                      <legend>Deadline {index + 1}</legend>
                      <div className="sy-deadline-top"><span>{item.kind}</span><button type="button" className="sy-text-button"
                        aria-label={`Remove ${item.title || `deadline ${index + 1}`}`} onClick={() => {
                          setRemoved({ item, index }); change({ ...draft, deadlines: draft.deadlines.filter(row => row.id !== item.id) }); setNotice('Deadline removed. Use Undo removal to restore it.')
                        }}>Remove</button></div>
                      <div className="sy-field-grid">
                        <div className="sy-full"><ReviewField label="Title (required)" name={`${prefix}.title`} value={item.title} error={errors[`${prefix}.title`]} onChange={value => deadlineField(item.id, 'title', value)} /></div>
                        <div className="sy-field"><label htmlFor={`sy-${prefix}.kind`}>Type</label><select id={`sy-${prefix}.kind`} value={item.kind} onChange={event => deadlineField(item.id, 'kind', event.target.value)}>{DEADLINE_KINDS.map(kind => <option key={kind}>{kind}</option>)}</select></div>
                        <ReviewField label="Topic" name={`${prefix}.topic`} value={item.topic} onChange={value => deadlineField(item.id, 'topic', value)} />
                        <ReviewField label="Due date (required)" name={`${prefix}.date`} type="date" value={item.date} error={errors[`${prefix}.date`]} onChange={value => deadlineField(item.id, 'date', value)} />
                        <ReviewField label="Due time (optional)" name={`${prefix}.time`} type="time" value={item.time} error={errors[`${prefix}.time`]} onChange={value => deadlineField(item.id, 'time', value)} hint="Leave blank if unspecified." />
                        {!item.time && <div className="sy-full"><ReviewField label="Planning cutoff (required when due time is unknown)" name={`${prefix}.planningTime`} type="time" value={item.planningTime || ''} error={errors[`${prefix}.planningTime`]} onChange={value => deadlineField(item.id, 'planningTime', value)} hint="Choose when you want the work finished on this date. This is your planning preference, not a due time from the syllabus." /></div>}
                        <div className="sy-full"><ReviewField label="Notes" name={`${prefix}.notes`} multiline value={item.notes} onChange={value => deadlineField(item.id, 'notes', value)} /></div>
                      </div>
                    </fieldset>
                  })}
                </div>
                {!draft.deadlines.length && <p className="sy-empty">No deadlines to add. You can save the course without calendar items or add a deadline below.</p>}
                <div className="sy-actions"><button type="button" className="sy-button" disabled={draft.deadlines.length >= 100} onClick={() => {
                  const id = crypto.randomUUID()
                  change({ ...draft, deadlines: [...draft.deadlines, { id, title: '', kind: 'Assignment', topic: '', date: '', time: '', notes: '' }] })
                  requestAnimationFrame(() => document.getElementById(`sy-deadlines.${id}.title`)?.focus())
                }}><Icon name="plus" size={18} /> Add deadline</button>
                  {removed && <button type="button" className="sy-text-button" disabled={draft.deadlines.length >= 100} onClick={() => {
                    const deadlines = [...draft.deadlines]; deadlines.splice(removed.index, 0, removed.item)
                    change({ ...draft, deadlines }); setRemoved(null); setNotice('Deadline restored.')
                  }}>Undo removal</button>}
                </div>
                <p className="sy-muted" role="status">{notice}</p>
              </section>
              <section className="sy-card sy-confirm-card" aria-labelledby="sy-finish-heading">
                <h2 id="sy-finish-heading">Ready for your calendar?</h2>
                <p>{draft.deadlines.length} reviewed {draft.deadlines.length === 1 ? 'deadline' : 'deadlines'} will be added. Your availability and previously confirmed courses will be kept.</p>
                <label className="sy-checkbox"><input id="sy-confirm" type="checkbox" checked={confirmed} onChange={event => { setConfirmed(event.target.checked); setActionError('') }} /><span>I’ve checked the course information, deadlines, and planning cutoffs and want to save them to my account.</span></label>
                {(actionError || errors.form || saveError) && <p className="sy-error" role="alert">{actionError || errors.form || saveError}</p>}
                <div className="sy-actions">{!busy && <a className="sy-button" href="#/syllabus-upload">Back to upload</a>}<button className="sy-button sy-primary" type="submit">{busy ? 'Saving to your account…' : 'Confirm & open calendar'}</button></div>
                <p className="sy-muted sy-storage-note">{saveError ? 'Your latest edits are in memory only. Keep this tab open until approval succeeds.' : 'Unapproved edits stay in this browser tab. Approved courses and deadlines are saved to your account. The source file stays on your device.'}</p>
              </section>
              </fieldset>
            </form>
          </div>
        </>}
    </SyllabusLayout>
  )
}
