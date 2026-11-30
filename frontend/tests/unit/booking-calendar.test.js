import { describe, it, expect } from 'vitest'
import { isLeapYear, daysInMonth, firstWeekdayMondayZero, buildMonthGrid } from '../../src/booking/calendarUtils'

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
