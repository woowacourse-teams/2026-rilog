import { describe, expect, it, vi } from 'vitest';

import { metadata as aboutMetadata } from '@/app/(shell-free)/about/page';
import { createBlogMetadata } from '@/app/(with-sidebar)/(with-footer)/blog/[slug]/metadata';
import { createPostMetadata } from '@/app/(with-sidebar)/(with-footer)/blog/[slug]/posts/[postId]/metadata';
import { createFeedMetadata } from '@/app/(with-sidebar)/(with-footer)/feeds/metadata';
import { metadata as theRilogMetadata } from '@/app/(with-sidebar)/(with-footer)/the-rilog/page';
import { createPostDetailFixture } from '@/test/fixtures/post-detail';

vi.mock('@/features/the-rilog/server/load-the-rilog-content', () => ({ loadTheRilogContent: vi.fn() }));

const blog = {
	id: 1,
	slug: 'sample',
	name: '샘플 블로그',
	type: 'RILOG',
	profileImageUrl: null,
	coverImageUrl: null,
} as const;

const feedsMetadata = createFeedMetadata({}, 1);
const post = createPostDetailFixture({ id: 42 });

describe('페이지 피드 탐색 링크', () => {
	it.each([
		{ metadata: aboutMetadata, canonical: '/about' },
		{ metadata: feedsMetadata, canonical: '/feeds' },
		{ metadata: theRilogMetadata, canonical: '/the-rilog' },
		{ metadata: createBlogMetadata(blog), canonical: '/@sample' },
		{ metadata: createPostMetadata(post), canonical: '/@kim-jiyeon/posts/42' },
	])('$canonical 페이지가 canonical과 사이트 RSS를 제공한다', ({ metadata, canonical }) => {
		expect(metadata.alternates?.canonical).toBe(canonical);
		expect(metadata.alternates?.types?.['application/rss+xml']).toBe('/rss.xml');
	});

	it('게시글이 Markdown 링크를 제공한다', () => {
		expect(createPostMetadata(post).alternates?.types?.['text/markdown']).toBe('/@kim-jiyeon/posts/42/markdown');
	});
});
