import { describe, it, expect } from 'vitest'
import {
  inferCountry,
  inferCity,
  inferShowType,
  getPerformedArchive,
  groupShows,
  buildInsightBars,
  wishWindowLabel,
  safeUrl,
  mailLink,
  phoneLink
} from '../../src/booking/insightsUtils'

describe('Booking HQ insightsUtils', () => {
  it('uses the source sheet year only for yearless imported windows', () => {
    expect(wishWindowLabel({ externalId: 'w-1', windowLabel: '17–18 Jul' })).toBe('2027 · 17–18 Jul')
    expect(wishWindowLabel({ externalId: 'w-14', windowLabel: 'Summer' })).toBe('2027 · Summer')
    expect(wishWindowLabel({ externalId: 'w-2', windowLabel: '2028년 6월' })).toBe('2028년 6월')
    expect(wishWindowLabel({ externalId: 'w-17', windowLabel: '4–8 Aug 2027' })).toBe('4–8 Aug 2027')
    expect(wishWindowLabel({ id: 1, windowLabel: 'Summer' })).toBe('Summer')
    expect(wishWindowLabel({ externalId: 'w-101', windowLabel: '12 Jun' })).toBe('12 Jun')
    expect(wishWindowLabel({ externalId: 'w-1', windowLabel: null })).toBe('')
  })

  it('infers country from explicit field, bracket code, or city keywords', () => {
    expect(inferCountry({ country: 'Sweden', city: 'Berlin' })).toBe('Sweden')
    expect(inferCountry({ city: 'Salzburg [AT]' })).toBe('Austria')
    expect(inferCountry({ city: '성수아트홀 [ROK]' })).toBe('South Korea')
    expect(inferCountry({ city: 'Göttingen [DE]' })).toBe('Germany')
    expect(inferCountry({ city: 'Unknown Venue' })).toBe('Unspecified')
  })

  it('infers city from locationCity or known city tokens without substring false positives', () => {
    expect(inferCity({ locationCity: 'Hamburg', city: 'Berlin' })).toBe('Hamburg')
    expect(inferCity({ city: 'Ytterjärna [SE]', title: 'YIP' })).toBe('Järna')
    expect(inferCity({ city: 'Kopfbau', title: 'Concert' })).toBe('Munich')
    expect(inferCity({ city: 'Unknown' })).toBe('City not specified')
  })

  it('infers show type from explicit showType, kind, or title keywords', () => {
    expect(inferShowType({ showType: 'Competition', title: 'Show' })).toBe('Competition')
    expect(inferShowType({ kind: 'Theatre', title: 'Stage' })).toBe('Theatre')
    expect(inferShowType({ title: 'Hauskonzert bei Freunden' })).toBe('House concert')
    expect(inferShowType({ title: 'Sofar Sounds Munich' })).toBe('Sofar session')
    expect(inferShowType({ title: 'Flensburger Hofkultur' })).toBe('Festival / event')
    expect(inferShowType({ title: 'TWIIIINS Live' })).toBe('Concert')
  })

  it('excludes future shows, theatre appearances, and needsReview from performedArchive', () => {
    const rows = [
      { date: '2025-05-01', title: 'Past Show', kind: 'TWIIIINS', needsReview: false },
      { date: '2025-06-01', title: 'Theatre Gig', kind: 'Theatre', needsReview: false },
      { date: '2025-07-01', title: 'Ambiguous Date', kind: 'TWIIIINS', needsReview: true },
      { date: '2027-08-01', title: 'Future Show', kind: 'TWIIIINS', needsReview: false }
    ]
    const archive = getPerformedArchive(rows, '2026-12-06')
    expect(archive).toHaveLength(1)
    expect(archive[0].title).toBe('Past Show')

    const bars = buildInsightBars(groupShows(archive, inferShowType), archive.length, 6)
    expect(bars[0]).toEqual({ label: 'Concert', count: 1, pct: 100 })
  })

  it('blocks unsafe URL schemes and sanitizes mailto/tel links', () => {
    expect(safeUrl('https://twiiiins.com/events')).toBe('https://twiiiins.com/events')
    expect(safeUrl('javascript:alert(1)')).toBe('')
    expect(safeUrl('data:text/html,xss')).toBe('')
    expect(mailLink('test@example.com')).toBe('mailto:test@example.com')
    expect(mailLink('not-an-email')).toBe('')
    expect(phoneLink('+49 1590 4839384')).toBe('tel:+4915904839384')
  })
})
