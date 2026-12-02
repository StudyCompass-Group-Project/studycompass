import { normalizeBlock, validateBlockedTime, validateAvailability } from './availability.js'

const categoryToApi = {
  'Work / Job': 'Work/job', Commute: 'commute', 'Family / Personal': 'family/personal',
  'Campus Organization': 'campus organization', Other: 'other',
}
const dayCodes = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']
const formatters = new Map()
const pad = value => String(value).padStart(2, '0')

export function validTimeZone(value) {
  if (typeof value !== 'string' || !value || value.length > 64) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true } catch { return false }
}

export function localDateTime(instant, timeZone) {
  if (!formatters.has(timeZone)) formatters.set(timeZone, new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }))
  const parts = Object.fromEntries(formatters.get(timeZone).formatToParts(new Date(instant)).map(p => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${pad(Number(parts.hour) % 24)}:${parts.minute}`, seconds: Number(parts.second) }
}

// Civil-date arithmetic is independent of the device's time zone.
export function addCivilDays(date, count) {
  const value = new Date(`${date}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + count)
  return value.toISOString().slice(0, 10)
}
const weekday = date => (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7

// Consider offsets on both sides of a DST transition, then round-trip every
// candidate. Never silently normalize a missing or repeated local clock time.
export function localTimeToIso(date, time, timeZone) {
  const wallMs = Date.parse(`${date}T${time}:00Z`)
  if (!Number.isFinite(wallMs) || !validTimeZone(timeZone)) throw new Error('Choose a valid date, time, and time zone.')
  const candidates = new Set()
  for (const hours of [-36, -12, 0, 12, 36]) {
    const sample = wallMs + hours * 3600000
    const local = localDateTime(sample, timeZone)
    const offset = Date.parse(`${local.date}T${local.time}:${pad(local.seconds)}Z`) - sample
    const candidate = wallMs - offset
    const roundTrip = localDateTime(candidate, timeZone)
    if (roundTrip.date === date && roundTrip.time === time) candidates.add(candidate)
  }
  if (candidates.size !== 1) throw new Error(`The time ${time} on ${date} ${candidates.size ? 'occurs twice' : 'does not exist'} in ${timeZone} because of a clock change. Choose another time or start date.`)
  return new Date([...candidates][0]).toISOString()
}

function readDays(rule, date) {
  if (!rule) return [weekday(date)]
  if (typeof rule !== 'string') throw new Error('Invalid recurrence rule.')
  const parts = {}
  for (const piece of rule.replace(/^RRULE:/i, '').split(';')) {
    const pair = piece.trim().toUpperCase().split('=')
    if (pair.length !== 2 || !pair[1] || parts[pair[0]] || !['FREQ', 'BYDAY'].includes(pair[0])) throw new Error('This repeat rule cannot be edited in the weekly availability form.')
    parts[pair[0]] = pair[1]
  }
  if (parts.FREQ === 'DAILY' && !parts.BYDAY) return [0, 1, 2, 3, 4, 5, 6]
  if (parts.FREQ !== 'WEEKLY') throw new Error('This repeat rule cannot be edited in the weekly availability form.')
  if (!parts.BYDAY) return [weekday(date)]
  const days = parts.BYDAY.split(',').map(code => dayCodes.indexOf(code.trim()))
  if (days.includes(-1) || new Set(days).size !== days.length) throw new Error('This repeat rule has unsupported weekdays.')
  return days.sort((a, b) => a - b)
}

export function availabilityFromApi(row, timeZone) {
  try {
    if (!Number.isSafeInteger(row?.id) || row.id < 1 || typeof row.is_recurring !== 'boolean') throw new Error('Invalid record.')
    const startMs = Date.parse(row.start_time), endMs = Date.parse(row.end_time)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || startMs % 60000 || endMs % 60000) throw new Error('This block needs whole-minute start and end times.')
    const start = localDateTime(startMs, timeZone), end = localDateTime(endMs, timeZone)
    const expectedEndDate = end.time < start.time ? addCivilDays(start.date, 1) : start.date
    if (end.time === start.time || end.date !== expectedEndDate) throw new Error('This block spans a full day or multiple days. It cannot be edited in this form.')
    const category = Object.keys(categoryToApi).find(key => categoryToApi[key] === row.category)
    const block = {
      id: String(row.id), title: row.name, category,
      start: start.time, end: end.time, recurring: row.is_recurring,
      days: row.is_recurring ? readDays(row.recurrence_rule, start.date) : [],
      date: row.is_recurring ? '' : start.date,
      ...(row.is_recurring ? { startDate: start.date } : {}),
    }
    validateAvailability([block])
    return normalizeBlock(block)
  } catch (error) {
    throw new Error(`Saved block ${row?.id ?? '(unknown)'} could not be loaded: ${error.message} The saved record has not been changed.`)
  }
}

export function availabilityToApi(block, timeZone, now = new Date()) {
  const errors = validateBlockedTime(block)
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0])
  let date = block.date
  if (block.recurring) {
    const begins = block.startDate || localDateTime(now, timeZone).date
    const offset = Math.min(...block.days.map(day => (day - weekday(begins) + 7) % 7))
    date = addCivilDays(begins, offset)
  }
  const endDate = block.end < block.start ? addCivilDays(date, 1) : date
  return {
    name: block.title.trim(), category: categoryToApi[block.category],
    start_time: localTimeToIso(date, block.start, timeZone),
    end_time: localTimeToIso(endDate, block.end, timeZone),
    is_recurring: block.recurring,
    recurrence_rule: block.recurring ? `FREQ=WEEKLY;BYDAY=${[...block.days].sort((a, b) => a - b).map(day => dayCodes[day]).join(',')}` : null,
  }
}
