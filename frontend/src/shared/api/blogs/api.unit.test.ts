import { afterEach, describe, expect, it, vi } from 'vitest';

import type { BlogProfileUpdateRequest, ChapterCreateRequest, ChapterRenameRequest } from './types';

import { normalizeApiError } from '@/shared/api/api-error';
import { getApiRequestDiagnostics } from '@/shared/api/request-diagnostics';

import {
	createBlogChapter,
	deleteBlogChapter,
	readBlogChapters,
	readBlogIndex,
	readBlogPublicProfile,
	readPublicBlogPosts,
	readPublicBlogChapterPosts,
	renameBlogChapter,
	updateBlogProfile,
} from './api';

vi.hoisted(() => {
	process.env.NEXT_PUBLIC_API_BASE_URL = 'https://api.rilog.test';
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('updateBlogProfile', () => {
	it('정규화한 slug와 요청 본문으로 블로그 프로필 수정 PATCH 요청을 보낸다', async () => {
		let capturedRequest: Request | undefined;
		let capturedBody: unknown;
		const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
			capturedRequest = input as Request;
			capturedBody = await capturedRequest.clone().json();
			return Response.json({ status: 200, message: '팀 프로필을 수정했습니다.' });
		});
		vi.stubGlobal('fetch', fetchMock);
		const request: BlogProfileUpdateRequest = {
			name: '리로그 팀',
			profileImageUrl: 'rilog/uploads/images/logo.png',
			coverImageUrl: null,
			introduction: '함께 기록하는 팀',
			serviceUrl: null,
			githubUrl: 'https://github.com/woowacourse-teams/2026-rilog',
		};

		await updateBlogProfile('@rilog/team', request);

		expect(capturedRequest?.method).toBe('PATCH');
		expect(capturedRequest?.url).toBe('https://api.rilog.test/v1/blogs/rilog%2Fteam/profiles');
		expect(capturedBody).toEqual(request);
	});
});

describe('readBlogPublicProfile', () => {
	it('블로그 slug를 경로로 전달하여 공개 프로필을 조회한다', async () => {
		const responseBody = {
			status: 200,
			message: '공개 프로필 조회에 성공했습니다.',
			data: {
				type: 'COLOG',
				id: 1,
				name: '리로그 팀',
				slug: 'rilog-team',
				introduction: '함께 쓰는 기술 블로그',
				profileImageUrl: 'https://example.com/profileImage.png',
				coverImageUrl: 'https://example.com/coverImage.png',
				serviceUrl: 'https://rilog.example.com',
				githubUrl: 'https://github.com/rilog',
			},
		};
		const fetchMock = vi.fn().mockResolvedValue(Response.json(responseBody));
		vi.stubGlobal('fetch', fetchMock);

		await expect(readBlogPublicProfile({ slug: 'rilog-team' })).resolves.toEqual(responseBody);

		const request = fetchMock.mock.calls[0]?.[0] as Request;
		expect(request.method).toBe('GET');
		expect(request.url).toBe('https://api.rilog.test/v1/blogs/rilog-team');
	});

	it('slug에 @ 접두사가 붙어 있으면 제거한 경로로 요청한다', async () => {
		const responseBody = {
			status: 200,
			message: '공개 프로필 조회에 성공했습니다.',
			data: null,
		};
		const fetchMock = vi.fn().mockResolvedValue(Response.json(responseBody));
		vi.stubGlobal('fetch', fetchMock);

		await readBlogPublicProfile({ slug: '@rilog-team' });

		const request = fetchMock.mock.calls[0]?.[0] as Request;
		expect(request.url).toBe('https://api.rilog.test/v1/blogs/rilog-team');
	});
});

