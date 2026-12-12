import { describe, it, expect } from 'vitest'
import { isLeapYear, daysInMonth, firstWeekdayMondayZero, buildMonthGrid, effectiveDayStatus, overlappingShows } from '../../src/booking/calendarUtils'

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
