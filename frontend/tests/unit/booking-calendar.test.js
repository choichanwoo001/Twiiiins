import { describe, it, expect } from 'vitest'
import {
  isLeapYear, daysInMonth, firstWeekdayMondayZero, buildMonthGrid, buildCalendarMonth,
  effectiveDayStatus, overlappingShows
} from '../../src/booking/calendarUtils'

describe('Booking calendar month', () => {
  it('lists each show once and includes all its dates across month boundaries', () => {
    const encore = { date: '2028-02-29', endDate: '2028-03-01', title: 'Encore' }
    const tour = { date: '2028-01-31', endDate: '2028-02-29', title: 'Tour' }
    const shows = [encore, tour, { date: '2028-01-31' }, { date: '2028-03-01' }, { date: null }]
    const { cells, concerts } = buildCalendarMonth(2028, 2, shows, {}, false)
    expect(concerts).toEqual([tour, encore])
    expect(cells.filter(cell => cell.hasHistory)).toHaveLength(29)
    expect(cells.find(cell => cell.day === 1).shows).toEqual([tour])
    expect(cells.find(cell => cell.day === 29).note).toBe('Encore · Tour')
    expect(shows[0]).toBe(encore)
  })

  it('only hides a matching day for confirmed shows and keeps the original day editable', () => {
    const fixed = { date: '2027-01-01', status: 'Fixed', title: 'Original' }
    const pending = { date: '2027-01-02', status: 'Fixed', title: 'Standalone' }
    const blocked = { date: '2027-01-03', status: 'Blocked', title: 'Unavailable' }
    const records = { [blocked.date]: blocked, [pending.date]: pending, [fixed.date]: fixed }
    const shows = [
      { date: fixed.date, title: 'Confirmed' },
      { date: pending.date, title: 'Review', needsReview: true }
    ]
    const hidden = buildCalendarMonth(2027, 1, shows, records, false)
    const visible = buildCalendarMonth(2027, 1, shows, records, true)
    expect(hidden.days).toEqual([pending])
    expect(visible.days).toEqual([pending, blocked])
    expect(visible.cells.find(cell => cell.day === 1)).toMatchObject({ visibleDay: null, note: 'Confirmed' })
    expect(visible.cells.find(cell => cell.day === 3).note).toBe('')
    expect(records[fixed.date].title).toBe('Original')
  })
})

describe('Booking day status and concert dates', () => {
  it('prefers confirmed bookings over stale availability and preserves other explicit states', () => {
    expect(effectiveDayStatus({ status: 'Fixed', available: true, fixed: true })).toBe('Fixed')
    expect(effectiveDayStatus({ status: 'Open', fixed: true })).toBe('Fixed')
    expect(effectiveDayStatus({ status: 'Blocked', available: true })).toBe('Blocked')
    expect(effectiveDayStatus({ available: true })).toBe('Open')
    expect(effectiveDayStatus({ status: 'Tour open' })).toBe('Tour open')
  })

  it('detects overlapping dates including endpoints but ignores the edited concert', () => {
    const shows = [{ id: 1, date: '2027-05-22', endDate: '2027-05-23' }]
    expect(overlappingShows(shows, { date: '2027-05-23' }, null)).toEqual([shows[0]])
    expect(overlappingShows(shows, { date: '2027-05-23' }, 1)).toEqual([])
    expect(overlappingShows(shows, { date: '2027-05-24' }, null)).toEqual([])
    expect(overlappingShows(shows, { date: '2027-05-21', endDate: '2027-05-22' }, null)).toEqual([shows[0]])
    expect(overlappingShows([{ ...shows[0], needsReview: true }], shows[0], null)).toEqual([])
    expect(overlappingShows(shows, { ...shows[0], needsReview: true }, null)).toEqual([])
    expect(overlappingShows([...shows, { ...shows[0], id: 2 }], shows[0], 1)).toEqual([])
  })
})

describe('Booking HQ Gregorian calendar utilities', () => {
  it('computes real leap years and days in month for 2027, 2028, and century boundaries', () => {
    expect(isLeapYear(2027)).toBe(false)
    expect(isLeapYear(2028)).toBe(true)
    expect(isLeapYear(2100)).toBe(false)
    expect(isLeapYear(2000)).toBe(true)

    expect(daysInMonth(2027, 2)).toBe(28)
    expect(daysInMonth(2028, 2)).toBe(29)
    expect(daysInMonth(2028, 4)).toBe(30)
    expect(daysInMonth(2028, 1)).toBe(31)
    expect(daysInMonth(2100, 2)).toBe(28)
  })

  it('builds 2028-02 grid with real weekday offset and 2028-02-29 cell', () => {
    // 2028-02-01 is a Tuesday -> Monday-zero index 1
    expect(firstWeekdayMondayZero(2028, 2)).toBe(1)
    const cells = buildMonthGrid(2028, 2)
    expect(cells.length % 7).toBe(0)
    const realDays = cells.filter((c) => !c.dim)
    expect(realDays).toHaveLength(29)
    expect(realDays[0].iso).toBe('2028-02-01')
    expect(realDays[28].iso).toBe('2028-02-29')
  })
})
