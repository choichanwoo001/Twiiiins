package com.twiiiins.service;

import com.twiiiins.dto.ProjectDto;
import com.twiiiins.dto.request.ProjectCreateRequest;
import com.twiiiins.dto.request.ProjectImagesUpdateRequest;
import com.twiiiins.dto.request.ProjectUpdateRequest;
import com.twiiiins.entity.Project;
import com.twiiiins.exception.ResourceNotFoundException;
import com.twiiiins.mapper.ProjectMapper;
import com.twiiiins.repository.ProjectRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.lang.NonNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;
import java.util.Objects;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ProjectService {
    private final com.twiiiins.translation.TranslationService translations;
    
    private final ProjectRepository projectRepository;
    private final ProjectMapper projectMapper;
    
    public List<ProjectDto> getAllProjects() {
        return projectRepository.findAllByOrderByDisplayOrderAsc()
                .stream()
                .map(projectMapper::toDto)
                .toList();
    }
    
    public List<ProjectDto> getProjectsWithFilters(String title, String location, LocalDate startDate, LocalDate endDate) {
        return projectRepository.findProjectsWithFilters(title, location, startDate, endDate)
                .stream()
                .map(projectMapper::toDto)
                .toList();
    }
    
    public ProjectDto getProjectById(@NonNull Long id) {
        final Project project = projectRepository.findWithDetailsById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Project not found with id: " + id));
        return projectMapper.toDto(project);
    }
    
    public ProjectDto getProjectBySlug(@NonNull String slug) {
        final Project project = projectRepository.findByUrlSlug(slug)
                .orElseThrow(() -> new ResourceNotFoundException("Project not found with slug: " + slug));
        return projectMapper.toDto(project);
    }
    
    @Transactional
    public ProjectDto createProject(@NonNull ProjectCreateRequest request) {
        final Project project = Objects.requireNonNull(
                projectMapper.toEntity(request),
                "ProjectMapper.toEntity returned null"
        );
        final Project savedProject = translations.capture(projectRepository.save(project));
        return projectMapper.toDto(savedProject);
    }
    
    @Transactional
    public ProjectDto updateProject(@NonNull Long id, @NonNull ProjectUpdateRequest request) {
        final Project project = projectRepository.findWithDetailsById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Project not found with id: " + id));
        if (request.getVersion() != null && !Objects.equals(request.getVersion(), project.getVersion())) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.CONFLICT, "Project changed. Reload before saving.");
        }
        
        projectMapper.updateEntityFromUpdateRequest(request, project);

        final Project savedProject = translations.capture(projectRepository.saveAndFlush(project));
        return projectMapper.toDto(savedProject);
    }

    @Transactional
    public ProjectDto updateProjectImages(@NonNull Long id, @NonNull ProjectImagesUpdateRequest request) {
        final Project project = projectRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Project not found with id: " + id));

        project.getImageUrls().clear();
        if (request.getImageUrls() != null) {
            project.getImageUrls().addAll(request.getImageUrls());
        }

        final Project savedProject = translations.capture(projectRepository.save(project));
        return projectMapper.toDto(savedProject);
    }
    
    @Transactional
    public void deleteProject(@NonNull Long id) {
        final Project project = projectRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Project not found with id: " + id));
        translations.remove("projects", id);
        projectRepository.delete(project);
    }
    
}

