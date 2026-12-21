import posthog from 'posthog-js';

import type { CapturedNetworkRequest, CaptureOptions, CaptureResult } from 'posthog-js';

import { logNonProductionWarning } from '@/shared/utils/non-production-console';

type PostHogOperation = 'init' | 'capture' | 'identify' | 'reset';

const MASKED_VALUE = '[Masked]';
const SENSITIVE_QUERY_KEYS = new Set(['email', 'invite', 'error', 'errordescription', 'nickname', 'slug']);
const SENSITIVE_QUERY_KEY_PATTERN =
	/(?:^|[_-])(?:auth|authorization|access|refresh|id)?token(?:$|[_-])|(?:^|[_-])(?:auth|authorization|code|state|nonce|secret|signature|credential|password|passwd)(?:$|[_-])|(?:^|[_-])api[_-]?key(?:$|[_-])|^x-amz(?:-|$)/i;
const SENSITIVE_ATTRIBUTE_NAMES = new Set(['value', 'aria-label', 'alt', 'title', 'href', 'src']);
const SENSITIVE_ATTRIBUTE_MARKER_SELECTOR = '.ph-mask, [data-ph-sensitive-media], [data-ph-sensitive-attribute]';
const OAUTH_CALLBACK_PATH_PATTERN =
	/(?:oauth\d?|auth)(?:\/[^/]+)*\/(?:callback|redirect)(?:\/|$)|\/callback(?:\/|$)|\/login\/oauth2\/code(?:\/|$)/i;
