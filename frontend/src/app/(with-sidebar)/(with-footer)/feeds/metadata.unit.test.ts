import { describe, expect, it } from 'vitest';

import { createFeedMetadata } from './metadata';

describe('createFeedMetadata', () => {
	it('대표 트렌딩의 페이지별 canonical과 공유 URL을 일치시킨다', () => {
		const metadata = createFeedMetadata({}, 2);
		expect(metadata.alternates).toEqual({
			canonical: '/feeds?page=2',
			types: { 'application/rss+xml': '/rss.xml', 'application/feed+json': '/feed.json' },
		});
		expect(metadata.openGraph).toMatchObject({ url: '/feeds?page=2' });
		expect(metadata.robots).toBeUndefined();
		expect(createFeedMetadata({ order: 'trending' }, 1).alternates?.canonical).toBe('/feeds');
	});

	it.each([{ order: 'latest' as const }, { category: 'TECH' as const }, { blogType: 'RILOG' as const }])(
		'다른 정렬·필터 $order $category $blogType에는 noindex와 자기 canonical을 제공한다',
		(filters) => {
			const metadata = createFeedMetadata(filters, 2);
			expect(metadata.robots).toEqual({ index: false, follow: true });
			expect(metadata.alternates?.canonical).toContain('page=2');
			expect(metadata.alternates?.canonical).not.toBe('/feeds?page=2');
		},
	);
});
