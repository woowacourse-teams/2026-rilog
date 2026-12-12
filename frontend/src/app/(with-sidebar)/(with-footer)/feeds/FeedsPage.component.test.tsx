import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type * as ReleaseNotesModule from '@/features/release-notes/model/release-notes';
import PostFeed from '@/widgets/post-feed/PostFeed';

import FeedsPage, { dynamic, generateMetadata } from './page';

vi.mock('next/navigation', () => ({
	useRouter: () => ({ replace: vi.fn() }),
	notFound: () => {
		throw new Error('NEXT_NOT_FOUND');
	},
}));

vi.mock('@/widgets/post-feed/PostFeed', () => ({
	default: vi.fn(() => (
		<section>
			<h1>Rilog</h1>
			<p>홈 피드 위젯</p>
		</section>
	)),
}));

vi.mock('@/features/release-notes/model/release-notes', async (importOriginal) => ({
	...(await importOriginal<typeof ReleaseNotesModule>()),
	RELEASE_NOTES: [{ id: 'test', title: '업데이트 안내', publishedAt: '2026-09-05', items: [] }],
}));

describe('FeedsPage', () => {
	it('두 번째 URL 페이지를 API의 시작 페이지 1로 전달한다', async () => {
		render(await FeedsPage({ searchParams: Promise.resolve({ page: '2' }) }));
		expect(vi.mocked(PostFeed).mock.calls.at(-1)?.[0]).toMatchObject({ initialPage: 1 });
		expect((await generateMetadata({ searchParams: Promise.resolve({ page: '2' }) })).alternates?.canonical).toBe(
			'/feeds?page=2',
		);
	});

	it('잘못된 페이지는 본문과 메타데이터에서 notFound로 처리한다', async () => {
		await expect(FeedsPage({ searchParams: Promise.resolve({ page: '0' }) })).rejects.toThrow('NEXT_NOT_FOUND');
		await expect(generateMetadata({ searchParams: Promise.resolve({ page: '0' }) })).rejects.toThrow('NEXT_NOT_FOUND');
	});

	it('최신 피드를 위해 동적으로 렌더링한다', () => {
		expect(dynamic).toBe('force-dynamic');
	});

	it('피드 경로에서 홈 피드 위젯을 조립한다', async () => {
		render(await FeedsPage({ searchParams: Promise.resolve({}) }));

		expect(screen.getByRole('heading', { name: 'Rilog' })).toBeInTheDocument();
		expect(screen.getByText('홈 피드 위젯')).toBeInTheDocument();
		expect(screen.getByRole('dialog', { name: '업데이트 안내' })).toBeVisible();
	});

	it.each([
		{ blogType: 'personal', category: 'tech', expectedBlogType: 'RILOG', expectedCategory: 'TECH' },
		{ blogType: 'colog', category: 'daily', expectedBlogType: 'COLOG', expectedCategory: 'DAILY' },
	])(
		'업데이트 안내와 함께 $blogType 피드 필터를 전달한다',
		async ({ blogType, category, expectedBlogType, expectedCategory }) => {
			render(await FeedsPage({ searchParams: Promise.resolve({ blogType, category }) }));

			expect(vi.mocked(PostFeed).mock.calls.at(-1)?.[0]).toEqual({
				filters: { blogType: expectedBlogType, category: expectedCategory },
				initialPage: 0,
			});
			expect(screen.getByRole('dialog', { name: '업데이트 안내' })).toBeVisible();
		},
	);

	it('인증 필요 notice가 있으면 사용자 안내 모달을 표시한다', async () => {
		render(await FeedsPage({ searchParams: Promise.resolve({ notice: 'auth-required' }) }));

		expect(screen.getByRole('alertdialog', { name: '로그인이 필요한 페이지입니다.' })).toBeInTheDocument();
		expect(screen.queryByRole('dialog', { name: '업데이트 안내' })).not.toBeInTheDocument();
	});
});
