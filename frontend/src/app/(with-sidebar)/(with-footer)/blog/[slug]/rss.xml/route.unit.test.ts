// @vitest-environment jsdom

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
	totalCommentsCount: 0,
	thumbnailImageUrl: null,
	chapter: null,
	author: { userId: 1, nickname: '작성자 & 동료', slug: 'writer', profileImageUrl: null },
	owner: { type: 'COLOG', blogId: 2, slug: 'sample_team', name: '글 소유 코로그', profileImageUrl: null },
};

const apiResponse = (data: unknown) => Response.json({ status: 200, message: 'OK', data });
const postsResponse = (posts: unknown[]) =>
	apiResponse({ type: 'RILOG', posts, page: 0, size: 50, numberOfElements: posts.length, hasNext: false });
const profileResponse = (name: string | null = '샘플 & 블로그') =>
	apiResponse({
		type: 'RILOG',
		id: 3,
		name,
		slug: 'sample',
		introduction: null,
		profileImageUrl: null,
		coverImageUrl: null,
		serviceUrl: null,
		githubUrl: null,
	});

const mockApi = (getPosts = () => postsResponse([publicPost]), getProfile = () => profileResponse()) => {
	const fetchMock = vi.fn((request: Request) => {
		if (request.url === postsUrl) return Promise.resolve(getPosts());
		if (request.url === profileUrl) return Promise.resolve(getProfile());
		return Promise.reject(new Error(`Unexpected request: ${request.url}`));
	});
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
};

