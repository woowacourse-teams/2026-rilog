import type {
	TheRilogAttribution,
	TheRilogNavigationType,
	AboutPageAcquisitionSource,
	AboutPageEntrySource,
	AboutPageLinkTarget,
	AnalyticsErrorProperties,
	BlogProfileEntrySource,
	BlockCountBucket,
	CologCreationEntrySource,
	CologMemberInvitationEntrySource,
	ContentLoadPhase,
	ContentLoadSurface,
	EditingTimeBucket,
	EditorEntrySource,
	FeedCategory,
	FeedScope,
	ImageSource,
	InlineCommentEntrySource,
	InlineCommentCreateEntrySource,
	InlineCommentType,
	LoginEntrySurface,
	PostNavigationClickPart,
	PostNavigationSurface,
	PostNavigationTargetType,
	PostDocumentState,
	PostEntrySource,
	PublishFailureStage,
	ReleaseNoteCloseMethod,
	ReleaseNoteLinkTarget,
	ScrollDepthBucket,
} from './analytics-event';

import type { BlogType } from '@/domains/blog/model/blog';
import type { Notification } from '@/domains/notification/model/notification';
import type { PostCategory } from '@/domains/post/model/post';
import { captureAnalyticsEvent } from '@/shared/analytics/posthog';

export type CologProfileChangedField = 'name' | 'logo' | 'cover_image' | 'introduction' | 'service_url' | 'github_url';

export type { BlogProfileEntrySource, EditorEntrySource, PostEntrySource } from './analytics-event';

const notificationProperties = (notification: Notification) => ({
	notification_id: notification.id,
	notification_type: notification.type,
	notification_state: notification.state,
	post_id: notification.post.id,
	selection_id: notification.type === 'SELECTION_COMMENT' ? notification.anchor.id : null,
	created_at: notification.createdAt,
	was_unread: !notification.isRead,
});

// 카테고리가 없는(미분류) 글도 이벤트 속성이 비지 않도록 UNCATEGORIZED로 기록한다.
const toAnalyticsPostCategory = (category: PostCategory | null) => category ?? 'UNCATEGORIZED';

const theRilogAttributionProperties = (attribution?: TheRilogAttribution) =>
	attribution === undefined
		? {}
		: {
				the_rilog_visit_id: attribution.theRilogVisitId,
				the_rilog_click_id: attribution.theRilogClickId,
				content_type: attribution.contentType,
				position: attribution.position,
				...(attribution.headlineId === undefined ? {} : { headline_id: attribution.headlineId }),
			};

