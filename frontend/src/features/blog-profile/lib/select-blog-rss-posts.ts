import type { PostItemResponse } from '@/shared/api/blogs/types';
import { parseApiUtcDate } from '@/shared/utils/parse-api-utc-date';

export const selectBlogRssPosts = (posts: PostItemResponse[] | undefined): PostItemResponse[] | null => {
	if (!Array.isArray(posts)) return null;

	const publicPosts: PostItemResponse[] = [];
	for (const post of posts) {
		if (post?.visibility === 'PRIVATE') continue;
		if (
			post?.visibility !== 'PUBLIC' ||
			!Number.isInteger(post.postId) ||
			post.postId <= 0 ||
			typeof post.owner?.slug !== 'string' ||
			!post.owner.slug.trim() ||
			typeof post.publishedAt !== 'string' ||
			parseApiUtcDate(post.publishedAt) === null
		) {
			return null;
		}
		publicPosts.push(post);
	}

	return publicPosts;
};
