import type { BlogType } from '@/domains/blog/model/blog';
import type { PostCategoryLabel } from '@/domains/post/model/post';

export interface BlogProfileUpdateRequest {
	name: string;
	profileImageUrl: string | null;
	coverImageUrl: string | null;
	introduction: string | null;
	serviceUrl: string | null;
	githubUrl: string | null;
}

export interface AuthorResponse {
	userId: number;
	nickname: string;
	slug: string;
	profileImageUrl: string | null;
}

export interface OwnerResponse {
	type: BlogType;
	blogId: number;
	slug: string;
	name: string;
	profileImageUrl: string | null;
}

export interface BlogPublicProfileResponse {
	type: BlogType;
	id: number;
	name: string;
	slug: string;
	introduction: string | null;
	profileImageUrl: string | null;
	coverImageUrl: string | null;
	serviceUrl: string | null;
	githubUrl: string | null;
}

export interface BlogPublicProfileRequest {
	slug: string;
}

export interface ChapterIndexResponse {
	chapterId: number;
	name: string;
	postCount: number;
}

export interface CologIndexResponse {
	cologId: number;
	slug: string;
	name: string;
	profileImageUrl: string | null;
	authoredPostCount: number;
}

export interface BlogIndexResponse {
	blogType: BlogType;
	totalCount: number;
	chapterIndexes: ChapterIndexResponse[] | null;
	cologIndexes: CologIndexResponse[] | null;
}

export interface ChapterResponse {
	chapterId: number;
	name: string;
	order: number;
}

export interface ChapterCreateRequest {
	name: string;
}

export interface ChapterRenameRequest {
	name: string;
}

export interface PostItemResponse {
	totalCommentsCount: number;
	postId: number;
	title: string;
	thumbnailImageUrl: string | null;
	category: PostCategoryLabel;
	chapter: ChapterResponse | null;
	visibility: string;
	publishedAt: string;
	author: AuthorResponse;
	owner: OwnerResponse;
}

export interface PublicBlogFeedPostResponse {
	type: BlogType;
	posts: PostItemResponse[];
	page: number;
	size: number;
	numberOfElements: number;
	hasNext: boolean;
}

export interface PublicBlogFeedPostsRequest {
	slug: string;
	page: number;
	size: number;
	filter: PublicBlogPostsFilter;
}

export type PublicBlogPostsFilter =
	{ type: 'all' } | { type: 'chapterId'; chapterId: number } | { type: 'targetCologSlug'; targetCologSlug: string };

export interface PublicBlogChapterPostsRequest {
	slug: string;
	chapterId: number;
	page: number;
	size: number;
}

export interface BlogRssPost {
	postId: number;
	title: string;
	category: string;
	visibility: string;
	publishedAt: string;
	author: Pick<AuthorResponse, 'nickname'>;
	owner: Pick<OwnerResponse, 'slug'>;
}
