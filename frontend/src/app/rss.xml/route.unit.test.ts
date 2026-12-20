import { afterEach, describe, expect, it, vi } from 'vitest';

import { GET } from './route';

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe('rss.xml', () => {
	it('피드 API 오류를 빈 RSS로 응답하지 않는다', async () => {
		vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'https://api.rilog.test');
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Unavailable', { status: 503 })));

		const response = await GET();

		expect(response.status).toBe(503);
	});

	it('작성자 이름을 RSS author 이메일 필드 대신 creator로 제공한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'https://api.rilog.test');
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(
				Response.json({
					data: {
						posts: [
							{
								postId: 1,
								title: '게시글',
								publishedAt: '2026-09-01T00:00:00',
								author: { nickname: '작성자', slug: 'writer' },
								owner: { slug: 'owner' },
								category: '기술',
							},
						],
					},
				}),
			),
		);

		const xml = await (await GET()).text();

		expect(xml).toContain('xmlns:dc="http://purl.org/dc/elements/1.1/"');
		expect(xml).toContain('<dc:creator>작성자</dc:creator>');
		expect(xml).not.toContain('<author>작성자</author>');
		expect(xml).toContain('<pubDate>Tue, 01 Sep 2026 00:00:00 GMT</pubDate>');
	});

	it('작성자 이름이 null인 공개 글은 빈 creator로 제공한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'https://api.rilog.test');
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(
				Response.json({
					data: {
						posts: [
							{
								postId: 1,
								title: '게시글',
								publishedAt: '2026-09-01T00:00:00',
								author: { nickname: null },
								owner: { slug: 'owner' },
								category: '기술',
							},
						],
					},
				}),
			),
		);

		const response = await GET();

		expect(response.status).toBe(200);
		expect(await response.text()).toContain('<dc:creator></dc:creator>');
	});

	it.each(['미분류', '기술'])('%s 게시글의 작성자 이름을 XML에 한 번만 이스케이프한다', async (category) => {
		vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'https://api.rilog.test');
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(
				Response.json({
					data: {
						posts: [
							{
								postId: 1,
								title: '게시글',
								publishedAt: '2026-09-01T00:00:00',
								author: { nickname: 'A & <B>', slug: 'writer' },
								owner: { slug: 'owner' },
								category,
							},
						],
					},
				}),
			),
		);

		const xml = await (await GET()).text();

		expect(xml).toContain('<dc:creator>A &amp; &lt;B&gt;</dc:creator>');
		if (category === '미분류') {
			expect(xml).not.toContain('<category>');
			expect(xml).not.toContain('미분류');
			expect(xml).toContain('<description>A &amp; &lt;B&gt;의 글</description>');
		} else {
			expect(xml).toContain('<description>A &amp; &lt;B&gt;의 글 · 기술</description>');
		}
	});
});
