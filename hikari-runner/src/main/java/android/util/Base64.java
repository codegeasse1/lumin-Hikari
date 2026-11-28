package android.util;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Minimal desktop implementation of android.util.Base64 (same constants and signatures). */
public final class Base64 {
    public static final int DEFAULT = 0, NO_PADDING = 1, NO_WRAP = 2, CRLF = 4, URL_SAFE = 8, NO_CLOSE = 16;
    private Base64() {}

    public static String encodeToString(byte[] input, int flags) { return new String(encode(input, flags), StandardCharsets.ISO_8859_1); }
    public static String encodeToString(byte[] input, int offset, int len, int flags) { return new String(encode(input, offset, len, flags), StandardCharsets.ISO_8859_1); }
    public static byte[] encode(byte[] input, int flags) { return encode(input, 0, input.length, flags); }

    public static byte[] encode(byte[] input, int offset, int len, int flags) {
        byte[] slice = Arrays.copyOfRange(input, offset, offset + len);
        java.util.Base64.Encoder e = (flags & URL_SAFE) != 0 ? java.util.Base64.getUrlEncoder() : java.util.Base64.getEncoder();
        if ((flags & NO_PADDING) != 0) e = e.withoutPadding();
        String s = new String(e.encode(slice), StandardCharsets.ISO_8859_1);
        if ((flags & NO_WRAP) != 0 || s.isEmpty()) return s.getBytes(StandardCharsets.ISO_8859_1);
        String nl = (flags & CRLF) != 0 ? "\r\n" : "\n";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i += 76) sb.append(s, i, Math.min(s.length(), i + 76)).append(nl);
        return sb.toString().getBytes(StandardCharsets.ISO_8859_1);
    }

    public static byte[] decode(String str, int flags) { return decode(str.getBytes(StandardCharsets.ISO_8859_1), 0, str.length(), flags); }
    public static byte[] decode(byte[] input, int flags) { return decode(input, 0, input.length, flags); }

    public static byte[] decode(byte[] input, int offset, int len, int flags) {
        String s = new String(input, offset, len, StandardCharsets.ISO_8859_1).replaceAll("\\s", "").replace('-', '+').replace('_', '/');
        return java.util.Base64.getDecoder().decode(s);
    }
}
