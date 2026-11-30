export function hasNewsText(html) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html')
  doc.querySelectorAll('script, style').forEach(node => node.remove())
  return !!doc.body.textContent.trim()
}

export function completeNewsLanguages(news) {
  return [
    news.title?.trim() && (hasNewsText(news.bodyEn) || news.pdfUrlEn?.trim()) ? 'en' : null,
    news.titleDe?.trim() && (hasNewsText(news.bodyDe) || news.pdfUrlDe?.trim()) ? 'de' : null
  ].filter(Boolean)
}

export function newsContentLanguage(news, requested) {
  const complete = completeNewsLanguages(news)
  return complete.includes(requested) ? requested : complete[0] || requested
}

export function newsPdfForLanguage(news, requested) {
  if (!news) return null
  const selected = newsContentLanguage(news, requested)
  if (selected === 'de' && news.pdfUrlDe?.trim()) {
    return { url: news.pdfUrlDe.trim(), filename: news.pdfFilenameDe?.trim() || '' }
  }
  if (news.pdfUrlEn?.trim()) {
    return { url: news.pdfUrlEn.trim(), filename: news.pdfFilenameEn?.trim() || '' }
  }
  if (news.pdfUrlDe?.trim()) {
    return { url: news.pdfUrlDe.trim(), filename: news.pdfFilenameDe?.trim() || '' }
  }
  return null
}
