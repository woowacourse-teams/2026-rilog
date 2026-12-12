package kr.rilog.domain.post.controller.dto.request;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import kr.rilog.domain.post.entity.enums.Category;
import org.springframework.beans.factory.annotation.Value;

import java.lang.annotation.Retention;
import java.lang.annotation.Target;

import static java.lang.annotation.ElementType.FIELD;
import static java.lang.annotation.ElementType.PARAMETER;
import static java.lang.annotation.RetentionPolicy.RUNTIME;

@Target({FIELD, PARAMETER})
@Retention(RUNTIME)
@Constraint(validatedBy = PostCategoryInput.Validator.class)
public @interface PostCategoryInput {

    String message() default "카테고리는 필수입니다.";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};

    class Validator implements ConstraintValidator<PostCategoryInput, Category> {

        @Value("${post.analysis.enabled:false}")
        private boolean automaticClassification;

        @Override
        public boolean isValid(Category value, ConstraintValidatorContext context) {
            return automaticClassification || (value != null && value != Category.UNCATEGORIZED);
        }
    }
}
