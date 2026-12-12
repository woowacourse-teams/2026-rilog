import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PostDetail } from '@/domains/post/model/post';
import { getPublicPostDetail, isPrivatePostReadError } from '@/features/post-detail/lib/get-public-post-detail';

import PostDetailPage from './page';

const { notFoundMock, permanentRedirectMock } = vi.hoisted(() => ({
	notFoundMock: vi.fn((): never => {
		throw new Error('NEXT_NOT_FOUND');
	}),
	permanentRedirectMock: vi.fn((): never => {
		throw new Error('NEXT_REDIRECT');
	}),
}));

vi.mock('next/navigation', () => ({
	notFound: notFoundMock,
	forbidden: () => {
		throw new Error('NEXT_FORBIDDEN');
	},
	permanentRedirect: permanentRedirectMock,
}));
vi.mock('@/features/post-detail/lib/get-public-post-detail');
vi.mock('@/widgets/post-detail/PostDetail', () => ({
	default: function MockPostDetail({ initialSelectionId }: { initialSelectionId: number | null }) {
		return (
			<div>
				게시글 상세
				<output aria-label="초기 selection ID">{initialSelectionId ?? '없음'}</output>
			</div>
		);
	},
}));

const POST_DETAIL: PostDetail = {
	id: 72,
	title: '게시글 제목',
	content: [],
	publishedAt: '2026-09-01T00:00:00+09:00',
	postType: 'STANDARD',
	description: null,
	source: null,
	thumbnailUrl: null,
	category: 'TECH',
	chapter: { id: 3, name: '프론트엔드', order: 1 },
	viewCount: 0,
	viewerPermissions: { canEdit: true, canDelete: true },
	author: {
		id: 1,
		nickname: '파라디',
		hasName: true,
		slug: 'jetproc',
		profileImageUrl: null,
		description: '기록하며 성장하는 개발자입니다.',
	},
	blog: {
		id: 1,
		type: 'RILOG',
		name: '파라디',
		slug: 'jetproc',
		profileImageUrl: null,
		owner: {
			id: 1,
			nickname: '파라디',
			slug: 'jetproc',
			profileImageUrl: null,
		},
	},
};

describe('PostDetailPage', () => {
	beforeEach(() => {
		notFoundMock.mockClear();
		permanentRedirectMock.mockClear();
		vi.mocked(getPublicPostDetail).mockReset();
		vi.mocked(isPrivatePostReadError).mockReturnValue(false);
		vi.mocked(getPublicPostDetail).mockResolvedValue(POST_DETAIL);
	});

	it('서버 HTML은 안전한 JSON-LD와 실제 작성자 원문 주소를 제공한다', async () => {
		const title = '</script><script>alert(1)</script>';
		vi.mocked(getPublicPostDetail).mockResolvedValue({ ...POST_DETAIL, title });
		const html = renderToStaticMarkup(
			await PostDetailPage({
				params: Promise.resolve({ slug: 'jetproc', postId: '72' }),
				searchParams: Promise.resolve({}),
			}),
		);
		const document = new DOMParser().parseFromString(html, 'text/html');
		const scripts = document.querySelectorAll('script');
		expect(scripts).toHaveLength(1);
		expect(scripts[0].type).toBe('application/ld+json');
		expect(JSON.parse(scripts[0].textContent ?? '')).toMatchObject({
			headline: title,
			url: 'https://www.rilog.kr/@jetproc/posts/72',
			author: { name: '파라디', url: 'https://www.rilog.kr/@jetproc' },
		});
	});

	it('공식 큐레이션은 출처 계약 확정 전 JSON-LD를 출력하지 않는다', async () => {
		vi.mocked(getPublicPostDetail).mockResolvedValue({ ...POST_DETAIL, postType: 'DAILY_HEADLINES' });
		const html = renderToStaticMarkup(
			await PostDetailPage({
				params: Promise.resolve({ slug: 'jetproc', postId: '72' }),
				searchParams: Promise.resolve({}),
			}),
		);
		expect(html).not.toContain('application/ld+json');
	});

	it('없는 글과 조회 실패에서는 HTML 출력을 반환하지 않는다', async () => {
		const props = { params: Promise.resolve({ slug: 'jetproc', postId: '72' }), searchParams: Promise.resolve({}) };
		vi.mocked(getPublicPostDetail).mockResolvedValue(null);
		await expect(PostDetailPage(props)).rejects.toThrow('NEXT_NOT_FOUND');
		vi.mocked(getPublicPostDetail).mockRejectedValue(new Error('upstream unavailable'));
		await expect(PostDetailPage(props)).rejects.toThrow('upstream unavailable');
	});

	it('비공개 글은 schema를 포함한 HTML을 반환하지 않는다', async () => {
		vi.mocked(getPublicPostDetail).mockRejectedValue(new Error('private post'));
		vi.mocked(isPrivatePostReadError).mockReturnValue(true);
		await expect(
			PostDetailPage({ params: Promise.resolve({ slug: 'jetproc', postId: '72' }), searchParams: Promise.resolve({}) }),
		).rejects.toThrow('NEXT_FORBIDDEN');
	});

	it('rewrite된 canonical 상세 경로는 다시 redirect하지 않는다', async () => {
		const page = await PostDetailPage({
			params: Promise.resolve({ slug: 'jetproc', postId: '72' }),
			searchParams: Promise.resolve({}),
		});

		render(page);

		expect(screen.getByText('게시글 상세')).toBeInTheDocument();
		expect(permanentRedirectMock).not.toHaveBeenCalled();
	});

	it('유효한 selection ID를 댓글 화면으로 전달하고 잘못된 ID는 무시한다', async () => {
		const params = Promise.resolve({ slug: 'jetproc', postId: '72' });
		render(await PostDetailPage({ params, searchParams: Promise.resolve({ selectionId: '27' }) }));
		expect(screen.getByRole('status', { name: '초기 selection ID' })).toHaveTextContent('27');

		render(await PostDetailPage({ params, searchParams: Promise.resolve({ selectionId: ['27', '28'] }) }));
		expect(screen.getAllByRole('status', { name: '초기 selection ID' })[1]).toHaveTextContent('없음');
	});

	it('게시글 소유자와 다른 slug는 canonical 상세 경로로 redirect한다', async () => {
		await expect(
			PostDetailPage({
				params: Promise.resolve({ slug: 'wrong_slug', postId: '72' }),
				searchParams: Promise.resolve({ selectionId: '27' }),
			}),
		).rejects.toThrow('NEXT_REDIRECT');

		expect(permanentRedirectMock).toHaveBeenCalledWith('/@jetproc/posts/72?selectionId=27');
	});

	it('하이픈이 포함된 기존 상세 경로는 query를 보존한 canonical 경로로 redirect한다', async () => {
		await expect(
			PostDetailPage({
				params: Promise.resolve({ slug: 'rilog-fe', postId: '72' }),
				searchParams: Promise.resolve({ from: 'feed' }),
			}),
		).rejects.toThrow('NEXT_REDIRECT');

		expect(permanentRedirectMock).toHaveBeenCalledWith('/@rilog_fe/posts/72?from=feed');
		expect(getPublicPostDetail).not.toHaveBeenCalled();
	});
});
