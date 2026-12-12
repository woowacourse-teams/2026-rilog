import type { FeedSearchParams } from './feed-filter';

import type { FullFeedPostsFilters } from '@/shared/api/feeds/types';
import { APP_ROUTES } from '@/shared/routes/app-routes';

type PageSearchParams = FeedSearchParams | Pick<URLSearchParams, 'getAll'>;

const isSearchParamsReader = (searchParams: PageSearchParams): searchParams is Pick<URLSearchParams, 'getAll'> =>
	typeof searchParams.getAll === 'function';

export const parseFeedPage = (searchParams: PageSearchParams): number | null => {
	const raw = isSearchParamsReader(searchParams) ? searchParams.getAll('page') : searchParams.page;
	const values = raw === undefined ? [] : typeof raw === 'string' ? [raw] : raw;
	if (values.length === 0) return 1;
	if (values.length !== 1 || !/^[1-9]\d*$/.test(values[0])) return null;

	const page = Number(values[0]);
	return Number.isSafeInteger(page) && page <= 2_147_483_647 ? page : null;
};

export const buildFeedPageHref = (filters: FullFeedPostsFilters, page: number): string => {
	const query = new URLSearchParams();
	if (filters.order === 'latest') query.set('order', 'latest');
	if (filters.blogType !== undefined) query.set('blogType', filters.blogType === 'RILOG' ? 'personal' : 'colog');
	if (filters.category !== undefined) query.set('category', filters.category.toLowerCase());
	if (page > 1) query.set('page', String(page));

	const search = query.toString();
	return search ? `${APP_ROUTES.feeds}?${search}` : APP_ROUTES.feeds;
};
