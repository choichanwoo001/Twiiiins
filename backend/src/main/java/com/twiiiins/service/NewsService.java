package com.twiiiins.service;

import com.twiiiins.dto.NewsDto;
import com.twiiiins.dto.request.*;
import com.twiiiins.entity.News;
import com.twiiiins.mapper.NewsMapper;
import com.twiiiins.repository.NewsRepository;
import com.twiiiins.newsletter.*;
import com.twiiiins.exception.ResourceNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.LocalDate;
import java.util.*;

@Service @RequiredArgsConstructor @Transactional(readOnly = true)
public class NewsService {
    private final com.twiiiins.translation.TranslationService translations;
    private final NewsRepository newsRepository;
    private final NewsMapper newsMapper;
    private final NewsletterContent content;
    private final NewsletterSettings settings;
    private final NewsPublication publication;
    public NewsDto localize(NewsDto dto, String language) {
        SubscriptionService.language(language);
        String selected = content.languageFor(dto.getTitle(), dto.getBodyEn(), dto.getPdfUrlEn(), dto.getTitleDe(), dto.getBodyDe(), dto.getPdfUrlDe(), language);
        if ("de".equals(selected) && present(dto.getTitleDe())) dto.useLocalizedTitle(dto.getTitleDe());
        String body = "de".equals(selected) ? dto.getBodyDe() : dto.getBodyEn();
        dto.setBody(body == null || body.isBlank() ? "<p>" + content.escape(dto.getDescription()) + "</p>" : body);
        return dto;
    }
    public List<NewsDto> getAllNews() {
        return newsRepository.findAllByOrderByDisplayOrderAsc().stream().filter(publication::listed).map(newsMapper::toDto).toList();
    }
    public List<NewsDto> getNewsWithFilters(String title, LocalDate startDate, LocalDate endDate) {
        return newsRepository.findNewsWithFilters(title, startDate, endDate).stream().filter(publication::listed).map(newsMapper::toDto).toList();
    }
    public List<NewsDto> adminList() {
        return newsRepository.findAllByOrderByDisplayOrderAsc().stream().map(newsMapper::toDto).toList();
    }
    public List<NewsDto> adminList(String source) {
        return adminList().stream().filter(n -> source == null || source.equals(n.getSource())).toList();
    }
    public News getEntity(Long id) {
        return newsRepository.findById(id).orElseThrow(() -> new ResourceNotFoundException("News not found"));
    }
    public NewsDto getNewsById(Long id) {
        News news = getEntity(id);
        if (!publication.reachableByLink(news)) throw new ResourceNotFoundException("News not found");
        return newsMapper.toDto(news);
    }
    public NewsDto adminGet(Long id) { return newsMapper.toDto(getEntity(id)); }
    public NewsDto manualGet(Long id) {
        News item = getEntity(id); publication.requireSource(item, News.NEWS); return newsMapper.toDto(item);
    }
    public NewsDto newsletterGet(Long id) {
        News item = getEntity(id); publication.requireSource(item, News.NEWSLETTER); return newsMapper.toDto(item);
    }
    private String plainBody(String description) {
        return "<p>" + content.escape(description).replace("\n", "<br>") + "</p>";
    }
    private void validateImage(String url, boolean newsletter) {
        java.net.URI uri = java.net.URI.create(url);
        if (url.startsWith("/uploads/") && uri.normalize().equals(uri) && uri.getHost() == null) return;
        if (!newsletter && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))
            && uri.getHost() != null && uri.getUserInfo() == null) return;
        content.url(url, settings.getPublicUrl());
    }
    private void sanitize(News news) {
        if (!present(news.getTitle()) && present(news.getTitleDe())) {
            news.setTitle(news.getTitleDe()); news.setTranslationTitleFallback(true);
        }
        if (news.getTitle() == null) throw new IllegalArgumentException("Enter an English or German title.");
        news.setTitle(news.getTitle().replaceAll("[\\p{Cntrl}]", "").strip());
        if (news.getTitle().isBlank()) throw new IllegalArgumentException("Title is required.");
        if (news.getTitleDe() != null) news.setTitleDe(news.getTitleDe().replaceAll("[\\p{Cntrl}]", "").strip());
        news.setBodyEn(content.clean(news.getBodyEn()));
        news.setBodyDe(content.clean(news.getBodyDe()));
        if (present(news.getPdfUrlEn())) {
            news.setPdfUrlEn(news.getPdfUrlEn().strip());
            validateImage(news.getPdfUrlEn(), true);
        } else {
            news.setPdfUrlEn(null);
            news.setPdfFilenameEn(null);
        }
        if (present(news.getPdfUrlDe())) {
            news.setPdfUrlDe(news.getPdfUrlDe().strip());
            validateImage(news.getPdfUrlDe(), true);
        } else {
            news.setPdfUrlDe(null);
            news.setPdfFilenameDe(null);
        }
        if (news.getPdfFilenameEn() != null) news.setPdfFilenameEn(news.getPdfFilenameEn().replaceAll("[\\p{Cntrl}\"]", "").strip());
        if (news.getPdfFilenameDe() != null) news.setPdfFilenameDe(news.getPdfFilenameDe().replaceAll("[\\p{Cntrl}\"]", "").strip());
        if (news.getImageUrls().size() > 50 || news.getVideoUrls().size() > 20) throw new IllegalArgumentException("Too many images or video links.");
        if (news.getCtaUrl() != null && !news.getCtaUrl().isBlank()) content.buttonUrl(news.getCtaUrl());
        for (String url : news.getVideoUrls()) content.url(url, settings.getPublicUrl());
        for (String url : news.getImageUrls()) validateImage(url, News.NEWSLETTER.equals(news.getSource()));
    }
    private boolean present(String value) { return value != null && !value.isBlank(); }
    private NewsDto saveTranslated(News item) {
        translations.capture(newsRepository.save(item));
        newsRepository.flush();
        return newsMapper.toDto(item);
    }
    @Transactional public NewsDto createNews(NewsCreateRequest request) {
        News news = newsMapper.toEntity(request);
        publication.initialize(news, News.NEWSLETTER);
        sanitize(news);
        return saveTranslated(news);
    }
    @Transactional public NewsDto createManualNews(NewsCreateRequest request) {
        News item = newsMapper.toEntity(request);
        publication.initialize(item, News.NEWS);
        item.setVideoUrls(new ArrayList<>());
        item.setBodyEn(plainBody(item.getDescription()));
        sanitize(item);
        return saveTranslated(item);
    }
    @Transactional public NewsDto updateNews(Long id, NewsUpdateRequest request) {
        return update(id, request, News.NEWSLETTER);
    }
    @Transactional public NewsDto updateManualNews(Long id, NewsUpdateRequest request) {
        return update(id, request, News.NEWS);
    }
    private NewsDto update(Long id, NewsUpdateRequest request, String source) {
        News news = newsRepository.lockById(id).orElseThrow(() -> new ResourceNotFoundException("News not found"));
        publication.requireSource(news, source);
        if (request.getVersion() != null && !Objects.equals(request.getVersion(), news.getVersion()))
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT, "News changed. Reload before saving.");
        if (News.NEWS.equals(source)) {
            if (request.getDate() != null) news.setDate(request.getDate());
            if (request.getTitle() != null) news.setTitle(request.getTitle());
            if (request.getDescription() != null) news.setDescription(request.getDescription());
            if (request.getTitleDe() != null) news.setTitleDe(request.getTitleDe());
            if (request.getBodyDe() != null) news.setBodyDe(request.getBodyDe());
            if (request.getDisplayOrder() != null) news.setDisplayOrder(request.getDisplayOrder());
            if (request.getImageUrls() != null) news.setImageUrls(new ArrayList<>(request.getImageUrls()));
            translations.manualNewsBody(news, plainBody(news.getDescription()));
        } else newsMapper.updateEntityFromUpdateRequest(request, news);
        sanitize(news);
        return saveTranslated(news);
    }
    @Transactional public NewsDto publish(Long id) {
        News news = newsRepository.lockById(id).orElseThrow(() -> new ResourceNotFoundException("News not found"));
        publication.publish(news);
        return saveTranslated(news);
    }
    @Transactional public void deleteNews(Long id) {
        delete(id, News.NEWSLETTER);
    }
    @Transactional public void deleteManualNews(Long id) {
        delete(id, News.NEWS);
    }
    private void delete(Long id, String source) {
        News news = newsRepository.lockById(id).orElseThrow(() -> new ResourceNotFoundException("News not found"));
        if (publication.archiveForRemoval(news, source)) return;
        translations.remove("news", id);
        newsRepository.delete(news);
    }
}
