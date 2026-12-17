import type { PostCategory, PostCategoryResponseLabel, PostType } from '@/domains/post/model/post';
import type { PostContentBlock } from '@/domains/post/model/post-content';
import type { ChapterResponse } from '@/shared/api/blogs/types';

export type PostCategoryRequest = PostCategory;
export type PostCategoryResponse = PostCategoryResponseLabel;
export type PostVisibilityRequest = 'PUBLIC' | 'PRIVATE';

export interface PostWriteRequest {
	slug: string;
	title: string;
	content: PostContentBlock[];
	category?: PostCategoryRequest;
	categoryChanged?: boolean;
	visibility: PostVisibilityRequest;
	thumbnailImageUrl: string | null;
	chapterId: number | null;
}

export interface PostWriteResponse {
	postId: number;
	slug: string;
}

export interface PostsCountResponse {
	totalPostsCount: number;
}

export interface PostDetailRequest {
	slug: string;
	postId: number;
}

interface PostDetailAuthorResponse {
	userId: number;
	name?: string;
	nickname?: string;
	slug: string;
	profileImageUrl: string | null;
}

interface BasePostDetailOwnerResponse {
	type: 'COLOG' | 'RILOG';
	blogId: number;
	slug: string;
	name: string;
}

interface RilogPostDetailOwnerResponse extends BasePostDetailOwnerResponse {
	type: 'RILOG';
	profileImageUrl: string | null;
}

interface CologPostDetailOwnerResponse extends BasePostDetailOwnerResponse {
	type: 'COLOG';
	profileImageUrl: string | null;
	coverImageUrl: string | null;
}

type PostDetailOwnerResponse = RilogPostDetailOwnerResponse | CologPostDetailOwnerResponse;

interface PostViewerPermissionsResponse {
	canEdit: boolean;
	canDelete: boolean;
}

export interface PostSourceResponse {
	sourceProfileName: string;
	sourceProfileImage: string | null;
}

export interface PostDetailResponse {
	viewCount: number | null;
	postType: PostType;
	description: string | null;
	source: PostSourceResponse | null;
	title: string;
	content: PostContentBlock[];
	publishedAt: string;
	thumbnailImageUrl: string | null;
	category: PostCategoryResponse;
	chapter: ChapterResponse | null;
	author: PostDetailAuthorResponse;
	owner: PostDetailOwnerResponse;
	viewerPermissions: PostViewerPermissionsResponse;
}

export interface PostCommentAnchorResponse {
	isEdited: boolean;
	commentAnchorId: number;
	content: string;
	author: {
		userId: number;
		nickname: string;
		slug: string;
		profileImageUrl: string | null;
		isPostAuthor: boolean;
		isBlogMember: boolean;
	};
	canEdit: boolean;
	canDelete: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface PostCommentAnchorGroupResponse {
	selectionId: number;
	range: { startOffset: number; endOffset: number };
	selectedText: string;
	state: 'ACTIVE' | 'ORPHANED';
	anchorCount: number;
	commentAnchors: PostCommentAnchorResponse[];
}

export interface PostCommentAnchorsResponse {
	blocks: { blockId: string; anchorGroups: PostCommentAnchorGroupResponse[] }[];
}

export interface PostCommentAnchorSidebarGroupResponse extends PostCommentAnchorGroupResponse {
	blockId: string;
}

export interface PostCommentAnchorsSidebarResponse {
	anchorGroups: PostCommentAnchorSidebarGroupResponse[];
}

export interface PostCommentAnchorCreateRequest {
	blockId: string;
	startOffset: number;
	endOffset: number;
	selectedText: string;
	content: string;
}

export interface PostCommentAnchorCreateResponse {
	commentAnchorId: number;
}

export interface PostCommentAnchorAddRequest {
	content: string;
}

export interface PostCommentAnchorUpdateRequest {
	content: string;
}

export interface PostCommentAnchorUpdateResponse {
	commentAnchorId: number;
	content: string;
	isEdited: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface PostCommentAnchorDeleteResponse {
	commentAnchorId: number;
	selectionId: number;
}
