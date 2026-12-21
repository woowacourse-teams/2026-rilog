import { POST_THUMBNAIL_FALLBACK_URL } from '@/domains/post/lib/post-thumbnail';
import { removeEmptyUploadBlocks } from '@/domains/post/lib/remove-empty-upload-blocks';
import type { PostCategory } from '@/domains/post/model/post';
import { withAnalyticsFailureStage } from '@/features/analytics/model/analytics-event';
import type { PublishPostCommand } from '@/features/post-write/model/post-publication';
import type { PostWriteRequest } from '@/shared/api/posts/types';

import { findFirstBodyImageUrl } from './resolve-representative-image';
import { validatePostMedia, validatePostMediaUrl } from './validate-post-media';

type UploadRepresentativeImage = (file: File) => Promise<string>;

export const buildPostWriteRequest = async (
	{ document, settings }: PublishPostCommand,
	uploadRepresentativeImage: UploadRepresentativeImage,
): Promise<PostWriteRequest> => {
	if (settings.blog === null) {
		throw new Error('Colog를 선택해 주세요.');
	}
	const content = removeEmptyUploadBlocks(document.blocks);

	validatePostMedia(document.blocks);

	let thumbnailImageUrl =
		settings.representativeImageUrl ?? findFirstBodyImageUrl(content) ?? POST_THUMBNAIL_FALLBACK_URL;
	if (settings.representativeImage !== null) {
		try {
			thumbnailImageUrl = await uploadRepresentativeImage(settings.representativeImage);
		} catch (error) {
			throw withAnalyticsFailureStage(error, 'representative_image_upload');
		}
	}

	validatePostMediaUrl(thumbnailImageUrl);

	return {
		slug: settings.blog.slug,
		title: document.title,
		content,
		// TODO: 공개 범위 선택 UI가 추가되면 사용자 선택값으로 교체한다.
		visibility: 'PUBLIC',
		thumbnailImageUrl,
		chapterId: settings.chapterId,
	};
};

// 수정 요청은 초기값 대비 카테고리 변경 여부를 함께 보낸다. 최초 분류가 끝나기 전에는 카테고리 변경을 요청하지 않는다.
export const buildPostUpdateRequest = async (
	command: PublishPostCommand,
	initialCategory: PostCategory | null,
	uploadRepresentativeImage: UploadRepresentativeImage,
): Promise<PostWriteRequest> => {
	const request = await buildPostWriteRequest(command, uploadRepresentativeImage);
	const { category } = command.settings;
	const categoryChanged = initialCategory !== null && category !== null && category !== initialCategory;

	return categoryChanged ? { ...request, category, categoryChanged } : { ...request, categoryChanged };
};
