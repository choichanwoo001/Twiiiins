package com.twiiiins.newsletter;

import java.util.Map;

/** Content fixed at enqueue time. Personalized links are added at delivery. */
record NewsletterEdition(String title, String html, String pdfUrl, String pdfFilename) {
    NewsletterEdition {
        if (pdfUrl != null && pdfUrl.isBlank()) pdfUrl = null;
        if (pdfUrl == null || (pdfFilename != null && pdfFilename.isBlank())) pdfFilename = null;
    }

    Map<String, Object> asPreview() {
        return Map.of("title", title, "html", html,
            "pdfUrl", pdfUrl == null ? "" : pdfUrl,
            "pdfFilename", pdfFilename == null ? "" : pdfFilename);
    }
}
