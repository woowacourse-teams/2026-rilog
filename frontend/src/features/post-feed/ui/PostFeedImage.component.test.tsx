import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import PostFeedImage from './PostFeedImage';

describe('PostFeedImage', () => {
	it('우선 이미지도 압축본·원본 실패 후 fallback을 표시하고 새 src의 압축본으로 복구한다', () => {
		const firstSrc = 'https://cdn.rilog.test/images/raw/first/original.png';
		const nextSrc = 'https://cdn.rilog.test/images/raw/next/original.png';
		const view = render(<PostFeedImage src={firstSrc} alt="게시글 썸네일" priority />);
		const image = screen.getByRole('img', { name: '게시글 썸네일' });

		expect(image).toHaveAttribute('loading', 'eager');
		expect(image).toHaveAttribute('fetchpriority', 'high');
		expect(image).toHaveAttribute('srcset');
		fireEvent.error(image);
		expect(image).toHaveAttribute('src', firstSrc);
		expect(image).not.toHaveAttribute('srcset');
		fireEvent.error(image);
		expect(image).toHaveAttribute('src', '/brand/logo.svg');
		expect(image).toHaveAttribute('loading', 'eager');

		view.rerender(<PostFeedImage src={nextSrc} alt="게시글 썸네일" priority={false} />);
		expect(image).toHaveAttribute('src', nextSrc);
		expect(image).toHaveAttribute('srcset');
		expect(image).toHaveAttribute('loading', 'lazy');
		expect(image).toHaveAttribute('fetchpriority', 'auto');
	});

	it('크기 해시는 피드 이미지 URL에 노출하지 않는다', () => {
		render(
			<PostFeedImage src="https://images.rilog.test/post.png#1200x800" alt="게시글 썸네일" width={640} height={360} />,
		);

		const src = screen.getByRole('img', { name: '게시글 썸네일' }).getAttribute('src') ?? '';
		expect(decodeURIComponent(src)).toContain('https://images.rilog.test/post.png');
		expect(decodeURIComponent(src)).not.toContain('#1200x800');
	});
	it('원본 이미지가 실패하면 전달받은 fallback으로 교체한다', () => {
		render(
			<PostFeedImage
				src="https://images.rilog.test/post.png"
				fallbackSrc="/images/thumbnail-fallback.svg"
				alt="게시글 썸네일"
				width={640}
				height={360}
			/>,
		);
		const image = screen.getByRole('img', { name: '게시글 썸네일' });

		fireEvent.error(image);

		expect(image).toHaveAttribute('src', expect.stringContaining('thumbnail-fallback.svg'));
	});

	it('원본 주소가 없으면 처음부터 fallback을 표시한다', () => {
		render(<PostFeedImage src={null} alt="게시글 썸네일" width={640} height={360} />);

		expect(screen.getByRole('img', { name: '게시글 썸네일' })).toHaveAttribute(
			'src',
			expect.stringContaining('logo.svg'),
		);
	});
});
