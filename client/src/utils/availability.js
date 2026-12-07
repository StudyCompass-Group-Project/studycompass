import { addDays, fromDateKey, timeToMinutes, toDateKey, WEEKDAYS } from './calendar.js'
import { addCivilDays, localDateTime, localDayStart, localTimeToIso } from './timezone.js'

export const BUFFER_MINUTES = [0, 15, 30, 60]

export const CATEGORIES = [
  'Work / Job',
  'Commute',
  'Family / Personal',
  'Campus Organization',
  'Other',
]
export const AVAILABILITY_STORAGE_KEY = 'studycompass.preview.availability.v1'

function isDate(value) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    toDateKey(fromDateKey(value)) === value
  )
}

function isTime(value, allowEndOfDay = false) {
  return (
    typeof value === 'string' &&
    (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) || (allowEndOfDay && value === '24:00'))
  )
}

export function validateBlockedTime(block = {}) {
  const errors = {}
  if (typeof block.title !== 'string' || !block.title.trim())
    errors.title = 'Give this commitment a name.'
  else if (block.title.trim().length > 255) errors.title = 'Use 255 characters or fewer.'
  if (!CATEGORIES.includes(block.category)) errors.category = 'Choose a category.'
  if (typeof block.recurring !== 'boolean') errors.recurring = 'Choose whether this repeats weekly.'
  if (
    block.recurring &&
    (!Array.isArray(block.days) ||
      !block.days.length ||
      block.days.some((day) => !Number.isInteger(day) || day < 0 || day > 6) ||
      new Set(block.days).size !== block.days.length)
  )
    errors.days = 'Choose at least one day of the week.'
  if (block.recurring === false && !isDate(block.date)) errors.date = 'Choose a valid date.'
  if (block.recurring && block.startDate !== undefined && !isDate(block.startDate)) errors.startDate = 'Choose a valid start date.'
  if (!isTime(block.start)) errors.start = 'Enter a valid start time.'
  if (!isTime(block.end)) errors.end = 'Enter a valid end time.'
  else if (block.start === block.end)
    errors.end = 'Start and end must be different. Add separate blocks to cover a full day.'
  for (const field of ['bufferBefore', 'bufferAfter']) {
    if (block[field] !== undefined && !BUFFER_MINUTES.includes(block[field]))
      errors[field] = 'Choose 0, 15, 30, or 60 minutes.'
  }
  return errors
}

export function validateAvailability(blocks) {
  if (
    !Array.isArray(blocks) ||
    blocks.some(
      (block) =>
        !block ||
        typeof block.id !== 'string' ||
        !block.id ||
        Object.keys(validateBlockedTime(block)).length,
    ) ||
    new Set(blocks.map((block) => block.id)).size !== blocks.length
  ) {
    throw new Error('Blocked time contains invalid data. Review your availability before planning.')
  }
}

export function normalizeBlock(block) {
  return {
    id: block.id,
    title: block.title.trim(),
    category: block.category,
    days: block.recurring ? [...block.days].sort((a, b) => a - b) : [],
    start: block.start,
    end: block.end,
    recurring: block.recurring,
    date: block.recurring ? '' : block.date,
    bufferBefore: block.bufferBefore ?? 0,
    bufferAfter: block.bufferAfter ?? 0,
    ...(block.recurring && block.startDate ? { startDate: block.startDate } : {}),
  }
}

