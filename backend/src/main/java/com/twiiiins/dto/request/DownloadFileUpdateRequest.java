package com.twiiiins.dto.request;

import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import com.twiiiins.validation.ValidMediaUrl;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Pattern;
import com.twiiiins.validation.DownloadLinkValidator;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class DownloadFileUpdateRequest {

    @Size(min = 1, max = 255)
    private String name;

    @ValidMediaUrl
    @Size(max = 2048)
    private String fileUrl;

    @PositiveOrZero
    private Integer displayOrder;
    @Pattern(regexp = "upload|dropbox")
    private String downloadSource;

    private Long version;

    @AssertTrue(message = "Dropbox links must use HTTPS and an allowed Dropbox host")
    @JsonIgnore
    public boolean isDownloadSourceValid() {
        return DownloadLinkValidator.isValid(downloadSource, fileUrl);
    }
}


