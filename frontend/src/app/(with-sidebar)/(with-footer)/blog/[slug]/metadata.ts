import type { Metadata } from 'next';

import type { BlogPublicProfile } from '@/domains/blog/model/blog';
import { createSocialMetadata, DEFAULT_OG_IMAGE, SITE_NAME } from '@/shared/seo/create-social-metadata';
import { withFeedAlternates } from '@/shared/seo/feed-alternates';
import { getImageUrl } from '@/shared/utils/get-image-url';

export const createBlogMetadata = (profile: BlogPublicProfile): Metadata => {
	const canonical = `/@${encodeURIComponent(profile.slug)}`;
	const description = profile.description?.trim() || `${profile.name}의 ${SITE_NAME} 블로그입니다.`;
	const image = getImageUrl(profile.type === 'COLOG' ? profile.coverImageUrl : null) || DEFAULT_OG_IMAGE;

	return {
		alternates: withFeedAlternates({ canonical }, { path: canonical, name: profile.name }),
		description,
		title: profile.name,
		...createSocialMetadata({ description, image, title: profile.name, type: 'website', url: canonical }),
	};
};