describe('readPublicBlogPosts', () => {
	it('slug의 @ 접두사를 제거하고 pagination query와 함께 공개 글 목록을 조회한다', async () => {
		const responseBody = {
			status: 200,
			message: '공개 블로그 게시글 목록 조회에 성공했습니다.',
			data: {
				type: 'COLOG',
				posts: [
					{
						postId: 1,
						title: '코로그 기록',
						thumbnailImageUrl: null,
						category: 'IT',
						chapter: null,
						visibility: 'PUBLIC',
						publishedAt: '2026-09-08T00:00:00',
						author: { userId: 10, nickname: '리로', slug: 'riro', profileImageUrl: null },
						owner: {
							type: 'COLOG',
							blogId: 20,
							name: '리로그 팀',
							slug: 'rilog-team',
							profileImageUrl: null,
						},
					},
				],
				page: 2,
				size: 12,
				numberOfElements: 1,
				hasNext: false,
			},
		};
		const fetchMock = vi.fn().mockResolvedValue(Response.json(responseBody));
		vi.stubGlobal('fetch', fetchMock);

		await expect(
			readPublicBlogPosts({ slug: '@rilog-team', page: 2, size: 12, filter: { type: 'all' } }),
		).resolves.toEqual(responseBody);

		const request = fetchMock.mock.calls[0]?.[0] as Request;
		expect(request.method).toBe('GET');
		expect(request.url).toBe('https://api.rilog.test/v1/blogs/rilog-team/posts?page=2&size=12');
	});

	it.each([
		[
			{ type: 'chapterId', chapterId: 17 } as const,
			'https://api.rilog.test/v1/blogs/rilog-team/posts?page=0&size=12&chapterId=17',
		],
		[
			{ type: 'targetCologSlug', targetCologSlug: 'woowa-tech' } as const,
			'https://api.rilog.test/v1/blogs/rilog-team/posts?page=0&size=12&targetCologSlug=woowa-tech',
		],
	])('상호배타 필터 %o를 게시글 query에 직렬화한다', async (filter, expectedUrl) => {
		const fetchMock = vi.fn().mockResolvedValue(
			Response.json({
				status: 200,
				message: '공개 블로그 게시글 목록 조회에 성공했습니다.',
				data: { type: 'RILOG', posts: [], page: 0, size: 12, numberOfElements: 0, hasNext: false },
			}),
		);
		vi.stubGlobal('fetch', fetchMock);

		await readPublicBlogPosts({ slug: 'rilog-team', page: 0, size: 12, filter });

		const request = fetchMock.mock.calls[0]?.[0] as Request;
		expect(request.url).toBe(expectedUrl);
	});
});

describe('readBlogIndex', () => {
	it('신규 코로그 slug와 이미지 필드를 포함한 블로그 인덱스 fixture를 그대로 반환한다', async () => {
		const responseBody = {
			status: 200,
			message: '블로그 인덱스 조회에 성공했습니다.',
			data: {
				blogType: 'RILOG',
				totalCount: 8,
				chapterIndexes: [{ chapterId: 3, name: '회고', postCount: 5 }],
				cologIndexes: [
					{
						cologId: 7,
						slug: 'rilog-team',
						name: '리로그 팀',
						profileImageUrl: 'https://images.rilog.test/team.png',
						authoredPostCount: 3,
					},
				],
			},
		};
		const fetchMock = vi.fn().mockResolvedValue(Response.json(responseBody));
		vi.stubGlobal('fetch', fetchMock);

		await expect(readBlogIndex('@rilog-user')).resolves.toEqual(responseBody);

		const request = fetchMock.mock.calls[0]?.[0] as Request;
		expect(request.method).toBe('GET');
		expect(request.url).toBe('https://api.rilog.test/v1/blogs/rilog-user/index');
	});
});

describe('readBlogChapters', () => {
	it('slug의 @ 접두사를 제거하고 URL 경로를 인코딩해 챕터 목록을 조회한다', async () => {
		const responseBody = {
			status: 200,
			message: '챕터 목록을 조회했습니다.',
			data: [{ chapterId: 1, name: '프론트엔드', order: 0 }],
		};
		const fetchMock = vi.fn().mockResolvedValue(Response.json(responseBody));
		vi.stubGlobal('fetch', fetchMock);

		await expect(readBlogChapters('@rilog/team')).resolves.toEqual(responseBody);

		const request = fetchMock.mock.calls[0]?.[0] as Request;
		expect(request.method).toBe('GET');
		expect(request.url).toBe('https://api.rilog.test/v1/blogs/rilog%2Fteam/chapters');
	});
});

describe('createBlogChapter', () => {
	it('정규화한 slug와 요청 본문으로 챕터 생성 POST 요청을 보낸다', async () => {
		let capturedRequest: Request | undefined;
		let capturedBody: unknown;
		const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
			capturedRequest = input as Request;
			capturedBody = await capturedRequest.clone().json();
			return Response.json(
				{
					status: 201,
					message: '챕터를 생성했습니다.',
					data: { chapterId: 2, name: '백엔드', order: 1 },
				},
				{ status: 201 },
			);
		});
		vi.stubGlobal('fetch', fetchMock);
		const request: ChapterCreateRequest = { name: '백엔드' };

		await createBlogChapter('@rilog/team', request);

		expect(capturedRequest?.method).toBe('POST');
		expect(capturedRequest?.url).toBe('https://api.rilog.test/v1/blogs/rilog%2Fteam/chapters');
		expect(capturedBody).toEqual(request);
	});
});