const DRAFT_API_PATH_PATTERN = /(\/v\d+\/drafts\/)([^/?#]+)/gi;
const USER_LOOKUP_API_PATH_PATTERN = /^(\/v1\/users\/)([^/?#]+)$/i;
const WRITE_ROUTE_PATH_PATTERN = /^\/write(?:\/|$)/i;
const WEB_VITALS_METRIC_EVENT_KEY_PATTERN = /^\$web_vitals_[a-z]+_event$/i;

const isAbsoluteUrl = (value: string) => /^[a-z][a-z\d+.-]*:/i.test(value);

const normalizeQueryKey = (key: string) => key.replace(/[-_]/g, '').toLowerCase();

const maskUrlQuery = (url: URL) => {
	const isOAuthCallback = OAUTH_CALLBACK_PATH_PATTERN.test(url.pathname);
	const isWriteRoute = WRITE_ROUTE_PATH_PATTERN.test(url.pathname);
	const searchParams = new URLSearchParams(url.search);

	for (const [key] of searchParams.entries()) {
		const shouldMask =
			isOAuthCallback ||
			SENSITIVE_QUERY_KEYS.has(normalizeQueryKey(key)) ||
			SENSITIVE_QUERY_KEY_PATTERN.test(key) ||
			(isWriteRoute && /^(?:draftId|postId)$/i.test(key));
		if (shouldMask) {
			searchParams.set(key, MASKED_VALUE);
		}
	}

	url.search = searchParams.toString();
};

const maskDraftApiPathId = (pathname: string) =>
	pathname.replace(DRAFT_API_PATH_PATTERN, (match, prefix: string, segment: string) => {
		if (segment.toLowerCase() === 'me' || segment.toLowerCase() === 'publish') {
			return match;
		}

		return `${prefix}${MASKED_VALUE}`;
	});

const maskUserLookupApiPathSlug = (pathname: string) =>
	pathname.replace(USER_LOOKUP_API_PATH_PATTERN, (match, prefix: string, slug: string) => {
		if (slug.toLowerCase() === 'me') {
			return match;
		}

		return `${prefix}${MASKED_VALUE}`;
	});

/**
 * URL fields can contain OAuth credentials, access tokens, signed object-store URLs,
 * or write identifiers. Public navigation filters, safe query values, and hash
 * fragments remain usable for product analytics.
 */
const sanitizeAnalyticsUrl = (value: string): string => {
	try {
		if (typeof value !== 'string') {
			return MASKED_VALUE;
		}

		const url = new URL(value, 'https://www.rilog.kr');
		url.pathname = maskDraftApiPathId(url.pathname);
		url.pathname = maskUserLookupApiPathSlug(url.pathname);
		maskUrlQuery(url);

		if (isAbsoluteUrl(value)) {
			return url.toString();
		}

		return `${url.pathname}${url.search}${url.hash}`;
	} catch {
		return MASKED_VALUE;
	}
};

const maskAttribute = (name: string, value: string, element?: Element) => {
	try {
		const normalizedName = name.toLowerCase();
		const isSensitiveAttribute = SENSITIVE_ATTRIBUTE_NAMES.has(normalizedName);
		const shouldMask =
			isSensitiveAttribute &&
			(element?.classList.contains('ph-mask') ||
				element?.hasAttribute('data-ph-sensitive-attribute') ||
				element?.closest(SENSITIVE_ATTRIBUTE_MARKER_SELECTOR) !== null);

		return shouldMask ? MASKED_VALUE : value;
	} catch {
		return MASKED_VALUE;
	}
};

const maskCapturedNetworkRequest = (request: CapturedNetworkRequest): CapturedNetworkRequest => {
	try {
		return {
			...request,
			name: sanitizeAnalyticsUrl(request.name),
			requestHeaders: undefined,
			responseHeaders: undefined,
			requestBody: undefined,
			responseBody: undefined,
		};
	} catch {
		return {
			name: MASKED_VALUE,
			requestHeaders: undefined,
			responseHeaders: undefined,
			requestBody: undefined,
			responseBody: undefined,
		} as CapturedNetworkRequest;
	}
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === 'object' && !Array.isArray(value);

const hasToJson = (value: Record<string, unknown>): value is Record<string, unknown> & { toJSON: () => unknown } =>
	typeof value.toJSON === 'function';

const sanitizeWebVitalsEntry = (entry: unknown): unknown => {
	if (!isRecord(entry)) {
		return entry;
	}

	const serialized = hasToJson(entry) ? entry.toJSON() : entry;
	if (!isRecord(serialized)) {
		return entry;
	}

	if (typeof serialized.url === 'string' && serialized.url.length > 0) {
		return { ...serialized, url: sanitizeAnalyticsUrl(serialized.url) };
	}

	return entry;
};

const sanitizeWebVitalsMetricEvent = (value: unknown): unknown => {
	if (!isRecord(value)) {
		return value;
	}

	const metricEvent: Record<string, unknown> = { ...value };
	if (typeof metricEvent.$current_url === 'string') {
		metricEvent.$current_url = sanitizeAnalyticsUrl(metricEvent.$current_url);
	}
	if (typeof metricEvent.navigationURL === 'string') {
		metricEvent.navigationURL = sanitizeAnalyticsUrl(metricEvent.navigationURL);
	}
	if (Array.isArray(metricEvent.entries)) {
		metricEvent.entries = metricEvent.entries.map(sanitizeWebVitalsEntry);
	}

	return metricEvent;
};

const sanitizeBeforeSend = (event: CaptureResult | null): CaptureResult | null => {
	if (event === null) {
		return null;
	}

	try {
		if (event.properties === null || typeof event.properties !== 'object') {
			return null;
		}

		const properties = { ...event.properties };
		for (const key of Object.keys(properties)) {
			if (/^(?:\$?current_url|\$?referrer)$/i.test(key) && typeof properties[key] === 'string') {
				properties[key] = sanitizeAnalyticsUrl(properties[key]);
			} else if (WEB_VITALS_METRIC_EVENT_KEY_PATTERN.test(key)) {
				properties[key] = sanitizeWebVitalsMetricEvent(properties[key]);
			}
		}

		return { ...event, properties };
	} catch {
		// Dropping an event is the safest fallback when its shape cannot be read.
		return null;
	}
};

let isAnalyticsDisabled = false;

const isAnalyticsConfigured = () =>
	Boolean(process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN && process.env.NEXT_PUBLIC_POSTHOG_HOST);

const warnPostHogFailure = (operation: PostHogOperation) => {
	if (process.env.NODE_ENV === 'development') {
		logNonProductionWarning(`[PostHog] ${operation} 실패`);
	}
};

const runPostHogOperation = (operation: PostHogOperation, callback: () => void, disableOnFailure = false) => {
	if (isAnalyticsDisabled) {
		return false;
	}

	try {
		callback();
		return true;
	} catch {
		if (disableOnFailure) {
			isAnalyticsDisabled = true;
		}

		warnPostHogFailure(operation);
		return false;
	}
};

export const initializeAnalytics = () => {
	const projectToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
	const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;

	if (!isAnalyticsConfigured() || !projectToken || !host) {
		if (process.env.NODE_ENV === 'development') {
			logNonProductionWarning('[PostHog] 프로젝트 token 또는 host가 없어 분석 이벤트를 전송하지 않습니다.');
		}

		return;
	}

	runPostHogOperation(
		'init',
		() =>
			posthog.init(projectToken, {
				api_host: host,
				defaults: '2026-08-29',
				autocapture: false,
				capture_performance: {
					network_timing: false,
					web_vitals: true,
				},
				enable_recording_console_log: false,
				capture_pageview: true,
				capture_pageleave: true,
				opt_out_useragent_filter: process.env.NEXT_PUBLIC_POSTHOG_OPT_OUT_USERAGENT_FILTER === 'true',
				session_recording: {
					recordHeaders: false,
					recordBody: false,
					streamNetworkBody: false,
					maskAllInputs: true,
					maskTextClass: 'ph-mask',
					blockClass: 'ph-no-capture',
					blockSelector: '[data-ph-sensitive-media] img',
					maskAttributeFn: (name, value, element) => maskAttribute(name, value, element),
					maskCapturedNetworkRequestFn: (request) => maskCapturedNetworkRequest(request),
				},
				before_send: (event) => sanitizeBeforeSend(event),
				debug: process.env.NODE_ENV === 'development',
			}),
		true,
	);
};

export const getAnalyticsSessionReplayUrl = (): string | undefined => {
	if (!isAnalyticsConfigured()) return undefined;
	try {
		if (!posthog.sessionRecordingStarted()) return undefined;
		return posthog.get_session_replay_url({ withTimestamp: true, timestampLookBack: 30 }) || undefined;
	} catch {
		return undefined;
	}
};

/**
 * 분석 환경이 설정된 경우에만 사용자 행동 이벤트를 전송
 * 이벤트 이름과 payload 구성은 features/analytics에서 관리
 */
export const captureAnalyticsEvent = (
	eventName: string,
	properties?: Record<string, unknown>,
	options?: CaptureOptions,
) => {
	if (!isAnalyticsConfigured()) {
		return;
	}

	runPostHogOperation('capture', () =>
		options === undefined ? posthog.capture(eventName, properties) : posthog.capture(eventName, properties, options),
	);
};

/**
 * 이후 이벤트를 특정 사용자 Person에 연결
 * distinctId와 Person 속성 결정은 호출자가 맡음
 * 반환값은 SDK 호출 성공 여부이며 서버 수집 성공을 의미하지 않음
 */
export const identifyAnalyticsUser = (userId: string, properties: { slug: string; nickname: string }) => {
	if (!isAnalyticsConfigured()) {
		return false;
	}

	return runPostHogOperation('identify', () => {
		// React 재마운트와 무관하게 SDK에 보존된 계정을 기준으로 분리한다.
		const previousUserId: unknown = posthog.get_property('$user_id');
		if (previousUserId && previousUserId !== userId) posthog.reset();
		posthog.identify(userId, properties);
	});
};

/**
 * 로그아웃 또는 계정 전환 시 이전 Person과의 연결을 해제
 */
export const resetAnalyticsIdentity = ({ onlyIfIdentified = false }: { onlyIfIdentified?: boolean } = {}) => {
	if (!isAnalyticsConfigured()) {
		return;
	}

	runPostHogOperation('reset', () => {
		// SDK에 보존된 사용자 ID를 확인해 OAuth 복귀·새로고침 뒤에도 익명 방문을 유지한다.
		if (onlyIfIdentified && !posthog.get_property('$user_id')) {
			return;
		}
		posthog.reset();
	});
};
