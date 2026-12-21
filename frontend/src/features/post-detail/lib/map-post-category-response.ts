import { POST_CATEGORY_OPTIONS, type PostCategory } from '@/domains/post/model/post';
import type { PostCategoryResponse } from '@/shared/api/posts/types';

// 미분류 등 사용자 선택지에 없는 카테고리는 null로 매핑해 화면에서 숨긴다.
export const mapPostCategoryResponse = (category: PostCategoryResponse | null | undefined): PostCategory | null =>
	POST_CATEGORY_OPTIONS.find(({ label }) => label === category)?.value ?? null;
