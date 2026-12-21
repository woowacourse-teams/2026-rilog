package kr.rilog.domain.post.analysis;

import kr.rilog.domain.post.entity.vo.PostContent;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.util.HexFormat;

/** 모델에 전달할 본문과 중복 검사에 사용하는 입력을 일치시킨다. */
public record PostAnalysisInput(String text) {

    public static PostAnalysisInput from(PostContent content) {
        String text = content.extractPlainText().replace("\r\n", "\n").replace('\r', '\n');
        return new PostAnalysisInput(Normalizer.normalize(text, Normalizer.Form.NFC));
    }

    public String hash() {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256을 사용할 수 없습니다.", e);
        }
    }
}
