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

// Display segments need the first real instant of a date, even in zones whose
// clocks change at midnight. This is not a conversion of a user-entered time:
// those still use the strict function above and reject gaps/repeated times.
export function localDayStart(date, timeZone) {
  try { return Date.parse(localTimeToIso(date, '00:00', timeZone)) } catch {
    const center = Date.parse(`${date}T12:00:00Z`) / 60000
    let low = center - 36 * 60, high = center + 36 * 60
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (localDateTime(middle * 60000, timeZone).date < date) low = middle + 1
      else high = middle
    }
    if (localDateTime(low * 60000, timeZone).date !== date) throw new Error('This calendar date does not exist in the selected time zone.')
    return low * 60000
  }
}
