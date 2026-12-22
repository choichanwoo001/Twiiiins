package com.twiiiins.booking;

public class BookingVersionConflictException extends RuntimeException {
    private final Object latest;

    public BookingVersionConflictException(Object latest) {
        super("다른 곳에서 먼저 수정되었습니다. 최신 내용을 불러온 뒤 다시 시도해주세요.");
        this.latest = latest;
    }

    public Object getLatest() {
        return latest;
    }
}
