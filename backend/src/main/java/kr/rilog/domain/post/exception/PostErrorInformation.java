package kr.rilog.domain.post.exception;

import kr.rilog.global.exception.ErrorInformation;
import lombok.AllArgsConstructor;
import lombok.Getter;
import org.springframework.http.HttpStatus;

@Getter
@AllArgsConstructor
public enum PostErrorInformation implements ErrorInformation {

    POST_NOT_FOUND(HttpStatus.NOT_FOUND, "해당 게시글을 찾을 수 없습니다."),
    PRIVATE_POST_READ_FORBIDDEN(HttpStatus.FORBIDDEN, "비공개 게시글 조회 권한이 없습니다."),
    NOT_POST_AUTHOR(HttpStatus.FORBIDDEN, "해당 게시글의 작성자가 아닙니다."),
    POST_DELETE_FORBIDDEN(HttpStatus.FORBIDDEN, "게시글 삭제 권한이 없습니다."),
    POST_COMMENT_COUNT_INVALID(HttpStatus.INTERNAL_SERVER_ERROR, "게시글 댓글 수 정보가 올바르지 않습니다."),
    INVALID_POST_CATEGORY(HttpStatus.BAD_REQUEST, "기술, 일상, 회고 중 하나의 카테고리를 선택해 주세요."),
    CATEGORY_CLASSIFICATION_PENDING(HttpStatus.CONFLICT, "첫 자동 분류가 끝나면 카테고리를 변경할 수 있습니다."),
    INVALID_POST_CONTENT(HttpStatus.BAD_REQUEST, "게시글 본문 내용이 올바르지 않습니다."),
    INVALID_FEED_FILTER(HttpStatus.BAD_REQUEST, "사용할 수 없는 피드 필터 조합입니다."),
    DRAFT_NOT_FOUND(HttpStatus.NOT_FOUND, "해당 임시저장 글을 찾을 수 없습니다."),
    POST_VIEW_COUNT_LIMIT_EXCEEDED(HttpStatus.SERVICE_UNAVAILABLE, "조회수가 집계 가능한 범위에 도달했습니다."),
    POST_VIEW_COUNT_MISSING(HttpStatus.INTERNAL_SERVER_ERROR, "게시글 조회수 정보를 불러올 수 없습니다."),
    POST_VIEW_COUNT_INVALID(HttpStatus.INTERNAL_SERVER_ERROR, "게시글 조회수 정보가 올바르지 않습니다."),
    POST_VIEW_REGISTRATION_DISABLED(HttpStatus.SERVICE_UNAVAILABLE, "게시글 조회 등록이 활성화되지 않았습니다."),

    INVALID_THE_RILOG_METADATA(HttpStatus.BAD_REQUEST, "더 리로그 게시글의 유형, 설명 또는 출처 정보가 올바르지 않습니다."),
    INVALID_THE_RILOG_POST(HttpStatus.BAD_REQUEST, "더 리로그 게시글의 제목, 블로그 또는 챕터가 올바르지 않습니다."),

    // TEXT
    TEXT_BLOCK_NOT_FOUND(HttpStatus.BAD_REQUEST, "본문에서 해당 텍스트 블록을 찾을 수 없습니다."),
    INVALID_TEXT_RANGE(HttpStatus.BAD_REQUEST, "본문 텍스트 범위가 올바르지 않습니다."),
    INVALID_TEXT_BLOCK(HttpStatus.BAD_REQUEST, "본문 텍스트 블록이 올바르지 않습니다."),
    ;

    private final HttpStatus httpStatus;
    private final String message;

    @Override
    public String getErrorCode() {
        return this.name();
    }
}
