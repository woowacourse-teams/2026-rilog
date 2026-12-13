import { afterEach, describe, expect, it, vi } from 'vitest';

import { normalizeApiError } from '@/shared/api/api-error';
import { getApiRequestDiagnostics } from '@/shared/api/request-diagnostics';
import { apiErrorReporter } from '@/shared/error-tracking/api-error-reporter-instance';
import { toAbsoluteSiteUrl } from '@/shared/seo/site-url';

import { GET } from './route';

vi.hoisted(() => {
	process.env.NEXT_PUBLIC_API_BASE_URL = 'https://api.rilog.test';
});

const postsUrl = 'https://api.rilog.test/v1/blogs/sample/posts?page=0&size=50';
const profileUrl = 'https://api.rilog.test/v1/blogs/sample';
const publicPost = {
	postId: 42,
	title: '<공개 & "글">',
	category: '기술',
	visibility: 'PUBLIC',
	publishedAt: '2026-12-01T00:00:00',
	author: { nickname: '작성자 & 동료' },
	owner: { slug: 'sample_team', name: '글 소유 코로그' },
};

const apiResponse = (data: unknown) => Response.json({ status: 200, message: 'OK', data });
const readRss = () =>
	GET(new Request(toAbsoluteSiteUrl('/@sample/rss.xml')), { params: Promise.resolve({ slug: 'sample' }) });

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('블로그 RSS', () => {
	it('공개 글만 내보내고 채널에는 요청한 블로그의 이름과 링크를 사용한다', async () => {
		const privatePost = { ...publicPost, postId: 43, title: '비공개 글', visibility: 'PRIVATE' };
		const fetchMock = vi
			.fn<(request: Request, init: RequestInit) => Promise<Response>>()
			.mockResolvedValueOnce(apiResponse({ posts: [publicPost, privatePost] }))
			.mockResolvedValueOnce(apiResponse({ name: '샘플 & 블로그' }));
		vi.stubGlobal('fetch', fetchMock);

		const response = await readRss();
		const xml = await response.text();

		expect(response.status).toBe(200);
		expect(response.headers.get('Content-Type')).toBe('application/rss+xml; charset=utf-8');
		expect(response.headers.get('Cache-Control')).toBe('public, max-age=600, stale-while-revalidate=3600');
		expect(xml).toContain('<title>샘플 &amp; 블로그 | Rilog.</title>');
		expect(xml).toContain(`<link>${toAbsoluteSiteUrl('/@sample')}</link>`);
		expect(xml).toContain(
			`<atom:link href="${toAbsoluteSiteUrl('/@sample/rss.xml')}" rel="self" type="application/rss+xml" />`,
		);
		expect(xml).toContain('<title>&lt;공개 &amp; &quot;글&quot;&gt;</title>');
		expect(xml).toContain('<dc:creator>작성자 &amp; 동료</dc:creator>');
		expect(xml).toContain(`<link>${toAbsoluteSiteUrl('/@sample_team/posts/42')}</link>`);
		expect(xml).not.toContain('비공개 글');
		expect(xml).not.toContain('/posts/43');
		expect(
			fetchMock.mock.calls.map(([request, options]) => [
				request.method,
				request.url,
				request.credentials,
				request.headers.get('authorization'),
				options.next?.revalidate,
			]),
		).toEqual([
			['GET', postsUrl, 'omit', null, 600],
			['GET', profileUrl, 'omit', null, 600],
		]);
	});

	it('게시글이 없는 블로그에도 공개 프로필 이름으로 유효한 피드를 제공한다', async () => {
		vi.stubGlobal(
			'fetch',
			vi
				.fn()
				.mockResolvedValueOnce(apiResponse({ posts: [] }))
				.mockResolvedValueOnce(apiResponse({ name: '빈 블로그' })),
		);

		const response = await readRss();
		const xml = await response.text();

		expect(response.status).toBe(200);
		expect(xml).toContain('<title>빈 블로그 | Rilog.</title>');
		expect(xml).not.toContain('<item>');
	});

	it.each([400, 404])('글 API가 %i를 반환하면 찾을 수 없는 블로그로 응답한다', async (status) => {
		const report = vi.spyOn(apiErrorReporter, 'report').mockImplementation(() => undefined);
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })));

		expect((await readRss()).status).toBe(404);
		expect(report).not.toHaveBeenCalled();
	});

	it.each([
		{ label: '서버 오류', getResponse: () => new Response(null, { status: 500 }) },
		{ label: '손상된 JSON', getResponse: () => new Response('{') },
		{
			label: '공개 범위 누락',
			getResponse: () => apiResponse({ posts: [{ ...publicPost, visibility: undefined }] }),
		},
	])('글 API의 $label 상황에서는 503을 반환하고 요청 정보를 보고한다', async ({ getResponse }) => {
		const report = vi.spyOn(apiErrorReporter, 'report').mockImplementation(() => undefined);
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(getResponse()));

		expect((await readRss()).status).toBe(503);
		expect(report).toHaveBeenCalledTimes(1);
		const error = normalizeApiError(report.mock.calls[0]?.[0]);
		expect(getApiRequestDiagnostics(error.cause)).toEqual({
			method: 'GET',
			url: 'https://api.rilog.test/v1/blogs/sample/posts',
		});
	});

	it('프로필 이름이 없으면 503을 반환하고 프로필 요청 정보를 보고한다', async () => {
		const report = vi.spyOn(apiErrorReporter, 'report').mockImplementation(() => undefined);
		vi.stubGlobal(
			'fetch',
			vi
				.fn()
				.mockResolvedValueOnce(apiResponse({ posts: [publicPost] }))
				.mockResolvedValueOnce(apiResponse({ name: null })),
		);

		expect((await readRss()).status).toBe(503);
		expect(report).toHaveBeenCalledTimes(1);
		const error = normalizeApiError(report.mock.calls[0]?.[0]);
		expect(getApiRequestDiagnostics(error.cause)).toEqual({ method: 'GET', url: profileUrl });
	});
});
