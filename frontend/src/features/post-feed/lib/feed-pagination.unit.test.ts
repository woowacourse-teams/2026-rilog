import { describe, expect, it } from 'vitest';

import { buildFeedPageHref, parseFeedPage } from './feed-pagination';

describe('parseFeedPage', () => {
	it('page가 없으면 첫 페이지를 사용한다', () => {
		expect(parseFeedPage({})).toBe(1);
		expect(parseFeedPage(new URLSearchParams())).toBe(1);
	});

	it.each(['1', '2', '2147483647'])('유효한 page=%s를 숫자로 읽는다', (page) => {
		expect(parseFeedPage({ page })).toBe(Number(page));
		expect(parseFeedPage(new URLSearchParams({ page }))).toBe(Number(page));
	});

	it.each(['', '0', '-1', '1.5', '01', '1e2', ' 2', '2147483648', '9007199254740993'])('%s는 유효하지 않다', (page) => {
		expect(parseFeedPage({ page })).toBeNull();
	});

	it('중복 page는 같은 값이어도 거부한다', () => {
		expect(parseFeedPage({ page: ['2', '2'] })).toBeNull();
		expect(parseFeedPage(new URLSearchParams('page=2&page=3'))).toBeNull();
	});
});

describe('buildFeedPageHref', () => {
	it('첫 페이지와 기본 정렬을 대표 URL로 정규화한다', () => {
		expect(buildFeedPageHref({}, 1)).toBe('/feeds');
		expect(buildFeedPageHref({ order: 'trending' }, 1)).toBe('/feeds');
		expect(buildFeedPageHref({ order: 'trending' }, 2)).toBe('/feeds?page=2');
	});

	it('선택한 정렬과 필터를 다음 페이지에서도 보존한다', () => {
		expect(buildFeedPageHref({ order: 'latest', blogType: 'RILOG', category: 'TECH' }, 3)).toBe(
			'/feeds?order=latest&blogType=personal&category=tech&page=3',
		);
		expect(buildFeedPageHref({ blogType: 'COLOG' }, 1)).toBe('/feeds?blogType=colog');
	});
});
