/**
 * Show history insights & utility helpers — matched to TWIIIINS Booking HQ prototype.
 */

// The 2027 Wish Concert List supplied the year in its sheet name for w-1 … w-14.
// Use the imported ID, never the database row number, and keep the editable value intact.
export function wishWindowLabel({ externalId, windowLabel }) {
  const label = windowLabel?.trim()
  if (!label) return ''
  if (!/^w-([1-9]|1[0-4])$/.test(externalId) || /(?:19|20|21)\d{2}/.test(label)) return label
  return `2027 · ${label}`
}

export const COUNTRY_OPTIONS = [
  '',
  'Germany',
  'Austria',
  'Sweden',
  'South Korea',
  'Switzerland',
  'France',
  'Italy',
  'Netherlands',
  'UK',
  'Other / unknown'
]

export const SHOW_TYPE_OPTIONS = [
  'Concert',
  'Festival / event',
  'House concert',
  'Cultural program',
  'Competition',
  'Sofar session',
  'Variety show',
  'Wedding',
  'Private show',
  'Theatre',
  'Other'
]

export const CONCERT_KIND_OPTIONS = [
  'TWIIIINS',
  'Theatre',
  'Collaboration',
  'Festival',
  'Wedding',
  'Private'
]

const COUNTRY_CODES = {
  DE: 'Germany',
  AT: 'Austria',
  SE: 'Sweden',
  ROK: 'South Korea',
  KR: 'South Korea',
  CH: 'Switzerland',
  FR: 'France',
  IT: 'Italy',
  NL: 'Netherlands',
  UK: 'UK'
}

const CITY_NAMES = [
  'Göttingen', 'Salzburg', 'Überlingen', 'Mainz', 'Gersfeld', 'Hamburg', 'Hürup',
  'Ytterjärna', 'Järna', 'Rosdorf', 'Kirchheim', 'Flensburg', 'Munich', 'Linz',
  'Vienna', 'Tübingen', 'Witten', 'Aichach', 'Fulda', 'Kirchdorf', 'Oberhofen',
  'Graz', 'Eschwege', 'Kassel', 'Ingolstadt', 'Seoul', 'Berlin'
]

export function todayIso() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function isPastConcert(concert, today = todayIso()) {
  if (!concert?.date) return false
  return String(concert.date) <= today
}

export function inferCountry(concert) {
  if (concert?.country && concert.country !== 'Other / unknown') {
    return concert.country
  }
  const source = `${concert?.city || ''} ${concert?.title || ''}`
  const code = (source.match(/\[(DE|AT|SE|ROK|KR|CH|FR|IT|NL|UK)\]/i) || [])[1]
  if (code) return COUNTRY_CODES[code.toUpperCase()] || 'Unspecified'
  if (/South Korea|Korea|서울|성수아트홀|의왕|홍동/i.test(source)) return 'South Korea'
  if (/Sweden|Järna|Ytterjärna/i.test(source)) return 'Sweden'
  if (/Germany|München|Munich|Hamburg|Frankfurt|Göttingen|Berlin/i.test(source)) return 'Germany'
  if (/Austria|Vienna|Wien|Linz|Salzburg|Graz/i.test(source)) return 'Austria'
  if (/Switzerland|Zürich|Zurich|Basel|Bern/i.test(source)) return 'Switzerland'
  return 'Unspecified'
}

export function inferCity(concert) {
  if (concert?.locationCity && String(concert.locationCity).trim()) {
    return String(concert.locationCity).trim()
  }
  const source = [concert?.city, concert?.title].filter(Boolean).join(' · ')
  for (const city of CITY_NAMES) {
    const escaped = city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`(^|[^\\p{L}])${escaped}(?=$|[^\\p{L}])`, 'iu').test(source)) {
      if (city === 'Ytterjärna') return 'Järna'
      return city
    }
  }
  if (/Kopfbau/i.test(source)) return 'Munich'
  return 'City not specified'
}

export function inferShowType(concert) {
  if (concert?.showType && String(concert.showType).trim()) {
    return String(concert.showType).trim()
  }
  if (concert?.kind === 'Theatre') return 'Theatre'
  if (concert?.kind === 'Wedding') return 'Wedding'
  if (concert?.kind === 'Private') return 'Private show'
  const src = `${concert?.title || ''} ${concert?.city || ''}`.toLowerCase()
  if (/house concert|hauskonzert/.test(src)) return 'House concert'
  if (/band battle|song slam|competition/.test(src)) return 'Competition'
  if (/sofar/.test(src)) return 'Sofar session'
  if (/variet[eé]/.test(src)) return 'Variety show'
  if (
    /festival|musiknacht|kneipenfestival|hofkultur|juggling convention|märchenbazar|fairytale bazaar/.test(src) ||
    concert?.kind === 'Festival'
  ) {
    return 'Festival / event'
  }
  if (/initiative forum|\byip\b|kulturzentrum|culture center/.test(src)) return 'Cultural program'
  return 'Concert'
}

export function getPerformedArchive(concerts, today = todayIso()) {
  return (concerts || []).filter(
    (r) => r && r.date && !r.needsReview && isPastConcert(r, today) && r.kind !== 'Theatre'
  )
}

export function groupShows(rows, mapper) {
  const groups = new Map()
  for (const r of rows || []) {
    const key = mapper(r) || 'Unspecified'
    groups.set(key, (groups.get(key) || 0) + 1)
  }
  return [...groups]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
}

export function buildInsightBars(groups, total, max = 6, otherLabel = 'Other') {
  if (!groups || groups.length === 0) return []
  const top = groups.slice(0, max).map((g) => ({
    ...g,
    pct: total > 0 ? Math.round((1000 * g.count) / total) / 10 : 0
  }))
  const remainder = groups.slice(max).reduce((sum, g) => sum + g.count, 0)
  if (remainder > 0) {
    top.push({
      label: otherLabel,
      count: remainder,
      pct: total > 0 ? Math.round((1000 * remainder) / total) / 10 : 0
    })
  }
  return top
}

/**
 * Security helper: allow only http:// or https:// URLs.
 */
export function safeUrl(raw) {
  if (!raw || typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href
    }
  } catch {
    return ''
  }
  return ''
}

export function mailLink(email) {
  if (!email || typeof email !== 'string') return ''
  const clean = email.trim().replace(/[\r\n]/g, '')
  if (!clean || !clean.includes('@')) return ''
  return `mailto:${clean}`
}

export function phoneLink(phone) {
  if (!phone || typeof phone !== 'string') return ''
  const clean = phone.trim().replace(/[^+\d]/g, '')
  if (!clean) return ''
  return `tel:${clean}`
}

export function formatDateTile(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return { day: '—', month: '', year: '' }
  const [y, m, d] = isoDate.split('-')
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
  const mIdx = Number(m) - 1
  return {
    day: d || '—',
    month: months[mIdx] || m || '',
    year: y || ''
  }
}

function escapeCsvCell(val) {
  if (val === null || val === undefined) return ''
  const str = String(val)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function downloadCsv(filename, columns, rows) {
  const header = columns.map((c) => escapeCsvCell(c.label)).join(',')
  const body = (rows || []).map((row) =>
    columns.map((c) => escapeCsvCell(typeof c.get === 'function' ? c.get(row) : row[c.key])).join(',')
  )
  const csv = '\uFEFF' + [header, ...body].join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