const readRss = () =>
	GET(new Request(toAbsoluteSiteUrl('/@sample/rss.xml')), { params: Promise.resolve({ slug: 'sample' }) });

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('블로그 RSS', () => {
	it('공개 글만 내보내고 채널에는 요청한 블로그의 이름과 링크를 사용한다', async () => {
		const privatePost = { ...publicPost, postId: 43, title: '비공개 글', visibility: 'PRIVATE' };
		const fetchMock = mockApi(() => postsResponse([publicPost, privatePost]));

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
			fetchMock.mock.calls.map(([request]) => [
				request.method,
				request.url,
				request.headers.get('authorization'),
				request.headers.get('cookie'),
			]),
		).toEqual([
			['GET', postsUrl, null, null],
			['GET', profileUrl, null, null],
		]);
	});

	it.each([
		{ label: 'title이 숫자', fields: { title: 42 } },
		{ label: 'category가 객체', fields: { category: {} } },
		{ label: 'author가 배열', fields: { author: [] } },
		{ label: 'author.nickname이 숫자', fields: { author: { nickname: 12 } } },
		{ label: 'author.name이 객체', fields: { author: { name: {} } } },
		{ label: 'owner가 null', fields: { owner: null } },
		{ label: 'owner가 빈 객체', fields: { owner: {} } },
		{ label: 'postId 누락', fields: { postId: undefined } },
		{ label: 'postId가 1&2', fields: { postId: '1&2' } },
		{ label: 'publishedAt이 invalid', fields: { publishedAt: 'invalid' } },
	])('공개 글의 $label 상황에서는 503을 반환하고 요청 정보를 보고한다', async ({ fields }) => {
		const report = vi.spyOn(apiErrorReporter, 'report').mockImplementation(() => undefined);
		mockApi(() => postsResponse([{ ...publicPost, ...fields }]));

		expect((await readRss()).status).toBe(503);
		expect(report).toHaveBeenCalledTimes(1);
		const error = normalizeApiError(report.mock.calls[0]?.[0]);
		expect(getApiRequestDiagnostics(error.cause)).toEqual({
			method: 'GET',
			url: 'https://api.rilog.test/v1/blogs/sample/posts',
		});
	});

	it.each(['미분류', '알 수 없는 분류'])('%s는 카테고리와 설명에 노출하지 않는다', async (category) => {
		mockApi(() => postsResponse([{ ...publicPost, category }]));

		const response = await readRss();
		const xml = await response.text();

		expect(response.status).toBe(200);
		expect(xml).not.toContain('<category>');
		expect(xml).not.toContain(category);
		expect(xml).not.toContain('의 글 ·');
	});

	it('제목과 카테고리, 작성자가 null이면 빈 제목과 기본 설명을 제공한다', async () => {
		mockApi(() => postsResponse([{ ...publicPost, title: null, category: null, author: null }]));

		const response = await readRss();
		const xml = await response.text();

		expect(response.status).toBe(200);
		expect(xml).toContain('<title></title>');
		expect(xml).not.toContain('<category>');
		expect(xml).toContain('<description>글</description>');
	});

	it('비공개 글의 RSS 필드가 잘못되어도 공개 글을 제공한다', async () => {
		const report = vi.spyOn(apiErrorReporter, 'report').mockImplementation(() => undefined);
		const privatePost = {
			...publicPost,
			visibility: 'PRIVATE',
			title: '비공개 글',
			category: {},
			author: { nickname: 12 },
			owner: null,
			postId: '1&2',
			publishedAt: 'invalid',
		};
		mockApi(() => postsResponse([privatePost, publicPost]));

		const response = await readRss();
		const xml = await response.text();

		expect(response.status).toBe(200);
		expect(xml).toContain(toAbsoluteSiteUrl('/@sample_team/posts/42'));
		expect(xml).not.toContain('비공개 글');
		expect(report).not.toHaveBeenCalled();
	});

	it('XML에서 허용하지 않는 문자가 블로그 이름에 있어도 파싱할 수 있는 RSS를 반환한다', async () => {
		mockApi(undefined, () => profileResponse('개발\u000B일지'));

		const response = await readRss();
		const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');

		expect(response.status).toBe(200);
		expect(xml.querySelector('channel > title')?.textContent).toBe('개발일지 | Rilog.');
	});

	it('게시글이 없는 블로그에도 공개 프로필 이름으로 유효한 피드를 제공한다', async () => {
		mockApi(
			() => postsResponse([]),
			() => profileResponse('빈 블로그'),
		);

		const response = await readRss();
		const xml = await response.text();

		expect(response.status).toBe(200);
		expect(xml).toContain('<title>빈 블로그 | Rilog.</title>');
		expect(xml).not.toContain('<item>');
	});

	it.each([
		{ source: '글', postsStatus: 400, profileStatus: 200 },
		{ source: '글', postsStatus: 404, profileStatus: 200 },
		{ source: '프로필', postsStatus: 200, profileStatus: 400 },
		{ source: '프로필', postsStatus: 200, profileStatus: 404 },
		{ source: '프로필', postsStatus: 500, profileStatus: 404 },
		{ source: '글', postsStatus: 404, profileStatus: 500 },
	])(
		'$source API가 400 또는 404를 반환하면 404로 응답한다 (글 $postsStatus, 프로필 $profileStatus)',
		async ({ postsStatus, profileStatus }) => {
			const report = vi.spyOn(apiErrorReporter, 'report').mockImplementation(() => undefined);
			mockApi(
				() => (postsStatus === 200 ? postsResponse([publicPost]) : new Response(null, { status: postsStatus })),
				() => (profileStatus === 200 ? profileResponse() : new Response(null, { status: profileStatus })),
			);

			expect((await readRss()).status).toBe(404);
			expect(report).not.toHaveBeenCalled();
		},
	);

	it.each([
		{ label: '서버 오류', getResponse: () => new Response(null, { status: 500 }) },
		{ label: '손상된 JSON', getResponse: () => new Response('{') },
		{ label: '데이터 누락', getResponse: () => apiResponse(undefined) },
		{ label: '데이터가 null', getResponse: () => apiResponse(null) },
		{
			label: '공개 범위 누락',
			getResponse: () => postsResponse([{ ...publicPost, visibility: undefined }]),
		},
	])('글 API의 $label 상황에서는 503을 반환하고 요청 정보를 보고한다', async ({ getResponse }) => {
		const report = vi.spyOn(apiErrorReporter, 'report').mockImplementation(() => undefined);
		mockApi(getResponse);

		expect((await readRss()).status).toBe(503);
		expect(report).toHaveBeenCalledTimes(1);
		const error = normalizeApiError(report.mock.calls[0]?.[0]);
		expect(getApiRequestDiagnostics(error.cause)).toEqual({
			method: 'GET',
			url: 'https://api.rilog.test/v1/blogs/sample/posts',
		});
	});

	it.each([
		{ label: '데이터 누락', getResponse: () => apiResponse(undefined) },
		{ label: '데이터가 null', getResponse: () => apiResponse(null) },
		{ label: '이름이 null', getResponse: () => profileResponse(null) },
		{ label: '이름에 공백만 있음', getResponse: () => profileResponse('   ') },
	])('프로필 API의 $label 상황에서는 503을 반환하고 요청 정보를 보고한다', async ({ getResponse }) => {
		const report = vi.spyOn(apiErrorReporter, 'report').mockImplementation(() => undefined);
		mockApi(undefined, getResponse);

		expect((await readRss()).status).toBe(503);
		expect(report).toHaveBeenCalledTimes(1);
		const error = normalizeApiError(report.mock.calls[0]?.[0]);
		expect(getApiRequestDiagnostics(error.cause)).toEqual({ method: 'GET', url: profileUrl });
	});
});
