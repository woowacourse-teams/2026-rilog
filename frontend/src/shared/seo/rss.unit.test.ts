import { describe, expect, it } from 'vitest';

import { buildRss } from './rss';

describe('buildRss', () => {
	it('닉네임과 카테고리의 XML 특수 문자를 글 설명에서 한 번만 이스케이프한다', () => {
		const xml = buildRss(
			[
				{
					postId: 1,
					title: '글',
					category: '기술 & 도구',
					publishedAt: '2026-09-01T00:00:00',
					author: { nickname: '연구 & 개발' },
					owner: { slug: 'writer' },
				},
			],
			{ title: '피드', path: '/feeds', description: '글 목록', feedPath: '/rss.xml' },
		);

		expect(xml).toContain('<description>연구 &amp; 개발의 글 · 기술 &amp; 도구</description>');
		expect(xml).not.toContain('&amp;amp;');
	});
});
