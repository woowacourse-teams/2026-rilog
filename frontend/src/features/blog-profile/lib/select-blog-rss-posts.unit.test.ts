import { describe, expect, it } from 'vitest';

import type { PostItemResponse } from '@/shared/api/blogs/types';

import { selectBlogRssPosts } from './select-blog-rss-posts';

const publicPost: PostItemResponse = {
	postId: 42,
	title: '공개 글',
	category: '기술',
	visibility: 'PUBLIC',
	publishedAt: '2026-12-01T00:00:00',
	totalCommentsCount: 0,
	thumbnailImageUrl: null,
	chapter: null,
	author: { userId: 1, nickname: '작성자', slug: 'writer', profileImageUrl: null },
	owner: { type: 'COLOG', blogId: 2, slug: 'sample_team', name: '코로그', profileImageUrl: null },
};

describe('selectBlogRssPosts', () => {
	it('비공개 글의 필드가 유효하지 않아도 공개 글을 원래 순서대로 반환한다', () => {
		const privatePost = { ...publicPost, visibility: 'PRIVATE', postId: 0, publishedAt: 'invalid' };
		const secondPublicPost = { ...publicPost, postId: 43 };

		expect(selectBlogRssPosts([publicPost, privatePost, secondPublicPost])).toEqual([publicPost, secondPublicPost]);
	});

	it.each([
		{ postId: 0 },
		{ postId: -1 },
		{ postId: 1.5 },
		{ owner: { ...publicPost.owner, slug: ' ' } },
		{ publishedAt: 'invalid' },
	])('공개 글의 필드가 유효하지 않으면 피드 전체를 유효하지 않다고 판단한다 (%j)', (fields) => {
		expect(selectBlogRssPosts([publicPost, { ...publicPost, ...fields }])).toBeNull();
	});
});
