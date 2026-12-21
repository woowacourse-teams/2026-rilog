package kr.rilog.domain.post.analysis;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static kr.rilog.support.fixure.PostContentFixture.*;
import static org.assertj.core.api.Assertions.assertThat;

class PostAnalysisInputTest {

    @Test
    @DisplayName("본문 해시는 블록 ID, 서식, 링크 주소 변경에 영향을 받지 않는다.")
    void ignoresPresentationWhenHashing() {
        // given
        String block = """
                {"id":"p1","type":"paragraph","content":[
                    {"type":"text","text":"참고 "},
                    {"type":"link","href":"old-url","content":[{"type":"text","text":"자료","styles":{}}]}
                ]}
                """;

        // when
        var input = PostAnalysisInput.from(content(block));
        var restyled = PostAnalysisInput.from(content(block.replace("old-url", "new-url")
                .replace("p1", "p2").replace("\"styles\":{}", "\"styles\":{\"bold\":true}")));

        // then
        assertThat(input.text()).isEqualTo("참고 자료");
        assertThat(restyled.hash()).isEqualTo(input.hash());
    }

    @Test
    @DisplayName("중첩 본문, 코드 들여쓰기, 표의 셀을 읽는 순서대로 해시에 포함한다.")
    void preservesCodeTablesAndNestedReadingOrder() {
        // given
        String code = """
                {"type":"codeBlock","content":[{"type":"text","text":"if x:\\n    y()"}]}
                """;

        // when
        var input = PostAnalysisInput.from(content(toggle(code, table())));
        var changed = PostAnalysisInput.from(content(toggle(code.replace("y()", "z()"), table())));

        // then
        assertThat(input.text()).isEqualTo("토글\nif x:\n    y()\n칸1");
        assertThat(changed.hash()).isNotEqualTo(input.hash());
    }

    @Test
    @DisplayName("첨부 URL만 있는 글은 분석할 텍스트가 비어 있다.")
    void omitsAttachmentMetadata() {
        // given
        var attachments = content(imageBlock(IMAGE_URL_A), fileBlock(FILE_URL));

        // when
        var input = PostAnalysisInput.from(attachments);

        // then
        assertThat(input.text()).isEmpty();
    }
}
