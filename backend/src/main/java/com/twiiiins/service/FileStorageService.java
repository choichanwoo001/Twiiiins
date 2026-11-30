package com.twiiiins.service;

import org.springframework.web.multipart.MultipartFile;

import java.nio.file.Path;
import java.util.List;
import java.util.Optional;

/**
 * 파일 저장소 인터페이스
 * 파일 저장소 구현체를 위한 공통 계약
 */
public interface FileStorageService {

    /**
     * 파일을 저장하고 접근 가능한 URL을 반환합니다.
     *
     * @param file   저장할 파일
     * @param folder 저장할 폴더 경로 (예: image, file/thumbnails)
     * @return 저장된 파일의 접근 URL
     */
    String uploadFile(MultipartFile file, String folder);

    String uploadFileAs(MultipartFile file, String folder, String fileName);

    String uploadBytes(byte[] bytes, String folder, String filename);

    default Optional<Path> resolveStoredPath(String url) {
        return Optional.empty();
    }

    default List<String> listStoredUrls(String folder) {
        return List.of();
    }
}
