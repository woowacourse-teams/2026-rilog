import { describe, expect, it } from 'vitest';

import { createPostDetailResponseFixture } from '@/test/fixtures/post-detail';

import { createPostStructuredData } from './create-post-structured-data';
import { mapPostDetailResponse } from './map-post-detail-response';

describe('게시글 출처 정보', () => {
	it('팀 게시 공간과 실제 작성자를 구분하고 미확인 날짜와 publisher는 생략한다', () => {
		const post = mapPostDetailResponse(createPostDetailResponseFixture(), 42);
		post.blog = {
			type: 'COLOG',
			id: 2,
			name: '팀',
			slug: 'team',
			profileImageUrl: null,
			coverImageUrl: null,
			description: '',
		};
		post.author.slug = 'writer';
		const data = createPostStructuredData(post);
		expect(data).toMatchObject({
			'@type': 'BlogPosting',
			url: 'https://www.rilog.kr/@team/posts/42',
			author: { '@type': 'Person', url: 'https://www.rilog.kr/@writer' },
			isPartOf: { '@type': 'Blog', url: 'https://www.rilog.kr/@team' },
		});
		expect(data).not.toHaveProperty('datePublished');
		expect(data).not.toHaveProperty('dateModified');
		expect(data).not.toHaveProperty('publisher');
	});
	it('알 수 없는 작성자와 없는 이미지는 schema에서 생략한다', () => {
		const response = createPostDetailResponseFixture({
			author: { userId: 1, slug: 'author', profileImageUrl: null },
		});
		const post = mapPostDetailResponse(response, 42);
		const data = createPostStructuredData(post);
		expect(post.author.nickname).toBe('알 수 없음');
		expect(data).not.toHaveProperty('author');
		expect(data).not.toHaveProperty('image');
	});
	it('실제 닉네임이 화면의 대체 문구와 같아도 schema에 작성자를 포함한다', () => {
		const response = createPostDetailResponseFixture({
			author: { userId: 1, slug: 'author', nickname: '알 수 없음', profileImageUrl: null },
		});
		const post = mapPostDetailResponse(response, 42);
		expect(createPostStructuredData(post)?.author).toEqual({
			'@type': 'Person',
			name: '알 수 없음',
			url: 'https://www.rilog.kr/@author',
		});
	});
	it('이미지 크기 해시는 이미지 URL에서 제거한다', () => {
		const post = mapPostDetailResponse(createPostDetailResponseFixture(), 42);
		post.thumbnailUrl = 'https://images.rilog.test/photo.png#1200x630';
		expect(createPostStructuredData(post)?.image).toBe('https://images.rilog.test/photo.png');
	});
	it.each(['DAILY_HEADLINES', 'ENTERPRISE_SPOTLIGHT', 'PERSONAL_SPOTLIGHT'] as const)(
		'%s는 원저자 계약 확인 전 schema를 생성하지 않는다',
		(postType) => {
			const post = mapPostDetailResponse(createPostDetailResponseFixture({ postType }), 42);
			expect(createPostStructuredData(post)).toBeNull();
		},
	);
});
