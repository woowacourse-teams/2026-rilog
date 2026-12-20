'use client';

import { onlineManager } from '@tanstack/react-query';

import ContentLoadFailureTracker from '@/features/analytics/ui/ContentLoadFailureTracker';
import { useAuth } from '@/features/auth/model/use-auth';
import { usePostWriteInitialData } from '@/features/post-write/hooks/use-post-write-initial-data';
import PostWriteAccessGuard from '@/features/post-write/ui/PostWriteAccessGuard';

import EditPostController from './EditPostController';

const loaderClassName = 'flex min-h-dvh items-center justify-center bg-background px-6 text-center';

interface EditPostLoaderProps {
	slug: string;
	postId: number;
}

export default function EditPostLoader({ slug, postId }: EditPostLoaderProps) {
	const { isInitialized, isAuthenticated } = useAuth();
	const initialDataQuery = usePostWriteInitialData({ slug, postId, isEnabled: true });

	if (!isInitialized || !isAuthenticated) {
		return <PostWriteAccessGuard>{null}</PostWriteAccessGuard>;
	}

	if (initialDataQuery.isPending) {
		return (
			<main className={loaderClassName}>
				<p className="text-body-3 text-text-secondary" role="status">
					게시글을 불러오고 있어요.
				</p>
			</main>
		);
	}

	if (initialDataQuery.data === undefined) {
		return (
			<main className={loaderClassName}>
				<ContentLoadFailureTracker surface="post_editor" loadPhase="edit_initial_data" error={initialDataQuery.error} />
				<p className="text-body-3 text-danger-text" role="alert">
					{/* TODO: 추가 피드백 필요(버튼 등) */}
					게시글을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
				</p>
			</main>
		);
	}

	return (
		<PostWriteAccessGuard authorId={initialDataQuery.data.authorId}>
			<EditPostController
				key={postId}
				postId={postId}
				refreshCategory={async () => {
					if (!onlineManager.isOnline() || !navigator.onLine) return undefined;

					// 재연결까지 대기하는 쿼리와 별개로 수정 설정은 기존 분류로 열 수 있어야 한다.
					let unsubscribe: (() => void) | undefined;
					const offline = new Promise<undefined>((resolve) => {
						unsubscribe = onlineManager.subscribe((online) => {
							if (!online) resolve(undefined);
						});
					});
					try {
						const result = await Promise.race([initialDataQuery.refetch(), offline]);
						if (!result || result.isError || result.error) return undefined;
						return result.data?.settings.category;
					} finally {
						unsubscribe?.();
					}
				}}
				initialDocument={initialDataQuery.data.document}
				initialPublicationSettings={initialDataQuery.data.settings}
			/>
		</PostWriteAccessGuard>
	);
}
