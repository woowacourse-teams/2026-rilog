import { describe, expect, it, vi } from 'vitest';

import type { Block } from '@blocknote/core';

import { POST_THUMBNAIL_FALLBACK_URL } from '@/domains/post/lib/post-thumbnail';
import { getAnalyticsFailureStage } from '@/features/analytics/model/analytics-event';
import type { PublishPostCommand } from '@/features/post-write/model/post-publication';

import { buildPostUpdateRequest, buildPostWriteRequest } from './build-post-write-request';

const paragraph: Block = {
	id: 'paragraph',
	type: 'paragraph',
	props: { backgroundColor: 'default', textColor: 'default', textAlignment: 'left' },
	content: [],
	children: [],
};

const createCommand = (): PublishPostCommand => ({
	document: { title: '게시글 제목', blocks: [paragraph] },
	settings: {
		category: 'TECH',
		blog: { type: 'RILOG', slug: 'rilog' },
		chapterId: 12,
		representativeImage: null,
		representativeImageUrl: 'posts/existing.png',
	},
});

describe('buildPostWriteRequest', () => {
	it('빈 업로드 블록의 자식을 같은 위치에 보존하고 완료된 업로드는 유지한다', async () => {
		const command = createCommand();
		const child = { ...paragraph, id: 'nested-paragraph' };
		const pendingImage: Block = {
			id: 'pending-image',
			type: 'image',
			props: {
				backgroundColor: 'default',
				textAlignment: 'left',
				name: '',
				url: '',
				caption: '',
				showPreview: true,
				previewWidth: 512,
			},
			content: undefined,
			children: [child],
		};
		const uploadedFile: Block = {
			id: 'uploaded-file',
			type: 'file',
			props: { backgroundColor: 'default', name: '', url: 'https://example.com/file.pdf', caption: '' },
			content: undefined,
			children: [],
		};
		const pendingFile: Block = {
			id: 'pending-file',
			type: 'file',
			props: { backgroundColor: 'default', name: '', url: '  ', caption: '' },
			content: undefined,
			children: [],
		};
		command.document.blocks = [paragraph, pendingImage, uploadedFile, pendingFile];

		const request = await buildPostWriteRequest(command, vi.fn());

		expect(request.content).toEqual([paragraph, child, uploadedFile]);
		expect(command.document.blocks).toEqual([paragraph, pendingImage, uploadedFile, pendingFile]);
	});

	it('공통 Editor command를 게시글 API 요청으로 변환한다', async () => {
		const uploadRepresentativeImage = vi.fn();

		const request = await buildPostWriteRequest(createCommand(), uploadRepresentativeImage);

		expect(request).toEqual({
			slug: 'rilog',
			title: '게시글 제목',
			content: [paragraph],
			visibility: 'PUBLIC',
			thumbnailImageUrl: 'posts/existing.png',
			chapterId: 12,
		});
		expect(uploadRepresentativeImage).not.toHaveBeenCalled();
	});

	it('최초 발행 요청에는 카테고리를 보내지 않는다', async () => {
		const command = createCommand();
		command.settings.category = 'RETROSPECT';

		const request = await buildPostWriteRequest(command, vi.fn());

		expect(request).not.toHaveProperty('category');
		expect(request).not.toHaveProperty('categoryChanged');
	});

	it.each([
		[
			'초기값과 다른 카테고리를 고르면 변경으로 보낸다',
			'TECH',
			'RETROSPECT',
			{ category: 'RETROSPECT', categoryChanged: true },
		],
		['초기값과 같으면 유지로 보낸다', 'TECH', 'TECH', { categoryChanged: false }],
		['미분류 글에서 카테고리를 고르지 않으면 유지로 보낸다', null, null, { categoryChanged: false }],
		['미분류 글에서 카테고리를 고르면 변경으로 보낸다', null, 'DAILY', { category: 'DAILY', categoryChanged: true }],
	] as const)('수정 요청: %s', async (_, initialCategory, selectedCategory, expected) => {
		const command = createCommand();
		command.settings.category = selectedCategory;

		const request = await buildPostUpdateRequest(command, initialCategory, vi.fn());

		expect(request).toEqual({
			slug: 'rilog',
			title: '게시글 제목',
			content: [paragraph],
			visibility: 'PUBLIC',
			thumbnailImageUrl: 'posts/existing.png',
			chapterId: 12,
			...expected,
		});
	});

	it('선택한 대표 이미지를 업로드한 object key를 요청에 사용한다', async () => {
		const image = new File(['image'], 'cover.png', { type: 'image/png' });
		const command = createCommand();
		command.settings.representativeImage = image;
		const uploadRepresentativeImage = vi.fn().mockResolvedValue('posts/uploaded.png');

		const request = await buildPostWriteRequest(command, uploadRepresentativeImage);

		expect(uploadRepresentativeImage).toHaveBeenCalledWith(image);
		expect(request.thumbnailImageUrl).toBe('posts/uploaded.png');
	});

	it('대표 이미지를 제거하면 본문 이미지가 있어도 기본 썸네일을 요청에 사용한다', async () => {
		const command = createCommand();
		command.document.blocks = [
			{
				...paragraph,
				type: 'image',
				props: { ...paragraph.props, url: 'https://example.com/body.png' },
			} as unknown as Block,
		];
		command.settings.representativeImageUrl = POST_THUMBNAIL_FALLBACK_URL;

		const request = await buildPostWriteRequest(command, vi.fn());

		expect(request.thumbnailImageUrl).toBe(POST_THUMBNAIL_FALLBACK_URL);
	});

	it('대표 이미지 업로드 실패 단계를 보존한다', async () => {
		const command = createCommand();
		command.settings.representativeImage = new File(['image'], 'cover.png', { type: 'image/png' });
		const uploadError = new TypeError('이미지 업로드 실패');
		const uploadRepresentativeImage = vi.fn().mockRejectedValue(uploadError);

		const error = await buildPostWriteRequest(command, uploadRepresentativeImage).catch((cause: unknown) => cause);

		expect(error).toBe(uploadError);
		expect(getAnalyticsFailureStage(error)).toBe('representative_image_upload');
	});
});