// The original commitment and its two buffers are separate display events.
// Convert each occurrence in the account's zone before applying elapsed minutes.
// UTC is the civil-clock default for the older preview utility callers.
export function availabilityEvents(blocks, firstDate, lastDate, timeZone = 'UTC') {
  validateAvailability(blocks)
  if (!isDate(firstDate) || !isDate(lastDate) || firstDate > lastDate)
    throw new Error('Invalid date range.')
  const events = []
  const lastDay = fromDateKey(addCivilDays(lastDate, 1))
  // Include two earlier days for long overnight shifts plus an after-buffer,
  // and tomorrow for a before-buffer reaching back into the visible last day.
  for (
    let day = addDays(fromDateKey(firstDate), -2);
    day <= lastDay;
    day = addDays(day, 1)
  ) {
    const key = toDateKey(day)
    for (const block of blocks) {
      const matches = block.recurring
        ? (!block.startDate || key >= block.startDate) && block.days.includes((day.getDay() + 6) % 7)
        : block.date === key
      if (!matches) continue
      const overnight = timeToMinutes(block.end) < timeToMinutes(block.start)
      const endDate = overnight ? addCivilDays(key, 1) : key
      let startMs, endMs, timingWarning = ''
      try {
        startMs = Date.parse(localTimeToIso(key, block.start, timeZone))
        endMs = Date.parse(localTimeToIso(endDate, block.end, timeZone))
      } catch {
        // Keep the calendar usable when a future weekly occurrence hits a DST
        // gap/repeat. Mark its civil-clock approximation; the server refuses
        // to generate/apply a plan with an unresolved occurrence in its window.
        timingWarning = 'A clock change makes this commitment time ambiguous or missing. Adjust its hours or the planning window before planning.'
        startMs = Date.parse(`${key}T${block.start}:00Z`)
        endMs = Date.parse(`${endDate}T${block.end}:00Z`)
      }
      const segments = [
        { kind: 'commitment', start: startMs, end: endMs },
        { kind: 'before', start: startMs - (block.bufferBefore ?? 0) * 60000, end: startMs },
        { kind: 'after', start: endMs, end: endMs + (block.bufferAfter ?? 0) * 60000 },
      ]
      for (const interval of segments) {
        if (interval.end <= interval.start) continue
        const buffer = interval.kind !== 'commitment'
        for (const segment of splitInterval(interval.start, interval.end, timingWarning ? 'UTC' : timeZone)) {
          if (segment.date < firstDate || segment.date > lastDate) continue
          events.push({
            id: `availability:${block.id}:${key}:${segment.date}${buffer ? `:${interval.kind}` : ''}`,
            availabilityBlockId: block.id,
            title: buffer ? `${interval.kind === 'before' ? 'Before' : 'After'} ${block.title}` : block.title,
            type: buffer ? 'buffer' : 'commitment',
            course: '', completed: false,
            description: buffer
              ? `Transition time ${interval.kind} ${block.title}. The planner keeps this time free for travel, preparation, or a break.`
              : `Blocked study time · ${block.category} · ${block.recurring ? 'Repeats weekly' : 'One-time commitment'}${overnight ? ' · Overnight shift (shown in daily segments)' : ''}.`,
            ...segment,
            timingWarning,
            ...(timingWarning ? { intervalStart: undefined, intervalEnd: undefined } : {}),
          })
        }
      }
    }
  }
  return events
}

function splitInterval(startMs, endMs, timeZone) {
  const first = localDateTime(startMs, timeZone), last = localDateTime(endMs, timeZone)
  const result = []
  for (let date = first.date; date <= last.date; date = addCivilDays(date, 1)) {
    if (date === last.date && last.time === '00:00') break
    const fromMs = date === first.date ? startMs : localDayStart(date, timeZone)
    const toMs = date === last.date ? endMs : localDayStart(addCivilDays(date, 1), timeZone)
    if (toMs <= fromMs) continue
    const start = date === first.date ? first.time : localDateTime(fromMs, timeZone).time, end = date === last.date ? last.time : '24:00'
    const durationMinutes = (toMs - fromMs) / 60000
    const layoutEnd = timeToMinutes(end) <= timeToMinutes(start)
      ? minutesToTime(Math.min(1440, timeToMinutes(start) + durationMinutes)) : end
    result.push({ date, start, end, layoutEnd, durationMinutes, intervalStart: fromMs, intervalEnd: toMs })
  }
  return result
}

function mergeIntervals(events) {
  const intervals = events
    .map((event) => [timeToMinutes(event.start), timeToMinutes(event.layoutEnd ?? event.end)])
    .sort((a, b) => a[0] - b[0])
  return intervals.reduce((merged, interval) => {
    const previous = merged.at(-1)
    if (previous && interval[0] <= previous[1]) previous[1] = Math.max(previous[1], interval[1])
    else merged.push([...interval])
    return merged
  }, [])
}

