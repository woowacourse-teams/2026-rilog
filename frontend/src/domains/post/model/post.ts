import type { BaseBlog, Blog } from '@/domains/blog/model/blog';
import type { OrderedChapter } from '@/domains/chapter/model/chapter';
import type { PostContentBlock } from '@/domains/post/model/post-content';
import type { User } from '@/domains/user/model/user';

export const POST_TITLE_MAX_LENGTH = 512;

export const FEED_ORDER_OPTIONS = ['trending', 'latest'] as const;
export type FeedOrder = (typeof FEED_ORDER_OPTIONS)[number];

export const POST_CATEGORY_OPTIONS = [
	{ value: 'TECH', label: '기술' },
	{ value: 'DAILY', label: '일상' },
	{ value: 'RETROSPECT', label: '회고' },
] as const;

// 사용자에게 보여줄 카테고리 라벨만 반환한다. 미분류·알 수 없는 값은 null로 숨긴다.
export const getVisiblePostCategoryLabel = (category: string | null | undefined): PostCategoryLabel | null =>
	POST_CATEGORY_OPTIONS.find(({ label }) => label === category)?.label ?? null;

export type PostCategory = (typeof POST_CATEGORY_OPTIONS)[number]['value'];
export type PostCategoryLabel = (typeof POST_CATEGORY_OPTIONS)[number]['label'];

// 서버가 최초 발행 글에 부여하는 미분류 카테고리. 사용자 선택지에는 노출하지 않는다.
export const UNCATEGORIZED_POST_CATEGORY_LABEL = '미분류';
export type PostCategoryResponseLabel = PostCategoryLabel | typeof UNCATEGORIZED_POST_CATEGORY_LABEL;

export const isPostCategoryResponseLabel = (value: unknown): value is PostCategoryResponseLabel =>
	value === UNCATEGORIZED_POST_CATEGORY_LABEL || POST_CATEGORY_OPTIONS.some(({ label }) => label === value);

export interface PostSummary {
	id: number;
	title: string;
	publishedAt: string;
	thumbnailUrl: string | null;
	author: User;
}

export interface PostViewerPermissions {
	canEdit: boolean;
	canDelete: boolean;
}

export interface PostDetailAuthor extends User {
	description: string | null;
}

export type PostType = 'STANDARD' | 'DAILY_HEADLINES' | 'ENTERPRISE_SPOTLIGHT' | 'PERSONAL_SPOTLIGHT';

export interface PostSource {
	name: string;
	profileImageUrl: string | null;
}

export interface PostDetail extends PostSummary {
	viewCount: number | null;
	postType: PostType;
	description: string | null;
	source: PostSource | null;
	author: PostDetailAuthor & { hasName: boolean };
	content: PostContentBlock[];
	category: PostCategory | null;
	chapter: OrderedChapter | null;
	blog: Blog;
	viewerPermissions: PostViewerPermissions;
}

export interface PostFeedItem extends PostSummary {
	totalCommentsCount: number;
	chapterName: string | null;
	categoryLabel?: string | null;
	blog: BaseBlog;
}

export interface PostFeedPage {
	items: PostFeedItem[];
	page: number;
	hasNext: boolean;
}
