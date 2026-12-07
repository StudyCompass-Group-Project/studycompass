import { useEffect, useState } from 'react'
import SessionControls from '../components/auth/SessionControls.jsx'
import WorkspaceNavigation from '../components/navigation/WorkspaceNavigation.jsx'
import { defaultPlanOptions, validatePlanOptions } from '../utils/studyPlan.js'
import { formatDate, fromDateKey, eventTimeLabel } from '../utils/calendar.js'
import './OnboardingSyllabus.css'
import './StudyPlan.css'

const hours = minutes => `${Number((minutes / 60).toFixed(2))} h`

export default function StudyPlan({ data, timeZone, busy, onSaved }) {
  const [options, setOptions] = useState(defaultPlanOptions)
  const [edits, setEdits] = useState({})
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { document.title = 'StudyCompass | Study plan'; document.getElementById('plan-heading')?.focus() }, [])
  const pending = busy || data.pendingSave
  const assignments = data.assignments.filter(a => !a.completed)
  const dirty = assignments.some(a => edits[a.id] !== undefined && edits[a.id] !== String(a.estimated_hours ?? ''))
  const dates = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  const preview = data.preview
  function change(key, value) {
    setOptions(current => ({ ...current, [key]: value })); setConfirmed(false); setError(''); data.discardPreview()
  }
  function resetEstimate(id) { setEdits(current => { const next = { ...current }; delete next[id]; return next }) }
  async function saveEstimate(id) {
    setError(''); setConfirmed(false)
    const problem = await data.saveEstimate(id, edits[id])
    if (problem) setError(problem); else resetEstimate(id)
  }
  async function generate(event) {
    event.preventDefault(); setConfirmed(false); setError('')
    const problem = dirty ? 'Save or reset your changed study-time estimates first.' : validatePlanOptions(options)
    if (problem) { setError(problem); return }
    setError(await data.previewPlan(options) || '')
  }
  async function save() {
    setError('')
    const firstStart = preview?.sessions[0]?.start_time
    const problem = await data.applyPlan(confirmed)
    if (problem) setError(problem); else onSaved(firstStart)
  }
  return <div className="sc-syllabus sp-page">
    <header className="sy-header"><a className="sy-brand" href="#/calendar-dashboard">StudyCompass</a><SessionControls /></header>
    <div className="sp-navigation"><WorkspaceNavigation current="study-plan" /></div>
    <main className="sy-main">
      <div className="sy-intro"><p className="sy-eyebrow">Study planning</p><h1 id="plan-heading" tabIndex={-1}>Make time for what’s due.</h1>
        <p>Choose your study hours, review a proposed plan, then save it to your calendar. Times use {timeZone}.</p></div>
      <div className="sy-actions sp-page-actions"><a className="sy-button" href="#/calendar-dashboard">View calendar</a><a className="sy-button" href="#/onboarding-study-availability">Edit blocked hours</a><button type="button" className="sy-button" disabled={pending || data.loading} onClick={() => { data.reload(); setEdits({}); setError(''); setConfirmed(false) }}>Reload saved coursework</button></div>
      {data.loading ? <section className="sy-card" role="status">Loading saved assignments and study sessions…</section> : data.error ? <section className="sy-error-box" role="alert">{data.error}</section> : <>
        <section className="sy-card sp-section" aria-labelledby="estimates-heading"><h2 id="estimates-heading">Study-time estimates</h2>
          <p className="sy-muted">These are total study hours needed for each assignment. Completed study sessions and future saved sessions count toward the total. Past unfinished sessions do not. Blank estimates use 2 hours; 0 means no study time is needed.</p>
          {assignments.length ? <div className="sp-table-scroll"><table className="sp-table"><thead><tr><th>Assignment</th><th>Deadline</th><th>Estimated hours</th><th>Changes</th></tr></thead><tbody>
            {assignments.map(a => {
              const event = data.events.find(item => item.assignmentId === a.id)
              const changed = edits[a.id] !== undefined && edits[a.id] !== String(a.estimated_hours ?? '')
              return <tr key={a.id}><td><strong>{a.title}</strong><span className="sp-secondary">{a.course_name}</span></td>
                <td>{event && <>{formatDate(fromDateKey(event.date), { month: 'short', day: 'numeric', year: 'numeric' })}<span className="sp-secondary">{eventTimeLabel(event)}</span></>}</td>
                <td><label className="sy-visually-hidden" htmlFor={`estimate-${a.id}`}>Total estimated hours for {a.title}</label><input id={`estimate-${a.id}`} type="number" min="0" max="99.99" step="0.25" placeholder="2 (default)" disabled={pending} value={edits[a.id] ?? String(a.estimated_hours ?? '')} onChange={e => { setEdits(current => ({ ...current, [a.id]: e.target.value })); setConfirmed(false); data.discardPreview() }} /></td>
                <td><div className="sy-actions"><button type="button" className="sy-button" disabled={pending || !changed} onClick={() => saveEstimate(a.id)}>Save</button>{changed && <button type="button" className="sy-text-button" disabled={pending} onClick={() => resetEstimate(a.id)}>Reset</button>}</div></td></tr>
            })}
          </tbody></table></div> : <p>No unfinished assignments are saved. <a href="#/syllabus-upload">Review a syllabus</a> to add deadlines.</p>}
          {dirty && <p className="sy-muted" role="status">Save or reset your changed estimates before generating a preview.</p>}
        </section>
        <form className="sy-card sp-section" onSubmit={generate} noValidate aria-busy={data.generating}>
          <h2>Plan a study window</h2><p className="sy-muted">Includes unfinished assignments due in the next selected days. Overdue assignments and later deadlines are outside this window. Date-only deadlines use the planning cutoff you approved.</p>
          <p className="sy-muted">Your saved blocked hours and transition buffers are kept free. To reschedule existing generated sessions after changing a buffer, enable replacement below and review the new preview.</p>
          <fieldset className="sy-form-fields" disabled={pending}>
            <div className="sp-options">
              <label>Days ahead<input type="number" min="1" max="28" value={options.days} onChange={e => change('days', e.target.value)} /></label>
              <label>Study from<input type="time" value={options.day_start} onChange={e => change('day_start', e.target.value)} /></label>
              <label>Study until<input type="time" value={options.day_end} onChange={e => change('day_end', e.target.value)} /></label>
              <label>Maximum session (minutes)<input type="number" min="30" max="240" value={options.max_session_minutes} onChange={e => change('max_session_minutes', e.target.value)} /></label>
            </div>
            <label className="sy-checkbox"><input type="checkbox" checked={options.replace} onChange={e => change('replace', e.target.checked)} /><span>Replace upcoming generated sessions for the assignments in this window. Completed, manual, and in-progress sessions are kept.</span></label>
            <p className="sy-muted">Sessions last at least 30 minutes. Gemini receives assignment details and free time slots to propose a plan. This does not run syllabus-image extraction. Generating a preview does not change your saved calendar.</p>
            <div className="sy-actions"><button className="sy-button sy-primary" type="submit" disabled={dirty || !assignments.length}>{data.generating ? 'Generating a preview…' : 'Generate plan preview'}</button></div>
          </fieldset>
          {data.generating && <div className="sy-actions" role="status"><p>Planning may take a minute. Saved sessions are unchanged.</p><button type="button" className="sy-button" onClick={data.cancelPreview}>Cancel preview</button></div>}
        </form>
        {(error || data.planError) && <p className="sy-error-box" role="alert">{error || data.planError}</p>}
        {data.message && <p className="sy-notice" role="status">{data.message}</p>}
        {preview && <section className="sy-card sp-section" aria-labelledby="plan-preview-heading">
          <h2 id="plan-preview-heading">Review your plan</h2>
          <p><strong>{preview.sessions.length} proposed sessions</strong> · {hours(preview.sessions.reduce((sum, s) => sum + (Date.parse(s.end_time) - Date.parse(s.start_time)) / 60000, 0))} of new study time</p>
          <p className="sy-muted">Preview only. {dates.format(new Date(preview.range_start))} to {dates.format(new Date(preview.range_end))}.</p>
          {preview.message && <p role="status">{preview.message}</p>}
          {preview.notes && <p className="sy-muted">Planner notes: {preview.notes}</p>}
          {preview.warnings?.map((warning, i) => <p className="sy-error" key={i}>{warning}</p>)}
          {preview.rejected_count > 0 && <p className="sy-muted">{preview.rejected_count} suggestions failed schedule checks and were excluded.</p>}
          {preview.coverage.length > 0 && <div className="sp-table-scroll"><table className="sp-table"><caption>Work covered by this preview</caption><thead><tr><th>Assignment</th><th>Needed</th><th>Proposed</th><th>Still unscheduled</th></tr></thead><tbody>{preview.coverage.map(a => <tr key={a.assignment_id}><td><strong>{a.title}</strong><span className="sp-secondary">{a.course_name}{a.default_estimate && ' · 2-hour default estimate'}</span></td><td>{hours(a.needed_minutes)}</td><td>{hours(a.scheduled_minutes)}</td><td className={a.remaining_minutes ? 'sy-error' : ''}>{hours(a.remaining_minutes)}</td></tr>)}</tbody></table></div>}
          {preview.sessions.length > 0 && <ol className="sp-session-list">{preview.sessions.map((s, i) => <li key={i}><strong>{s.title}</strong><span>{dates.format(new Date(s.start_time))} – {dates.format(new Date(s.end_time))}</span></li>)}</ol>}
          {preview.replacements.length > 0 && <details className="sp-replacements" open><summary>{preview.replacements.length} saved generated sessions will be replaced</summary><ul>{preview.replacements.map(s => <li key={s.id}>{s.title} · {dates.format(new Date(s.start_time))}</li>)}</ul></details>}
          {preview.sessions.length > 0 && <>
            {preview.coverage.some(a => a.remaining_minutes > 0) && <p className="sy-error">This is a partial plan. Some work remains unscheduled; review the table before saving.</p>}
            <label className="sy-checkbox"><input type="checkbox" checked={confirmed} disabled={pending || dirty} onChange={e => setConfirmed(e.target.checked)} /><span>I reviewed these sessions, any unscheduled work, and the {preview.replacements.length} sessions being replaced.</span></label>
            <div className="sy-actions"><button type="button" className="sy-button sy-primary" disabled={!confirmed || pending || dirty} onClick={save}>{pending ? 'Saving…' : 'Save this plan & open calendar'}</button><button type="button" className="sy-button" disabled={pending} onClick={() => { data.discardPreview(); setConfirmed(false) }}>Discard preview</button></div>
            <p className="sy-muted">Save before the first session starts. Previews expire after 15 minutes and must be regenerated if your saved schedule changes.</p>
          </>}
        </section>}
      </>}
    </main>
  </div>
}
