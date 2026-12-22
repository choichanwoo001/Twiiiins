package com.twiiiins.newsletter;

import com.twiiiins.service.FileStorageService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.springframework.stereotype.Service;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Optional;

@Service
@RequiredArgsConstructor
@Slf4j
public class NewsletterPdfPreviewService {
    private static final float TARGET_WIDTH_PX = 1280f;
    private static final float MIN_SCALE = 1.0f;
    private static final float MAX_SCALE = 2.5f;
    private static final float MAX_RENDER_HEIGHT_PX = 24000f;
    private static final int SLICE_HEIGHT_PX = 1800;
    private static final int MAX_PAGES = 20;
    private static final int MAX_SLICES = 30;
    private static final float JPEG_QUALITY = 0.86f;

    private final FileStorageService storage;

    public List<String> generatePreviews(byte[] pdfBytes, String pdfUrl) {
        String folder = previewFolderFor(pdfUrl);
        if (folder == null || pdfBytes == null || pdfBytes.length == 0) {
            return List.of();
        }
        List<String> urls = new ArrayList<>();
        try (PDDocument document = Loader.loadPDF(pdfBytes)) {
            int pages = Math.min(document.getNumberOfPages(), MAX_PAGES);
            if (pages <= 0) {
                return List.of();
            }
            PDFRenderer renderer = new PDFRenderer(document);
            int sliceIndex = 0;
            for (int pageIndex = 0; pageIndex < pages && sliceIndex < MAX_SLICES; pageIndex++) {
                PDPage page = document.getPage(pageIndex);
                PDRectangle box = page.getCropBox();
                float widthPt = Math.max(1f, box.getWidth());
                float heightPt = Math.max(1f, box.getHeight());
                float scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, TARGET_WIDTH_PX / widthPt));
                if (heightPt * scale > MAX_RENDER_HEIGHT_PX) {
                    scale = Math.max(0.5f, MAX_RENDER_HEIGHT_PX / heightPt);
                }
                BufferedImage rendered = renderer.renderImage(pageIndex, scale, ImageType.RGB);
                int totalHeight = rendered.getHeight();
                int width = rendered.getWidth();
                for (int y = 0; y < totalHeight && sliceIndex < MAX_SLICES; y += SLICE_HEIGHT_PX) {
                    int h = Math.min(SLICE_HEIGHT_PX, totalHeight - y);
                    BufferedImage slice = rendered.getSubimage(0, y, width, h);
                    byte[] jpeg = encodeJpeg(slice);
                    sliceIndex++;
                    String filename = String.format("slice-%03d.jpg", sliceIndex);
                    urls.add(storage.uploadBytes(jpeg, folder, filename));
                }
            }
            log.info("PDF 미리보기 이미지 생성 완료: {} -> {} slices", pdfUrl, urls.size());
        } catch (Exception e) {
            log.warn("PDF 미리보기 이미지 생성 생략 ({}): {}", pdfUrl, e.getMessage());
        }
        return urls;
    }

    public List<String> previewUrlsFor(String pdfUrl) {
        String folder = previewFolderFor(pdfUrl);
        if (folder == null) {
            return List.of();
        }
        List<String> existing = storage.listStoredUrls(folder);
        if (!existing.isEmpty()) {
            return existing;
        }
        Optional<Path> storedPdf = storage.resolveStoredPath(pdfUrl);
        if (storedPdf.isEmpty()) {
            return List.of();
        }
        try {
            return generatePreviews(Files.readAllBytes(storedPdf.get()), pdfUrl);
        } catch (IOException e) {
            log.warn("저장된 PDF 읽기 실패 ({}): {}", pdfUrl, e.getMessage());
            return List.of();
        }
    }

    private String previewFolderFor(String pdfUrl) {
        if (pdfUrl == null || !pdfUrl.startsWith("/uploads/file/")) {
            return null;
        }
        String name = pdfUrl.substring("/uploads/file/".length());
        if (name.contains("/") || name.contains("\\") || name.contains("..") || !name.toLowerCase(java.util.Locale.ROOT).endsWith(".pdf")) {
            return null;
        }
        String stem = name.substring(0, name.length() - 4);
        if (stem.isBlank() || !stem.matches("[A-Za-z0-9._-]+")) {
            return null;
        }
        return "file/pdf-previews/" + stem;
    }

    private byte[] encodeJpeg(BufferedImage image) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpg");
        if (!writers.hasNext()) {
            ImageIO.write(image, "jpg", out);
            return out.toByteArray();
        }
        ImageWriter writer = writers.next();
        try (MemoryCacheImageOutputStream stream = new MemoryCacheImageOutputStream(out)) {
            writer.setOutput(stream);
            ImageWriteParam param = writer.getDefaultWriteParam();
            if (param.canWriteCompressed()) {
                param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
                param.setCompressionQuality(JPEG_QUALITY);
            }
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return out.toByteArray();
    }
}
