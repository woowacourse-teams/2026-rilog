import { infiniteQueryOptions } from '@tanstack/react-query';

import type { NotificationFilter, NotificationListResponse } from '../../types';

import type { ApiResponse } from '@/shared/api/shared.types';

import { readNotifications } from '../../api';
import { notificationsQueryKeys } from '../keys';

export const NOTIFICATIONS_PAGE_SIZE = 20;

export interface NotificationListQueryOptions {
	filter?: NotificationFilter;
	size?: number;
}

export const notificationListQueryOptions = ({
	filter = 'ALL',
	size = NOTIFICATIONS_PAGE_SIZE,
}: NotificationListQueryOptions = {}) =>
	infiniteQueryOptions<ApiResponse<NotificationListResponse>>({
		queryKey: notificationsQueryKeys.list(filter, size),
		meta: { errorOperation: 'notification.list' },
		queryFn: ({ pageParam }) => readNotifications({ filter, page: Number(pageParam), size }),
		initialPageParam: 0,
		getNextPageParam: (lastPage) => {
			const page = lastPage.data?.page;
			return lastPage.data?.hasNext === true && typeof page === 'number' && Number.isSafeInteger(page)
				? page + 1
				: undefined;
		},
		staleTime: 0,
		// Keep loaded pages available for history scroll restoration, even after a long read.
		// AuthenticatedQueryCacheSubscriber clears these on logout/session changes.
		gcTime: Infinity,
		refetchOnMount: 'always',
		retry: false,
	});
