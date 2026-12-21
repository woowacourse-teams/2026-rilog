import { describe, expect, it } from 'vitest';

import { buildRss } from './post-rss';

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

	it('닉네임이 공백이면 이름을 작성자로 사용한다', () => {
		const post = {
			postId: 1,
			title: '글',
			category: '기술',
			publishedAt: '2026-09-01T00:00:00',
			author: { nickname: '   ', name: '연구 & 개발' },
			owner: { slug: 'writer' },
		};
		const xml = buildRss([post], { title: '피드', path: '/feeds', description: '글 목록', feedPath: '/rss.xml' });

		expect(xml).toContain('<dc:creator>연구 &amp; 개발</dc:creator>');
		expect(xml).toContain('<description>연구 &amp; 개발의 글 · 기술</description>');
	});

	it('작성자 이름이 없으면 설명에서 이름과 조사를 생략한다', () => {
		const xml = buildRss(
			[
				{
					postId: 1,
					title: '글',
					category: '기술',
					publishedAt: '2026-09-01T00:00:00',
					author: { nickname: null },
					owner: { slug: 'writer' },
				},
			],
			{ title: '피드', path: '/feeds', description: '글 목록', feedPath: '/rss.xml' },
		);

		expect(xml).toContain('<dc:creator></dc:creator>');
		expect(xml).toContain('<description>글 · 기술</description>');
	});
});
