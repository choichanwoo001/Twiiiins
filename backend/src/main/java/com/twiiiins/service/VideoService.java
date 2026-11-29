package com.twiiiins.service;

import com.twiiiins.dto.VideoDto;
import com.twiiiins.dto.request.VideoCreateRequest;
import com.twiiiins.dto.request.VideoUpdateRequest;
import com.twiiiins.entity.Video;
import com.twiiiins.exception.ResourceNotFoundException;
import com.twiiiins.mapper.VideoMapper;
import com.twiiiins.repository.VideoRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.lang.NonNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Objects;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class VideoService {
    private final com.twiiiins.translation.TranslationService translations;
    
    private final VideoRepository videoRepository;
    private final VideoMapper videoMapper;
    
    public List<VideoDto> getAllVideos() {
        return videoRepository.findAllByOrderByDisplayOrderAsc()
                .stream()
                .map(videoMapper::toDto)
                .toList();
    }
    
    public List<VideoDto> getVideosWithFilters(String title) {
        return videoRepository.findVideosWithFilters(title)
                .stream()
                .map(videoMapper::toDto)
                .toList();
    }
    
    public VideoDto getVideoById(@NonNull Long id) {
        final Video video = videoRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Video not found with id: " + id));
        return videoMapper.toDto(video);
    }
    
    @Transactional
    public VideoDto createVideo(@NonNull VideoCreateRequest request) {
        final Video video = Objects.requireNonNull(
                videoMapper.toEntity(request),
                "VideoMapper.toEntity returned null"
        );
        final Video savedVideo = translations.capture(videoRepository.save(video));
        return videoMapper.toDto(savedVideo);
    }
    
    @Transactional
    public VideoDto updateVideo(@NonNull Long id, @NonNull VideoUpdateRequest request) {
        final Video video = videoRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Video not found with id: " + id));
        if (request.getVersion() != null && !Objects.equals(request.getVersion(), video.getVersion())) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.CONFLICT, "Video changed. Reload before saving.");
        }
        
        videoMapper.updateEntityFromUpdateRequest(request, video);
        
        final Video savedVideo = translations.capture(videoRepository.saveAndFlush(video));
        return videoMapper.toDto(savedVideo);
    }
    
    @Transactional
    public void deleteVideo(@NonNull Long id) {
        if (!videoRepository.existsById(id)) {
            throw new ResourceNotFoundException("Video not found with id: " + id);
        }
        translations.remove("videos", id);
        videoRepository.deleteById(id);
    }
}
