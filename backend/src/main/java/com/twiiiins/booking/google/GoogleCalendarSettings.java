package com.twiiiins.booking.google;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.Base64;

@Component
class GoogleCalendarSettings {
    static final String CALLBACK = "/google-calendar-callback.html";
    final String clientId;
    final String clientSecret;
    final String redirectUri;
    private final SecretKeySpec key;

    GoogleCalendarSettings(@Value("${GOOGLE_CALENDAR_CLIENT_ID:}") String clientId,
                           @Value("${GOOGLE_CALENDAR_CLIENT_SECRET:}") String clientSecret,
                           @Value("${GOOGLE_CALENDAR_KEY:}") String encodedKey,
                           @Value("${GOOGLE_CALENDAR_ORIGIN:https://twiiiins.com}") String origin) {
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        redirectUri = origin + CALLBACK;
        if (clientId.isBlank() && clientSecret.isBlank() && encodedKey.isBlank()) {
            key = null;
            return;
        }
        URI uri = URI.create(origin);
        boolean local = "localhost".equals(uri.getHost()) || "127.0.0.1".equals(uri.getHost());
        byte[] bytes = Base64.getDecoder().decode(encodedKey);
        if (bytes.length != 32 || clientId.isBlank() || clientSecret.isBlank() ||
                uri.getHost() == null || uri.getUserInfo() != null || !uri.getPath().isEmpty() ||
                uri.getQuery() != null || uri.getFragment() != null ||
                !("https".equals(uri.getScheme()) || local && "http".equals(uri.getScheme()))) {
            throw new IllegalStateException("Check Google Calendar client, 32-byte Base64 key and origin");
        }
        key = new SecretKeySpec(bytes, "AES");
    }

    boolean configured() { return key != null; }

    String encrypt(Long userId, String token) {
        byte[] iv = new byte[12];
        new SecureRandom().nextBytes(iv);
        byte[] data = crypt(Cipher.ENCRYPT_MODE, userId, iv, token.getBytes(StandardCharsets.UTF_8));
        return Base64.getEncoder().encodeToString(iv) + "." + Base64.getEncoder().encodeToString(data);
    }

    String decrypt(GoogleCalendarLink link) {
        String[] parts = link.encryptedToken.split("\\.");
        return new String(crypt(Cipher.DECRYPT_MODE, link.userId, Base64.getDecoder().decode(parts[0]),
                Base64.getDecoder().decode(parts[1])), StandardCharsets.UTF_8);
    }

    private byte[] crypt(int mode, Long userId, byte[] iv, byte[] input) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode, key, new GCMParameterSpec(128, iv));
            cipher.updateAAD(("booking-google:" + userId).getBytes(StandardCharsets.UTF_8));
            return cipher.doFinal(input);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Calendar token unavailable");
        }
    }
}
