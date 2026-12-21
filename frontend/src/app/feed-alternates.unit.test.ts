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
	])('$canonical 페이지가 canonical과 사이트 RSS를 제공한다', ({ metadata, canonical }) => {
		expect(metadata.alternates?.canonical).toBe(canonical);
		expect(metadata.alternates?.types?.['application/rss+xml']).toBe('/rss.xml');
	});

	it.each([
		{ metadata: createBlogMetadata(blog), canonical: '/@sample', path: '/@sample', name: '샘플 블로그' },
		{
			metadata: createPostMetadata(post),
			canonical: '/@kim-jiyeon/posts/42',
			path: '/@kim-jiyeon',
			name: '김지연',
		},
	])('$canonical 페이지가 블로그 RSS를 사이트 RSS보다 먼저 제공한다', ({ metadata, canonical, path, name }) => {
		expect(metadata.alternates?.canonical).toBe(canonical);
		expect(metadata.alternates?.types?.['application/rss+xml']).toEqual([
			{ url: `${path}/rss.xml`, title: `${name} | Rilog.` },
			{ url: '/rss.xml', title: 'Rilog.' },
		]);
	});

	it('게시글이 Markdown 링크를 제공한다', () => {
		expect(createPostMetadata(post).alternates?.types?.['text/markdown']).toBe('/@kim-jiyeon/posts/42/markdown');
	});
});
