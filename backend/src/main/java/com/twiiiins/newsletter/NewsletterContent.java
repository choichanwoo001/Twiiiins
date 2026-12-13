package com.twiiiins.newsletter;

import org.jsoup.Jsoup;
import org.jsoup.safety.Safelist;
import org.springframework.stereotype.Component;
import java.net.URI;
import com.twiiiins.entity.News;
import com.twiiiins.newsletter.Mailing.EditionMode;

@Component
public class NewsletterContent {
    private final NewsletterPdfPreviewService pdfPreviews;

    @org.springframework.beans.factory.annotation.Autowired
    public NewsletterContent(NewsletterPdfPreviewService pdfPreviews) {
        this.pdfPreviews = pdfPreviews;
    }

    public NewsletterContent() {
        this.pdfPreviews = null;
    }
    private static final Safelist ALLOWED = new Safelist().addTags("p", "br", "strong", "em", "h2", "h3", "ul", "ol", "li", "a")
        .addAttributes("a", "href").addProtocols("a", "href", "https").addEnforcedAttribute("a", "rel", "noopener noreferrer");
    public String clean(String html) { return Jsoup.clean(html == null ? "" : html, ALLOWED); }
    public String escape(String text) { return org.jsoup.nodes.Entities.escape(text == null ? "" : text); }
    public String text(String html) {
        var document = Jsoup.parse(html == null ? "" : html);
        for (var link : document.select("a[href]")) link.appendText(" (" + link.attr("href") + ")");
        for (var block : document.select("p,h1,h2,h3,li,br,hr")) block.appendText("\n");
        return document.body().wholeText();
    }
    public String url(String url, String base) {
        URI uri;
        try { uri = URI.create(url.startsWith("/") && !url.startsWith("//") ? base + url : url); }
        catch (Exception e) { throw new IllegalArgumentException("Invalid URL"); }
        URI origin = URI.create(base);
        boolean localPreview = "http".equals(origin.getScheme()) && "localhost".equals(origin.getHost())
            && "http".equals(uri.getScheme()) && java.util.Objects.equals(origin.getAuthority(), uri.getAuthority());
        if ((!"https".equals(uri.getScheme()) && !localPreview) || uri.getHost() == null || uri.getUserInfo() != null) throw new IllegalArgumentException("Use an HTTPS URL");
        return uri.toASCIIString();
    }
    public String buttonUrl(String value) {
        URI uri;
        try { uri = URI.create(value); } catch (Exception e) { throw new IllegalArgumentException("Use an HTTPS button URL"); }
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null) throw new IllegalArgumentException("Use an HTTPS button URL");
        return uri.toASCIIString();
    }
    private static final String LIGHT_FOOTER = "<!--NEWSLETTER_LIGHT_FOOTER-->";
    private static final String LEGACY_FOOTER = "<!--NEWSLETTER_FOOTER-->";
    private static final String INK = "#1E1D1D";
    private static final String TEMPLATE = resource("email.html");
    private static final String FOOTER_TEMPLATE = resource("footer.html");
    private static final String LEGACY_FOOTER_TEMPLATE = resource("footer-legacy.html");
    private static String resource(String name) {
        try (var input = new org.springframework.core.io.ClassPathResource("newsletter/" + name).getInputStream()) {
            return new String(input.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
        } catch (java.io.IOException e) { throw new IllegalStateException("Missing newsletter template", e); }
    }
    private String expand(String template, java.util.Map<String, String> values) {
        var matcher = java.util.regex.Pattern.compile("\\{\\{(\\w+)\\}\\}").matcher(template);
        return matcher.replaceAll(match -> java.util.regex.Matcher.quoteReplacement(values.getOrDefault(match.group(1), "")));
    }
    private String safe(String value) { return value == null ? "" : value; }
    private String first(String preferred, String fallback) { return preferred == null || preferred.isBlank() ? safe(fallback) : preferred; }
    public boolean completeLanguage(String title, String body) {
        return completeLanguage(title, body, null);
    }
    public boolean completeLanguage(String title, String body, String pdfUrl) {
        boolean hasBody = !text(clean(body)).replace('\u00a0', ' ').isBlank();
        boolean hasPdf = pdfUrl != null && !pdfUrl.isBlank();
        return title != null && !title.isBlank() && (hasBody || hasPdf);
    }
    boolean completeLanguage(News news, String language) {
        return "de".equals(language) ? completeLanguage(news.getTitleDe(), news.getBodyDe(), news.getPdfUrlDe())
            : completeLanguage(news.getTitle(), news.getBodyEn(), news.getPdfUrlEn());
    }
    public String languageFor(String title, String body, String titleDe, String bodyDe, String requested) {
        return languageFor(title, body, null, titleDe, bodyDe, null, requested);
    }
    public String languageFor(String title, String body, String pdfUrlEn, String titleDe, String bodyDe, String pdfUrlDe, String requested) {
        SubscriptionService.language(requested);
        boolean en = completeLanguage(title, body, pdfUrlEn), de = completeLanguage(titleDe, bodyDe, pdfUrlDe);
        if ("de".equals(requested)) return de || !en ? "de" : "en";
        return en || !de ? "en" : "de";
    }
    public String languageFor(News news, String requested) {
        return languageFor(news.getTitle(), news.getBodyEn(), news.getPdfUrlEn(), news.getTitleDe(), news.getBodyDe(), news.getPdfUrlDe(), requested);
    }
    private String image(String value, String base, String alt) {
        return "<p style=\"margin:24px 0;\"><img width=\"640\" style=\"display:block;width:100%;max-width:640px;height:auto;border-radius:16px;\" alt=\"" + escape(alt) + "\" src=\"" + escape(url(value, base)) + "\"></p>";
    }
    private String link(String href, String label, String color) {
        return "<a style=\"color:" + color + ";text-decoration:underline;\" href=\"" + escape(href) + "\">" + escape(label) + "</a>";
    }
    private String fontBase(String base) {
        String path = "/newsletter-fonts/";
        try { return url(URI.create(safe(base)).resolve(path).toASCIIString(), safe(base)); }
        catch (IllegalArgumentException e) { return path; }
    }
    public String render(News news, String language, String base) {
        return edition(news, language, base, EditionMode.WITH_FALLBACK).html();
    }

    NewsletterEdition preview(News news, String language, NewsletterSettings settings) {
        NewsletterEdition edition = edition(news, language, settings.getPublicUrl(), EditionMode.WITH_FALLBACK);
        String html = complete(edition.html(), language, settings, null, null, true);
        return new NewsletterEdition(edition.title(), html, edition.pdfUrl(), edition.pdfFilename());
    }

    NewsletterEdition edition(News news, String language, String base, EditionMode mode) {
        boolean useFallback = mode != EditionMode.REQUESTED_ONLY;
        String selected = useFallback ? languageFor(news, language) : language;
        boolean de = "de".equals(selected);
        String title = safe(de ? news.getTitleDe() : news.getTitle());
        if (useFallback && title.isBlank()) title = safe(de ? news.getTitle() : news.getTitleDe());
        // Both titles are required by the mailing table, even for a single-language round.
        if (mode == EditionMode.TITLE_ONLY) return new NewsletterEdition(title, null, null, null);

        String preferredPdf = de ? news.getPdfUrlDe() : news.getPdfUrlEn();
        boolean pdfDe = useFallback && safe(preferredPdf).isBlank() ? !de : de;
        String pdf = safe(pdfDe ? news.getPdfUrlDe() : news.getPdfUrlEn());
        String pdfName = safe(pdfDe ? news.getPdfFilenameDe() : news.getPdfFilenameEn());
        String when = first(de ? news.getEventWhenDe() : news.getEventWhenEn(), useFallback ? (de ? news.getEventWhenEn() : news.getEventWhenDe()) : null);
        String location = first(de ? news.getEventLocationDe() : news.getEventLocationEn(), useFallback ? (de ? news.getEventLocationEn() : news.getEventLocationDe()) : null);
        String label = first(de ? news.getCtaLabelDe() : news.getCtaLabelEn(), useFallback ? (de ? news.getCtaLabelEn() : news.getCtaLabelDe()) : null);
        var body = Jsoup.parseBodyFragment(clean(de ? news.getBodyDe() : news.getBodyEn()));
        body.select("a").attr("style", "color:" + INK + ";text-decoration:underline;");
        String renderedBody = body.body().html();
        if (!pdf.isBlank() && text(renderedBody).replace('\u00a0', ' ').isBlank()) {
            renderedBody = "<p>" + (de
                ? "Unseren aktuellen Newsletter finden Sie als PDF im Anhang. Sie k&ouml;nnen ihn direkt in Ihrer E-Mail-App ansehen oder unten &ouml;ffnen."
                : "Please find our latest newsletter attached as a PDF. You can preview it directly in your email app or open it below.") + "</p>";
        }
        String details = "";
        if (!when.isBlank() || !location.isBlank()) details = "<p style=\"margin:20px 0 28px;text-align:center;font-size:18px;line-height:1.5;color:#1E1D1D;\">"
            + escape(when) + (!when.isBlank() && !location.isBlank() ? "<br>" : "") + escape(location) + "</p>";
        var images = news.getImageUrls() == null ? java.util.List.<String>of() : news.getImageUrls();
        var gallery = new StringBuilder();
        for (int i = 1; i < images.size(); i++) gallery.append(image(images.get(i), base, ""));
        var actions = new StringBuilder();
        if (!pdf.isBlank()) {
            String pdfHref = url(pdf, base);
            java.util.List<String> pdfSlices = pdfPreviews == null ? java.util.List.of() : pdfPreviews.previewUrlsFor(pdf);
            if (!pdfSlices.isEmpty()) {
                actions.append("<div style=\"margin:24px 0;border:1px solid #E5E5E5;border-radius:12px;overflow:hidden;background:#FFFFFF;font-size:0;line-height:0;\"><a href=\"")
                    .append(escape(pdfHref)).append("\" style=\"display:block;text-decoration:none;\">");
                for (int i = 0; i < pdfSlices.size(); i++) {
                    actions.append("<img width=\"640\" style=\"display:block;width:100%;max-width:640px;height:auto;border:0;margin:0;\" alt=\"")
                        .append(i == 0 ? escape(title) : "").append("\" src=\"").append(escape(url(pdfSlices.get(i), base))).append("\">");
                }
                actions.append("</a></div>");
            }
            String pdfButtonLabel = de ? "PDF \u00f6ffnen / herunterladen" : "Open / Download PDF";
            actions.append("<p style=\"margin:24px 0 8px;\"><a style=\"display:inline-block;background:#943C31;color:#FFFFFF;padding:14px 24px;font-size:16px;font-weight:bold;text-decoration:none;\" href=\"")
                .append(escape(pdfHref)).append("\">").append(escape(pdfButtonLabel)).append("</a></p>");
            if (!pdfName.isBlank()) {
                actions.append("<p style=\"margin:0 0 24px;font-size:13px;color:#555555;\">")
                    .append(escape(pdfName)).append("</p>");
            }
        }
        if (news.getCtaUrl() != null && !news.getCtaUrl().isBlank()) {
            String href = buttonUrl(news.getCtaUrl());
            if (!label.isBlank()) actions.append("<p style=\"margin:28px 0;\"><a style=\"display:inline-block;background:#943C31;color:#FFFFFF;padding:14px 24px;font-size:16px;font-weight:bold;text-decoration:none;\" href=\"")
                .append(escape(href)).append("\">").append(escape(label)).append("</a></p>");
        }
        if (news.getVideoUrls() != null) for (String video : news.getVideoUrls()) {
            if (!video.isBlank()) actions.append("<p>").append(link(url(video, base), de ? "Video ansehen" : "Watch video", INK)).append("</p>");
        }
        String html = expand(TEMPLATE, java.util.Map.of("language", selected, "title", escape(title), "hero", images.isEmpty() ? "" : image(images.get(0), base, title),
            "details", details, "body", renderedBody, "gallery", gallery.toString(), "actions", actions.toString(),
            "fontBase", fontBase(base)));
        return new NewsletterEdition(title, html, pdf, pdfName);
    }
    public String complete(String html, String language, NewsletterSettings settings, String view, String unsubscribe, boolean preview) {
        boolean de = "de".equals(language);
        String operator = safe(settings.getOperator());
        String reply = safe(settings.getReplyTo());
        boolean light = html.contains(LIGHT_FOOTER);
        String linkColor = light ? INK : "#80ffcf";
        String footer = expand(light ? FOOTER_TEMPLATE : LEGACY_FOOTER_TEMPLATE, java.util.Map.of(
            "operator", escape(operator.isBlank() && preview ? (de ? "Beispiel: Veranstalter" : "Example: sender information") : operator),
            "replyTo", escape(reply.isBlank() && preview ? "Example: contact@example.com" : reply),
            "view", view == null ? (preview ? "<span>" + (de ? "Im Browser ansehen (Vorschau)" : "View in browser (preview)") + "</span>" : "") : link(view, de ? "Im Browser ansehen" : "View in browser", linkColor),
            "unsubscribe", unsubscribe == null ? (preview ? "<span>" + (de ? "Abmelden (Vorschau)" : "Unsubscribe (preview)") + "</span>" : "") : link(unsubscribe, de ? "Abmelden" : "Unsubscribe", linkColor)));
        String marker = light ? LIGHT_FOOTER : LEGACY_FOOTER;
        if (html.contains(marker)) return html.replace(marker, footer);
        // Already rendered test emails and legacy queued fragments keep their original body.
        if (html.stripLeading().toLowerCase(java.util.Locale.ROOT).startsWith("<!doctype html>")) return html;
        return "<!doctype html><html><body><div style=\"max-width:640px;margin:auto;font-family:Arial,sans-serif;line-height:1.6\">" + html + footer + "</div></body></html>";
    }
}