describe('buildPostWriteRequest 미디어 저장 경계', () => {
	it('정상 썸네일로 바꿔도 본문 Base64가 남으면 요청 생성을 거부한다', async () => {
		const command = createCommand();
		command.document.blocks = [
			{
				...paragraph,
				type: 'image',
				props: { ...paragraph.props, url: 'data:image/heic;base64,private-image' },
			} as unknown as Block,
		];
		const upload = vi.fn();

		await expect(buildPostWriteRequest(command, upload)).rejects.toThrow('파일로 다시 업로드');
		expect(upload).not.toHaveBeenCalled();
	});
});

describe('buildPostWriteRequest 대표 이미지 경계', () => {
	it('본문에 Base64가 있으면 새 대표 이미지 업로드도 시작하지 않는다', async () => {
		const command = createCommand();
		command.document.blocks = [
			{
				...paragraph,
				type: 'image',
				props: { ...paragraph.props, url: 'data:image/png;base64,x' },
			} as unknown as Block,
		];
		command.settings.representativeImage = new File(['cover'], 'cover.png', { type: 'image/png' });
		const upload = vi.fn();
		await expect(buildPostWriteRequest(command, upload)).rejects.toThrow('파일로 다시 업로드');
		expect(upload).not.toHaveBeenCalled();
	});

	it.each(['data:image/png;base64,x', ' blob:preview '])(
		'최종 대표 이미지 %s가 임시 주소이면 요청을 거부한다',
		async (url) => {
			const command = createCommand();
			command.settings.representativeImageUrl = url;
			await expect(buildPostWriteRequest(command, vi.fn())).rejects.toThrow('파일로 다시 업로드');
		},
	);

	it('선택 파일의 미리보기가 blob이어도 업로드한 최종 URL을 사용한다', async () => {
		const command = createCommand();
		command.settings.representativeImageUrl = 'blob:preview';
		command.settings.representativeImage = new File(['cover'], 'cover.png', { type: 'image/png' });
		const result = await buildPostWriteRequest(command, vi.fn().mockResolvedValue('posts/cover.png'));
		expect(result.thumbnailImageUrl).toBe('posts/cover.png');
	});

	it('업로드 결과가 blob 주소이면 요청을 거부한다', async () => {
		const command = createCommand();
		command.settings.representativeImage = new File(['cover'], 'cover.png', { type: 'image/png' });
		await expect(buildPostWriteRequest(command, vi.fn().mockResolvedValue('blob:uploaded'))).rejects.toThrow(
			'파일로 다시 업로드',
		);
	});
});
