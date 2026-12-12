import type { PostDetail } from '@/domains/post/model/post';
import { buildBlogHomePath, buildPostDetailPath } from '@/shared/routes/app-routes';
import { toAbsoluteSiteUrl } from '@/shared/seo/site-url';
import { getImageUrl } from '@/shared/utils/get-image-url';
import { parseImageSizeHash } from '@/shared/utils/image-size-hash';

export const createPostStructuredData = (post: PostDetail) => {
	if (post.postType !== 'STANDARD') return null;

	const url = toAbsoluteSiteUrl(buildPostDetailPath(post.blog.slug, String(post.id)));
	const image = post.thumbnailUrl ? getImageUrl(parseImageSizeHash(post.thumbnailUrl)?.url ?? post.thumbnailUrl) : null;

	// 날짜의 UTC/KST 저장 계약과 publisher의 책임 주체는 확인 후 연결한다.
	return {
		'@context': 'https://schema.org',
		'@type': 'BlogPosting',
		'@id': `${url}#article`,
		url,
		mainEntityOfPage: url,
		headline: post.title,
		...(image ? { image } : {}),
		...(post.author.nickname && post.author.nickname !== '알 수 없음'
			? {
					author: {
						'@type': 'Person',
						name: post.author.nickname,
						url: toAbsoluteSiteUrl(buildBlogHomePath(post.author.slug)),
					},
				}
			: {}),
		isPartOf: { '@type': 'Blog', name: post.blog.name, url: toAbsoluteSiteUrl(buildBlogHomePath(post.blog.slug)) },
	};
};