describe('renameBlogChapter', () => {
	it('정규화한 slug, chapterId와 요청 본문으로 챕터 이름 변경 PATCH 요청을 보낸다', async () => {
		let capturedRequest: Request | undefined;
		let capturedBody: unknown;
		const fetchMock = vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
			capturedRequest = input as Request;
			capturedBody = await capturedRequest.clone().json();
			return Response.json({
				status: 200,
				message: '챕터 이름을 변경했습니다.',
				data: { chapterId: 2, name: '서버', order: 1 },
			});
		});
		vi.stubGlobal('fetch', fetchMock);
		const request: ChapterRenameRequest = { name: '서버' };

		await renameBlogChapter('@rilog/team', 2, request);

		expect(capturedRequest?.method).toBe('PATCH');
		expect(capturedRequest?.url).toBe('https://api.rilog.test/v1/blogs/rilog%2Fteam/chapters/2');
		expect(capturedBody).toEqual(request);
	});
});

describe('deleteBlogChapter', () => {
	it('정규화한 slug와 chapterId로 DELETE 요청을 보내고 204 Response를 반환한다', async () => {
		const response = new Response(null, { status: 204 });
		const fetchMock = vi.fn().mockResolvedValue(response);
		vi.stubGlobal('fetch', fetchMock);

		await expect(deleteBlogChapter('@rilog/team', 2)).resolves.toBe(response);

		const request = fetchMock.mock.calls[0]?.[0] as Request;
		expect(request.method).toBe('DELETE');
		expect(request.url).toBe('https://api.rilog.test/v1/blogs/rilog%2Fteam/chapters/2');
		expect(response.status).toBe(204);
	});
	it('삭제 요청이 실패하면 최종 Sentry 이벤트에서 챕터 삭제 작업을 식별한다', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 400 })));
		let captured: unknown;
		try {
			await deleteBlogChapter('@private', 2);
		} catch (error) {
			captured = error;
		}
		const normalized = normalizeApiError(captured);
		const diagnostics = getApiRequestDiagnostics(normalized.cause);
		expect(diagnostics).toEqual({ method: 'DELETE', url: 'https://api.rilog.test/v1/blogs/private/chapters/2' });
	});
});

describe('readPublicBlogChapterPosts', () => {
	it.each(['기술', '미분류'])(
		'정규화한 slug의 챕터 전용 경로에 pagination을 전달하고 %s 카테고리를 허용한다',
		async (category) => {
			const body = {
				status: 200,
				message: 'OK',
				data: {
					type: 'RILOG',
					posts: [
						{
							postId: 4,
							title: '시리즈 글',
							totalCommentsCount: 0,
							thumbnailImageUrl: null,
							category,
							chapter: { chapterId: 3, name: '시리즈', order: 0 },
							visibility: 'PUBLIC',
							publishedAt: '2026-11-01T00:00:00',
							author: { userId: 1, nickname: '작성자', slug: 'author', profileImageUrl: null },
							owner: { type: 'RILOG', blogId: 1, slug: 'author', name: '작성자', profileImageUrl: null },
						},
					],
					page: 0,
					size: 30,
					numberOfElements: 1,
					hasNext: false,
				},
			};
			const fetchMock = vi.fn().mockResolvedValue(Response.json(body));
			vi.stubGlobal('fetch', fetchMock);
			await expect(
				readPublicBlogChapterPosts({ slug: '@rilog/team', chapterId: 3, page: 0, size: 30 }),
			).resolves.toEqual(body);
			expect((fetchMock.mock.calls[0]?.[0] as Request).url).toBe(
				'https://api.rilog.test/v1/blogs/rilog%2Fteam/chapters/3/posts?page=0&size=30',
			);
		},
	);

	it.each([
		null,
		{ type: 'RILOG', posts: [{ postId: 4, title: null }], page: 0, size: 30, numberOfElements: 1, hasNext: false },
		{
			type: 'RILOG',
			posts: [
				{
					postId: 4,
					title: '알 수 없는 카테고리 글',
					totalCommentsCount: 0,
					thumbnailImageUrl: null,
					category: 'IT',
					chapter: null,
					visibility: 'PUBLIC',
					publishedAt: '2026-11-01T00:00:00',
					author: { userId: 1, nickname: '작성자', slug: 'author', profileImageUrl: null },
					owner: { type: 'RILOG', blogId: 1, slug: 'author', name: '작성자', profileImageUrl: null },
				},
			],
			page: 0,
			size: 30,
			numberOfElements: 1,
			hasNext: false,
		},
	])('손상된 챕터 응답 %j를 거절하고 요청 정보를 보존한다', async (data) => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ status: 200, message: 'OK', data })));
		let failure: unknown;
		try {
			await readPublicBlogChapterPosts({ slug: 'author', chapterId: 3, page: 0, size: 30 });
		} catch (error) {
			failure = error;
		}
		expect(failure).toMatchObject({ type: 'unknown', cause: { name: 'InvalidApiResponseError' } });
		expect(getApiRequestDiagnostics(normalizeApiError(failure).cause)).toMatchObject({
			method: 'GET',
			url: 'https://api.rilog.test/v1/blogs/author/chapters/3/posts',
		});
	});
});