function minutesToTime(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

// Subtract blocked time from an EXPLICIT study window. Unblocked hours alone
// are not permission to schedule: the generator must also respect classes,
// existing sessions, deadlines, task dependencies, breaks, and user limits.
export function getAvailableStudyWindows(blocks, date, start, end, timeZone = 'UTC') {
  if (!isTime(start) || !isTime(end, true) || timeToMinutes(end) <= timeToMinutes(start)) {
    throw new Error('Provide a same-day study window with an end after its start.')
  }
  const blocked = mergeIntervals(availabilityEvents(blocks, date, date, timeZone))
  const limit = timeToMinutes(end)
  let cursor = timeToMinutes(start)
  const windows = []
  for (const [from, to] of blocked) {
    if (to <= cursor) continue
    if (from >= limit) break
    if (from > cursor)
      windows.push({
        date,
        start: minutesToTime(cursor),
        end: minutesToTime(Math.min(from, limit)),
      })
    cursor = Math.min(limit, Math.max(cursor, to))
  }
  if (cursor < limit) windows.push({ date, start: minutesToTime(cursor), end })
  return windows
}

// Half-open intervals permit a session to finish exactly when a shift starts.
// Malformed sessions fail closed; they must never be accepted as free time.
export function findStudyPlanConflicts(sessions, blocks, timeZone = 'UTC') {
  validateAvailability(blocks)
  if (!Array.isArray(sessions)) throw new Error('Study sessions must be an array.')
  return sessions.flatMap((session) => {
    const savedStart = Date.parse(session?.sessionStart), savedEnd = Date.parse(session?.sessionEnd)
    const hasInstants = Number.isFinite(savedStart) && Number.isFinite(savedEnd) && savedEnd > savedStart
    if (
      !session ||
      !isDate(session.date) ||
      !isTime(session.start) ||
      !isTime(session.end, true) ||
      (!hasInstants && timeToMinutes(session.end) <= timeToMinutes(session.start))
    ) {
      throw new Error(
        'Study sessions must have valid dates and same-day start/end times. Split overnight sessions first.',
      )
    }
    const conflicts = availabilityEvents(blocks, session.date, session.date, timeZone).filter(block => {
      if (hasInstants && block.intervalStart !== undefined)
        return savedStart < block.intervalEnd && savedEnd > block.intervalStart
      return timeToMinutes(session.start) < timeToMinutes(block.layoutEnd ?? block.end) &&
        timeToMinutes(session.layoutEnd ?? session.end) > timeToMinutes(block.start)
    })
    return conflicts.length ? [{ session, blocks: conflicts }] : []
  })
}

// Call immediately before accepting/saving a generated plan, using the latest
// shared availability. Reject the whole proposal; do not drop tasks silently.
export function assertStudyPlanRespectsAvailability(sessions, blocks, timeZone = 'UTC') {
  const conflicts = findStudyPlanConflicts(sessions, blocks, timeZone)
  if (conflicts.length) {
    const error = new Error(
      'The proposed study plan overlaps blocked time. Regenerate it using the current availability.',
    )
    error.conflicts = conflicts
    throw error
  }
  return sessions
}

export function summarizeAvailability(blocks, dates, timeZone = 'UTC') {
  let blockedMinutes = 0
  let daytimeOpenMinutes = 0
  for (const date of dates) {
    blockedMinutes += mergeIntervals(availabilityEvents(blocks, date, date, timeZone)).reduce(
      (sum, [start, end]) => sum + end - start,
      0,
    )
    daytimeOpenMinutes += getAvailableStudyWindows(blocks, date, '07:00', '22:00', timeZone).reduce(
      (sum, window) => sum + timeToMinutes(window.end) - timeToMinutes(window.start),
      0,
    )
  }
  return { blockedHours: blockedMinutes / 60, daytimeOpenHours: daytimeOpenMinutes / 60 }
}

export function blockDaysLabel(block) {
  return block.recurring ? block.days.map((day) => WEEKDAYS[day]).join(', ') : block.date
}

export function readAvailability(
  storage,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
) {
  try {
    const raw = (storage ?? window.sessionStorage).getItem(AVAILABILITY_STORAGE_KEY)
    if (!raw) return { blocks: [], completed: false, timeZone, error: '' }
    const saved = JSON.parse(raw)
    if (
      saved.version !== 1 ||
      typeof saved.completed !== 'boolean' ||
      saved.timeZone !== timeZone
    ) {
      throw new Error('Saved availability has an unsupported format or a different time zone.')
    }
    validateAvailability(saved.blocks)
    return {
      blocks: saved.blocks.map(normalizeBlock),
      completed: saved.completed,
      timeZone,
      error: '',
    }
  } catch {
    return {
      blocks: [],
      completed: false,
      timeZone,
      error:
        'Saved availability could not be loaded. Reload this page, or explicitly reset this preview to start over. Existing storage has not been changed.',
    }
  }
}

export function writeAvailability({ blocks, completed, timeZone }, storage) {
  validateAvailability(blocks)
  const value = {
    version: 1,
    blocks: blocks.map(normalizeBlock),
    completed: Boolean(completed),
    timeZone,
  }
  // Let the caller handle blocked storage/quota errors before changing app state.
  ;(storage ?? window.sessionStorage).setItem(AVAILABILITY_STORAGE_KEY, JSON.stringify(value))
}