export const analytics = {
	theRilogViewed: ({ theRilogVisitId }: { theRilogVisitId: string }) =>
		captureAnalyticsEvent('the rilog viewed', { the_rilog_visit_id: theRilogVisitId }),
	theRilogContentClicked: ({
		postId,
		navigationType,
		...attribution
	}: TheRilogAttribution & { postId: number; navigationType: TheRilogNavigationType }) => {
		const names = {
			headline: 'the rilog headline clicked',
			enterprise: 'the rilog enterprise clicked',
			personal: 'the rilog personal clicked',
		} as const;
		return captureAnalyticsEvent(names[attribution.contentType], {
			...theRilogAttributionProperties(attribution),
			post_id: postId,
			navigation_type: navigationType,
		});
	},
	theRilogEngagementUpdated: (
		{ theRilogVisitId, engagementSeconds }: { theRilogVisitId: string; engagementSeconds: number },
		useBeacon = false,
	) => {
		const properties = { the_rilog_visit_id: theRilogVisitId, engagement_seconds: engagementSeconds };
		return useBeacon
			? captureAnalyticsEvent('the rilog engagement updated', properties, { transport: 'sendBeacon' })
			: captureAnalyticsEvent('the rilog engagement updated', properties);
	},
	notificationInboxEntered: () => captureAnalyticsEvent('notification inbox entered'),
	notificationItemOpened: ({ notification }: { notification: Notification }) =>
		captureAnalyticsEvent('notification item opened', notificationProperties(notification)),
	notificationReadButtonClicked: ({ notification }: { notification: Notification }) =>
		captureAnalyticsEvent('notification read button clicked', notificationProperties(notification)),
	notificationAllReadClicked: () => captureAnalyticsEvent('notification all read clicked'),
	aboutPageViewed: ({ acquisitionSource }: { acquisitionSource: AboutPageAcquisitionSource }) =>
		captureAnalyticsEvent('about page viewed', { acquisition_source: acquisitionSource }),
	aboutPageEntryClicked: ({ entrySource }: { entrySource: AboutPageEntrySource }) =>
		captureAnalyticsEvent('about page entry clicked', { entry_source: entrySource }),
	aboutPageLinkClicked: ({ linkTarget }: { linkTarget: AboutPageLinkTarget }) =>
		captureAnalyticsEvent('about page link clicked', { link_target: linkTarget }),
	releaseNoteViewed: ({ releaseNoteId }: { releaseNoteId: string }) =>
		captureAnalyticsEvent('release note viewed', { release_note_id: releaseNoteId }),
	releaseNoteClosed: ({ releaseNoteId, closeMethod }: { releaseNoteId: string; closeMethod: ReleaseNoteCloseMethod }) =>
		captureAnalyticsEvent('release note closed', {
			release_note_id: releaseNoteId,
			close_method: closeMethod,
		}),
	releaseNoteBackdropClicked: ({ releaseNoteId }: { releaseNoteId: string }) =>
		captureAnalyticsEvent('release note backdrop clicked', { release_note_id: releaseNoteId }),
	releaseNoteLinkClicked: ({
		releaseNoteId,
		linkTarget,
	}: {
		releaseNoteId: string;
		linkTarget: ReleaseNoteLinkTarget;
	}) =>
		captureAnalyticsEvent('release note link clicked', {
			release_note_id: releaseNoteId,
			link_target: linkTarget,
		}),
	sidebarFeedFilterClicked: ({ feedScope }: { feedScope: FeedScope }) =>
		captureAnalyticsEvent('sidebar feed filter clicked', { feed_scope: feedScope }),
	feedViewed: ({ feedScope, category }: { feedScope: FeedScope; category: FeedCategory }) =>
		captureAnalyticsEvent('feed viewed', { feed_scope: feedScope, category }),
	feedCategoryFilterClicked: ({ category }: { category: FeedCategory }) =>
		captureAnalyticsEvent('feed category filter clicked', { category }),
	githubLoginStarted: ({ entrySurface, redirectTarget }: { entrySurface: LoginEntrySurface; redirectTarget: string }) =>
		captureAnalyticsEvent('github login started', { entry_surface: entrySurface, redirect_target: redirectTarget }),
	githubLoginCompleted: ({ userType }: { userType: 'new' | 'returning' }) =>
		captureAnalyticsEvent('github login completed', { user_type: userType }),
	githubLoginFailed: ({ failureStage, errorCode }: { failureStage: string; errorCode: string }) =>
		captureAnalyticsEvent('github login failed', { failure_stage: failureStage, error_code: errorCode }),
	signUpStarted: () => captureAnalyticsEvent('sign up started', { entry_source: 'github_oauth' }),
	signUpCompleted: ({
		hasProfileImage,
		hasIntroduction,
		hasServiceUrl,
		hasGithubUrl,
	}: {
		hasProfileImage: boolean;
		hasIntroduction: boolean;
		hasServiceUrl: boolean;
		hasGithubUrl: boolean;
	}) =>
		captureAnalyticsEvent('sign up completed', {
			has_profile_image: hasProfileImage,
			has_introduction: hasIntroduction,
			has_service_url: hasServiceUrl,
			has_github_url: hasGithubUrl,
		}),
	signUpFailed: ({ failureStage, errorCode }: { failureStage: string; errorCode: string }) =>
		captureAnalyticsEvent('sign up failed', { failure_stage: failureStage, error_code: errorCode }),
	postDetailViewed: ({
		postId,
		ownerType,
		category,
		entrySource,
		feedPosition,
		theRilog,
	}: {
		postId: number;
		ownerType: BlogType;
		category: PostCategory | null;
		entrySource: PostEntrySource;
		feedPosition: number | null;
		theRilog?: TheRilogAttribution;
	}) =>
		captureAnalyticsEvent('post detail viewed', {
			post_id: postId,
			owner_type: ownerType,
			category: toAnalyticsPostCategory(category),
			entry_source: entrySource,
			feed_position: feedPosition,
			...theRilogAttributionProperties(theRilog),
		}),
	postReadEngaged: ({
		postId,
		engagementSeconds,
		scrollDepthBucket,
	}: {
		postId: number;
		engagementSeconds: number;
		scrollDepthBucket: ScrollDepthBucket;
	}) =>
		captureAnalyticsEvent('post read engaged', {
			post_id: postId,
			engagement_seconds: engagementSeconds,
			scroll_depth_bucket: scrollDepthBucket,
		}),
	postReadingProgress: (
		{
			postId,
			readingVisitId,
			engagementSeconds,
			hasReached50Percent,
			theRilog,
		}: {
			postId: number;
			readingVisitId: string;
			engagementSeconds: number;
			hasReached50Percent: boolean;
			theRilog?: TheRilogAttribution;
		},
		useBeacon: boolean = false,
	) => {
		const properties = {
			post_id: postId,
			reading_visit_id: readingVisitId,
			engagement_seconds: engagementSeconds,
			has_reached_50_percent: hasReached50Percent,
			read_tracking_version: 2,
			...(theRilog === undefined ? {} : { entry_source: 'the_rilog', ...theRilogAttributionProperties(theRilog) }),
		};
		return useBeacon
			? captureAnalyticsEvent('post reading progress', properties, { transport: 'sendBeacon' })
			: captureAnalyticsEvent('post reading progress', properties);
	},
	inlineCommentEntryClicked: ({ postId, entrySource }: { postId: number; entrySource: InlineCommentEntrySource }) =>
		captureAnalyticsEvent('inline comment entry clicked', { post_id: postId, entry_source: entrySource }),
	inlineCommentSelectionReplyClicked: ({ postId }: { postId: number }) =>
		captureAnalyticsEvent('inline comment selection reply clicked', { post_id: postId }),
	inlineCommentCreated: ({
		postId,
		entrySource,
		commentType,
	}: {
		postId: number;
		entrySource: InlineCommentCreateEntrySource;
		commentType: InlineCommentType;
	}) =>
		captureAnalyticsEvent('inline comment created', {
			post_id: postId,
			entry_source: entrySource,
			comment_type: commentType,
		}),
	inlineCommentUpdated: ({ postId }: { postId: number }) =>
		captureAnalyticsEvent('inline comment updated', { post_id: postId }),
	inlineCommentDeleted: ({ postId }: { postId: number }) =>
		captureAnalyticsEvent('inline comment deleted', { post_id: postId }),
	inlineCommentAnchorNavigationClicked: ({
		postId,
		anchorState,
	}: {
		postId: number;
		anchorState: 'ACTIVE' | 'OUTDATED';
	}) =>
		captureAnalyticsEvent('inline comment anchor navigation clicked', {
			post_id: postId,
			anchor_state: anchorState,
		}),
	inlineCommentThreadToggled: ({
		postId,
		anchorState,
		isOpen,
	}: {
		postId: number;
		anchorState: 'ACTIVE' | 'OUTDATED';
		isOpen: boolean;
	}) =>
		captureAnalyticsEvent('inline comment thread toggled', {
			post_id: postId,
			anchor_state: anchorState,
			is_open: isOpen,
		}),
	postNavigationAvailable: ({
		navigationVisitId,
		postId,
		ownerType,
		chapterId,
		surface,
	}: {
		navigationVisitId: string;
		postId: number;
		ownerType: BlogType;
		chapterId: number;
		surface: PostNavigationSurface;
	}) =>
		captureAnalyticsEvent('post navigation available', {
			navigation_visit_id: navigationVisitId,
			post_id: postId,
			owner_type: ownerType,
			chapter_id: chapterId,
			surface,
		}),
	postNavigationClicked: ({
		navigationVisitId,
		postId,
		ownerType,
		chapterId,
		surface,
		targetType,
		targetPostId,
		position,
		clickPart,
	}: {
		navigationVisitId: string;
		postId: number;
		ownerType: BlogType;
		chapterId: number;
		surface: PostNavigationSurface;
		targetType: PostNavigationTargetType;
		targetPostId: number | null;
		position: number;
		clickPart: PostNavigationClickPart;
	}) =>
		captureAnalyticsEvent('post navigation clicked', {
			navigation_visit_id: navigationVisitId,
			post_id: postId,
			owner_type: ownerType,
			chapter_id: chapterId,
			surface,
			target_type: targetType,
			target_post_id: targetPostId,
			position,
			click_part: clickPart,
		}),
	postSeriesExpanded: ({
		navigationVisitId,
		postId,
		ownerType,
		chapterId,
	}: {
		navigationVisitId: string;
		postId: number;
		ownerType: BlogType;
		chapterId: number;
	}) =>
		captureAnalyticsEvent('post series expanded', {
			navigation_visit_id: navigationVisitId,
			post_id: postId,
			owner_type: ownerType,
			chapter_id: chapterId,
			surface: 'series',
		}),
	postEditorOpened: ({
		entrySource,
		availableBlogCount,
	}: {
		entrySource: EditorEntrySource;
		availableBlogCount: number | null;
	}) =>
		captureAnalyticsEvent('post editor opened', {
			entry_source: entrySource,
			available_blog_count: availableBlogCount,
		}),
	postEditorUnavailableViewed: () =>
		captureAnalyticsEvent('post editor unavailable viewed', { reason: 'mobile_device' }),
	postPublishSettingsOpened: () => captureAnalyticsEvent('post publish settings opened', { validation_state: 'valid' }),
	postPublishValidationFailed: ({ invalidFields }: { invalidFields: string[] }) =>
		captureAnalyticsEvent('post publish validation failed', { invalid_fields: invalidFields }),
	postPublishStarted: ({
		ownerType,
		category,
		imageSource,
	}: {
		ownerType: BlogType;
		category: PostCategory | null;
		imageSource: ImageSource;
	}) =>
		captureAnalyticsEvent('post publish started', {
			owner_type: ownerType,
			category: toAnalyticsPostCategory(category),
			image_source: imageSource,
		}),
	postPublished: ({
		postId,
		ownerType,
		category,
		cologId,
		imageSource,
		blockCountBucket,
	}: {
		postId: string;
		ownerType: BlogType;
		category: PostCategory | null;
		cologId: number | null;
		imageSource: ImageSource;
		blockCountBucket: BlockCountBucket;
	}) =>
		captureAnalyticsEvent('post published', {
			post_id: postId,
			owner_type: ownerType,
			colog_id: cologId,
			category: toAnalyticsPostCategory(category),
			image_source: imageSource,
			block_count_bucket: blockCountBucket,
		}),
	postPublishFailed: ({
		failureStage,
		errorCode,
		errorKind,
	}: { failureStage: PublishFailureStage } & AnalyticsErrorProperties) =>
		captureAnalyticsEvent('post publish failed', {
			failure_stage: failureStage,
			error_code: errorCode,
			error_kind: errorKind,
		}),
	postDraftAbandoned: ({
		documentState,
		editingTimeBucket,
	}: {
		documentState: PostDocumentState;
		editingTimeBucket: EditingTimeBucket;
	}) =>
		captureAnalyticsEvent('post draft abandoned', {
			document_state: documentState,
			editing_time_bucket: editingTimeBucket,
		}),
	cologCreationStarted: ({ entrySource }: { entrySource: CologCreationEntrySource }) =>
		captureAnalyticsEvent('colog creation started', { entry_source: entrySource }),
	cologCreated: ({
		cologId,
		hasCoverImage,
		hasIntroduction,
		hasServiceUrl,
		hasGithubUrl,
	}: {
		cologId: number;
		hasCoverImage: boolean;
		hasIntroduction: boolean;
		hasServiceUrl: boolean;
		hasGithubUrl: boolean;
	}) =>
		captureAnalyticsEvent('colog created', {
			colog_id: cologId,
			has_cover_image: hasCoverImage,
			has_introduction: hasIntroduction,
			has_service_url: hasServiceUrl,
			has_github_url: hasGithubUrl,
		}),
	cologCreationFailed: ({ errorCode, invalidFields }: { errorCode: string; invalidFields: string[] }) =>
		captureAnalyticsEvent('colog creation failed', { error_code: errorCode, invalid_fields: invalidFields }),
	cologMemberInvitationEntryClicked: ({ entrySource }: { entrySource: CologMemberInvitationEntrySource }) =>
		captureAnalyticsEvent('colog member invitation entry clicked', { entry_source: entrySource }),
	cologMemberInvitationStarted: ({ cologId, candidateCount }: { cologId: number; candidateCount: number }) =>
		captureAnalyticsEvent('colog member invitation started', { colog_id: cologId, candidate_count: candidateCount }),
	cologMemberInvitationCompleted: ({
		cologId,
		invitedCount,
		failedCount,
	}: {
		cologId: number;
		invitedCount: number;
		failedCount: number;
	}) =>
		captureAnalyticsEvent('colog member invitation completed', {
			colog_id: cologId,
			invited_count: invitedCount,
			failed_count: failedCount,
		}),
	cologMemberInvitationFailed: ({ cologId, errorCode }: { cologId: number; errorCode: string }) =>
		captureAnalyticsEvent('colog member invitation failed', { colog_id: cologId, error_code: errorCode }),
	contentLoadFailed: ({
		surface,
		loadPhase,
		errorCode,
		errorKind,
	}: { surface: ContentLoadSurface; loadPhase: ContentLoadPhase } & AnalyticsErrorProperties) =>
		captureAnalyticsEvent('content load failed', {
			surface,
			load_phase: loadPhase,
			error_code: errorCode,
			error_kind: errorKind,
		}),
	cologProfileUpdated: ({ changedFields }: { changedFields: CologProfileChangedField[] }) =>
		captureAnalyticsEvent('colog profile updated', { changed_fields: changedFields }),
	blogProfileViewed: ({
		blogType,
		blogId,
		entrySource,
		profileVisitId,
	}: {
		blogType: BlogType;
		blogId: number;
		entrySource: BlogProfileEntrySource;
		profileVisitId: string;
	}) =>
		captureAnalyticsEvent('blog profile viewed', {
			blog_type: blogType,
			blog_id: blogId,
			entry_source: entrySource,
			profile_visit_id: profileVisitId,
			entry_tracking_version: 1,
		}),
};
