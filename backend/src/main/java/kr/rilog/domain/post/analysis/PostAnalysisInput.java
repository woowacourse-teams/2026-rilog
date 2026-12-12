package kr.rilog.domain.post.analysis;

import kr.rilog.domain.post.entity.vo.PostContent;
import tools.jackson.databind.JsonNode;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.text.Normalizer;
import java.util.HexFormat;
import java.util.StringJoiner;

/** 모델에 전달할 본문과 중복 검사에 사용하는 입력을 일치시킨다. */
public record PostAnalysisInput(String text) {

    public static PostAnalysisInput from(PostContent content) {
        StringJoiner paragraphs = new StringJoiner("\n");
        appendBlocks(content.getContent(), paragraphs);
        String text = paragraphs.toString().replace("\r\n", "\n").replace('\r', '\n');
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

    private static void appendBlocks(JsonNode blocks, StringJoiner paragraphs) {
        for (JsonNode block : blocks) {
            JsonNode content = block.path("content");
            if ("tableContent".equals(content.path("type").asString(""))) {
                for (JsonNode row : content.path("rows")) {
                    StringJoiner cells = new StringJoiner("\t");
                    for (JsonNode cell : row.path("cells")) {
                        cells.add(inlineText(cell.isArray() ? cell : cell.path("content")));
                    }
                    addParagraph(paragraphs, cells.toString());
                }
            } else {
                addParagraph(paragraphs, inlineText(content));
            }
            appendBlocks(block.path("children"), paragraphs);
        }
    }

    private static String inlineText(JsonNode content) {
        if (content.isString()) {
            return content.asString();
        }
        StringBuilder text = new StringBuilder();
        for (JsonNode part : content) {
            switch (part.path("type").asString("")) {
                case "text" -> text.append(part.path("text").asString(""));
                case "link" -> text.append(inlineText(part.path("content")));
                default -> { }
            }
        }
        return text.toString();
    }

    private static void addParagraph(StringJoiner paragraphs, String text) {
        if (!text.isBlank()) {
            paragraphs.add(text);
        }
    }
}
