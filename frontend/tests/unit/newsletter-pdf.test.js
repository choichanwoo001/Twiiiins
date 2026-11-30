import { describe, expect, it } from 'vitest'
import { completeNewsLanguages, newsContentLanguage, newsPdfForLanguage } from '../../src/utils/newsLanguage'
import { renderPreview } from '../../src/dev/newsletterRenderer'

describe('PDF newsletter language and preview helpers', () => {
  it('treats title + PDF without body as a complete language', () => {
    const enOnly = { title: 'December Newsletter', bodyEn: '', pdfUrlEn: '/uploads/file/dec.pdf', pdfFilenameEn: 'dec.pdf' }
    expect(completeNewsLanguages(enOnly)).toEqual(['en'])
    expect(newsContentLanguage(enOnly, 'de')).toBe('en')
    expect(newsPdfForLanguage(enOnly, 'de')).toEqual({ url: '/uploads/file/dec.pdf', filename: 'dec.pdf' })

    const deOnly = { title: '', titleDe: 'Dezember Newsletter', bodyDe: '', pdfUrlDe: '/uploads/file/dez.pdf', pdfFilenameDe: 'dez.pdf' }
    expect(completeNewsLanguages(deOnly)).toEqual(['de'])
    expect(newsContentLanguage(deOnly, 'en')).toBe('de')
    expect(newsPdfForLanguage(deOnly, 'en')).toEqual({ url: '/uploads/file/dez.pdf', filename: 'dez.pdf' })

    const both = { ...enOnly, titleDe: 'Dezember Newsletter', pdfUrlDe: '/uploads/file/dez.pdf', pdfFilenameDe: 'dez.pdf' }
    expect(completeNewsLanguages(both)).toEqual(['en', 'de'])
    expect(newsPdfForLanguage(both, 'en')).toEqual({ url: '/uploads/file/dec.pdf', filename: 'dec.pdf' })
    expect(newsPdfForLanguage(both, 'de')).toEqual({ url: '/uploads/file/dez.pdf', filename: 'dez.pdf' })
  })

  it('renders default PDF intro text and Open / Download PDF button in local preview', () => {
    const rendered = renderPreview({
      title: 'December 2026',
      bodyEn: '',
      pdfUrlEn: '/uploads/file/dec.pdf',
      pdfFilenameEn: 'TWIIIINS-Dec-2026.pdf',
      imageUrls: [],
      videoUrls: []
    }, 'en')
    expect(rendered.title).toBe('December 2026')
    expect(rendered.pdfUrl).toBe('/uploads/file/dec.pdf')
    expect(rendered.pdfFilename).toBe('TWIIIINS-Dec-2026.pdf')
    expect(rendered.html).toContain('Open / Download PDF')
    expect(rendered.html).toContain('TWIIIINS-Dec-2026.pdf')
    expect(rendered.html).toContain('attached as a PDF')
  })
})
