/**
 * Real Gregorian calendar helpers for 2027, 2028, and any year.
 * Month is 1-based (1 = January .. 12 = December).
 */

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

export function daysInMonth(year, month) {
  // Using UTC avoids local DST/timezone drift
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/**
 * Monday = 0, Tuesday = 1, ..., Sunday = 6
 */
export function firstWeekdayMondayZero(year, month) {
  const jsDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  return (jsDay + 6) % 7
}

export function formatIsoDate(year, month, day) {
  const y = String(year).padStart(4, '0')
  const m = String(month).padStart(2, '0')
  const d = String(day).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function buildMonthGrid(year, month) {
  const totalDays = daysInMonth(year, month)
  const leadingBlanks = firstWeekdayMondayZero(year, month)
  const cells = []

  for (let i = 0; i < leadingBlanks; i++) {
    cells.push({ dim: true, key: `blank-pre-${i}` })
  }
  for (let day = 1; day <= totalDays; day++) {
    const iso = formatIsoDate(year, month, day)
    cells.push({ dim: false, day, iso, key: iso })
  }
  const remainder = cells.length % 7
  if (remainder !== 0) {
    const trailing = 7 - remainder
    for (let i = 0; i < trailing; i++) {
      cells.push({ dim: true, key: `blank-post-${i}` })
    }
  }
  return cells
}

export const DAY_STATUS_OPTIONS = [
  'Not specified',
  'Open',
  'Tour open',
  'Festival target',
  'Hold',
  'Check',
  'Fixed',
  'Blocked'
]

export function effectiveDayStatus(day) {
  const status = day.status?.trim() || 'Not specified'
  if (day.fixed || status.toLowerCase() === 'fixed') return 'Fixed'
  if (day.available && status.toLowerCase() === 'not specified') return 'Open'
  return status
}

export function overlappingShows(concerts, form, editingId) {
  if (!form.date || form.needsReview || (form.endDate && form.endDate < form.date)) return []
  const original = concerts.find(c => c.id === editingId)
  if (original && !original.needsReview && original.date === form.date &&
      (original.endDate || '') === (form.endDate || '')) return []
  return concerts
    .filter(c => c.id !== editingId && !c.needsReview && c.date && c.date <= (form.endDate || form.date) &&
      (c.endDate || c.date) >= form.date)
    .sort((a, b) => a.id - b.id)
    .map(({ id, version, date, endDate, title, city }) => ({ id, version, date, endDate, title, city }))
}

export function statusPillClass(status) {
  switch (status) {
    case 'Open':
      return 'open'
    case 'Tour open':
      return 'tour-open'
    case 'Fixed':
      return 'fixed'
    case 'Blocked':
      return 'blocked'
    case 'Hold':
      return 'hold'
    case 'Check':
      return 'check'
    case 'Festival target':
      return 'festival-target'
    default:
      return ''
  }
}
