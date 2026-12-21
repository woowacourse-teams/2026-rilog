import { beforeEach, describe, expect, it, vi } from 'vitest';

const { captureMock, getReplayUrlMock, identifyMock, initMock, recordingStartedMock, resetMock, getPropertyMock } =
	vi.hoisted(() => ({
		getPropertyMock: vi.fn(),
		getReplayUrlMock: vi.fn(),
		recordingStartedMock: vi.fn(),
		captureMock: vi.fn(),
		identifyMock: vi.fn(),
		initMock: vi.fn(),
		resetMock: vi.fn(),
	}));

vi.mock('posthog-js', () => ({
	default: {
		capture: captureMock,
		identify: identifyMock,
		init: initMock,
		reset: resetMock,
		get_property: getPropertyMock,
		get_session_replay_url: getReplayUrlMock,
		sessionRecordingStarted: recordingStartedMock,
	},
}));

describe('PostHog analytics', () => {
	it.each([undefined, '42', 'previous-user'])(
		'저장된 계정(%s)과 새 계정이 다를 때만 식별 전에 초기화한다',
		async (previousUserId) => {
			vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'test-token');
			vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
			getPropertyMock.mockReturnValue(previousUserId);
			const { identifyAnalyticsUser } = await import('./posthog');
			expect(identifyAnalyticsUser('42', { slug: 'rilog', nickname: '리로그' })).toBe(true);
			expect(resetMock).toHaveBeenCalledTimes(previousUserId === 'previous-user' ? 1 : 0);
			if (previousUserId === 'previous-user') {
				expect(resetMock.mock.invocationCallOrder[0]).toBeLessThan(identifyMock.mock.invocationCallOrder[0]);
			}
		},
	);

	it('계정 분리 실패 시 새 계정을 식별하지 않고 다음 시도에서 복구한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'test-token');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		getPropertyMock.mockReturnValue('old-user');
		resetMock.mockImplementationOnce(() => {
			throw new Error('reset failed');
		});
		const { identifyAnalyticsUser } = await import('./posthog');
		expect(identifyAnalyticsUser('42', { slug: 'rilog', nickname: '리로그' })).toBe(false);
		expect(identifyMock).not.toHaveBeenCalled();
		expect(identifyAnalyticsUser('42', { slug: 'rilog', nickname: '리로그' })).toBe(true);
	});
	beforeEach(() => {
		vi.restoreAllMocks();
		vi.resetModules();
		vi.clearAllMocks();
		getPropertyMock.mockReset();
		getReplayUrlMock.mockReset();
		recordingStartedMock.mockReset();
		vi.unstubAllEnvs();
	});

	it('녹화 중인 세션의 오류 시점 replay URL을 반환한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		recordingStartedMock.mockReturnValue(true);
		getReplayUrlMock.mockReturnValue('https://us.posthog.com/project/phc_test/replay/session-1?t=30');
		const { getAnalyticsSessionReplayUrl } = await import('./posthog');

		expect(getAnalyticsSessionReplayUrl()).toBe('https://us.posthog.com/project/phc_test/replay/session-1?t=30');
		expect(getReplayUrlMock).toHaveBeenCalledWith({ withTimestamp: true, timestampLookBack: 30 });
	});

	it.each([undefined, '42'])('세션 복구 실패 시 저장된 사용자 ID(%s)가 있을 때만 초기화한다', async (userId) => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'test-token');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		getPropertyMock.mockReturnValue(userId);
		const { resetAnalyticsIdentity } = await import('./posthog');
		resetAnalyticsIdentity({ onlyIfIdentified: true });
		expect(resetMock).toHaveBeenCalledTimes(userId === undefined ? 0 : 1);
		expect(getPropertyMock).toHaveBeenCalledWith('$user_id');
	});

	it('설정이 없으면 초기화와 이벤트 전송을 건너뛴다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', '');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', '');
		const { captureAnalyticsEvent, identifyAnalyticsUser, initializeAnalytics, resetAnalyticsIdentity } =
			await import('./posthog');

		initializeAnalytics();
		captureAnalyticsEvent('test event');
		identifyAnalyticsUser('1', { slug: 'rilog', nickname: '리로그' });
		resetAnalyticsIdentity();

		expect(initMock).not.toHaveBeenCalled();
		expect(captureMock).not.toHaveBeenCalled();
		expect(identifyMock).not.toHaveBeenCalled();
		expect(resetMock).not.toHaveBeenCalled();
	});

	it('명시한 분석 설정으로 초기화하고 허용된 이벤트만 전송한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		const { captureAnalyticsEvent, initializeAnalytics } = await import('./posthog');

		initializeAnalytics();
		captureAnalyticsEvent('test event', { enabled: true });

		const options = initMock.mock.calls[0]?.[1] as {
			autocapture: boolean;
			capture_performance: {
				network_timing: boolean;
				web_vitals: boolean;
			};
			enable_recording_console_log: boolean;
			capture_pageview: boolean;
			capture_pageleave: boolean;
			opt_out_useragent_filter: boolean;
			session_recording: Record<string, unknown>;
		};
		expect(initMock).toHaveBeenCalledWith('phc_test', options);
		expect(options).toMatchObject({
			autocapture: false,
			capture_performance: {
				network_timing: false,
				web_vitals: true,
			},
			enable_recording_console_log: false,
			capture_pageview: true,
			capture_pageleave: true,
			opt_out_useragent_filter: false,
		});
		expect(options.session_recording).toMatchObject({
			recordHeaders: false,
			recordBody: false,
			streamNetworkBody: false,
			maskAllInputs: true,
			maskTextClass: 'ph-mask',
			blockClass: 'ph-no-capture',
			blockSelector: '[data-ph-sensitive-media] img',
		});
		expect(options.session_recording).not.toHaveProperty('maskInputFn');
		expect(captureMock).toHaveBeenCalledWith('test event', { enabled: true });
	});

	it('리플레이 smoke에서만 자동화 브라우저의 user-agent 필터를 끌 수 있다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_OPT_OUT_USERAGENT_FILTER', 'true');
		const { initializeAnalytics } = await import('./posthog');

		initializeAnalytics();

		const options = initMock.mock.calls[0]?.[1] as { opt_out_useragent_filter: boolean };
		expect(options.opt_out_useragent_filter).toBe(true);
	});

	it('pagehide 전송 옵션을 SDK에 넘기고 일반 전송은 기존 두 인자를 유지한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		const { captureAnalyticsEvent } = await import('./posthog');

		captureAnalyticsEvent('post reading progress', { engagement_seconds: 3.5 }, { transport: 'sendBeacon' });
		captureAnalyticsEvent('post read engaged', { engagement_seconds: 3 });

		expect(captureMock).toHaveBeenNthCalledWith(
			1,
			'post reading progress',
			{ engagement_seconds: 3.5 },
			{ transport: 'sendBeacon' },
		);
		expect(captureMock).toHaveBeenNthCalledWith(2, 'post read engaged', { engagement_seconds: 3 });
	});

	it('세션 리플레이 마스킹 콜백은 비입력 민감 속성과 네트워크 값을 fail-closed로 처리한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		const { initializeAnalytics } = await import('./posthog');

		initializeAnalytics();
		expect(initMock).toHaveBeenCalledOnce();
		const options = initMock.mock.calls[0]?.[1] as {
			session_recording: {
				maskAttributeFn: (name: string, value: string, element?: Element) => string;
				maskCapturedNetworkRequestFn: (request: unknown) => Record<string, unknown>;
			};
		};
		const createAttributeElement = (config: {
			masked?: boolean;
			sensitive?: boolean;
			ancestorMarker?: 'ph-mask' | 'data-ph-sensitive-media' | 'data-ph-sensitive-attribute';
		}) =>
			({
				classList: { contains: (className: string) => className === 'ph-mask' && config.masked === true },
				hasAttribute: (attributeName: string) =>
					attributeName === 'data-ph-sensitive-attribute' && config.sensitive === true,
				closest: (selector: string) => {
					if (config.ancestorMarker === undefined) {
						return null;
					}

					const markerSelector = config.ancestorMarker === 'ph-mask' ? '.ph-mask' : `[${config.ancestorMarker}]`;
					return selector.split(', ').includes(markerSelector) ? {} : null;
				},
			}) as unknown as Element;

		const maskedButton = createAttributeElement({ masked: true });
		expect(options.session_recording.maskAttributeFn('aria-label', 'secret', maskedButton)).toBe('[Masked]');
		expect(options.session_recording.maskAttributeFn('class', 'ph-mask', maskedButton)).toBe('ph-mask');
		expect(options.session_recording.maskAttributeFn('role', 'button', maskedButton)).toBe('button');

		const markedLink = createAttributeElement({ sensitive: true });
		for (const attributeName of ['value', 'aria-label', 'alt', 'title', 'href', 'src']) {
			expect(options.session_recording.maskAttributeFn(attributeName, 'sensitive value', markedLink)).toBe('[Masked]');
		}
		expect(options.session_recording.maskAttributeFn('data-ph-sensitive-attribute', '', markedLink)).toBe('');
		expect(options.session_recording.maskAttributeFn('class', 'link-class', markedLink)).toBe('link-class');
		expect(options.session_recording.maskAttributeFn('role', 'link', markedLink)).toBe('link');

		const publicLink = createAttributeElement({});
		expect(options.session_recording.maskAttributeFn('href', '/feeds?page=2', publicLink)).toBe('/feeds?page=2');

		const nestedAnchor = createAttributeElement({ ancestorMarker: 'ph-mask' });
		expect(options.session_recording.maskAttributeFn('href', 'https://private.example/post', nestedAnchor)).toBe(
			'[Masked]',
		);

		const nestedImage = createAttributeElement({ ancestorMarker: 'data-ph-sensitive-media' });
		expect(options.session_recording.maskAttributeFn('src', 'https://private.example/image.png', nestedImage)).toBe(
			'[Masked]',
		);
		expect(options.session_recording.maskAttributeFn('alt', 'private image', nestedImage)).toBe('[Masked]');

		const maskedRequest = options.session_recording.maskCapturedNetworkRequestFn({
			name: 'https://api.rilog.test/v1/users/me',
			requestHeaders: { authorization: 'secret' },
			responseHeaders: { 'set-cookie': 'secret' },
			requestBody: 'secret',
			responseBody: 'secret',
		});
		expect(maskedRequest.requestHeaders).toBeUndefined();
		expect(maskedRequest.responseHeaders).toBeUndefined();
		expect(maskedRequest.requestBody).toBeUndefined();
		expect(maskedRequest.responseBody).toBeUndefined();

		const throwingAttribute = () => {
			throw new Error('mask attribute failed');
		};
		const throwingNetwork = () => {
			throw new Error('mask network failed');
		};
		expect(() =>
			options.session_recording.maskAttributeFn.call(null, 'aria-label', throwingAttribute as unknown as string),
		).not.toThrow();
		expect(() => options.session_recording.maskCapturedNetworkRequestFn.call(null, throwingNetwork)).not.toThrow();
	});

	it('before_send와 네트워크 콜백은 민감한 URL만 정제하고 공개 query와 hash를 보존한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		const { initializeAnalytics } = await import('./posthog');

		initializeAnalytics();
		const options = initMock.mock.calls[0]?.[1] as {
			before_send: (event: unknown) => { properties: Record<string, unknown> } | null;
			session_recording: { maskCapturedNetworkRequestFn: (request: unknown) => Record<string, unknown> };
		};
		const event = options.before_send({
			properties: {
				current_url:
					'https://www.rilog.kr/feeds?blogType=TECH&page=2&size=12&safe=kept&EMAIL=alice%40example.com&e-mail=other%40example.com&invite=invite-secret&INVITE=other-invite&error=oauth-error&ERROR=other-error&error-description=oauth-description&ERROR_DESCRIPTION=other-description&nickname=private-nickname&Nick_name=other-private-nickname&nick-name=hyphenated-nickname&slug=private-slug&SLUG=other-private-slug&sl-ug=hyphenated-slug&series=public-series&chapter=1&colog=team&category=TECH&tab=all#chapter-1',
				referrer:
					'https://www.rilog.kr/write?draftId=42&postId=7&nickname=referrer-nickname&slug=referrer-slug&safe=kept&category=TECH#editor',
			},
		});
		if (event === null) {
			throw new Error('before_send unexpectedly dropped a valid event');
		}

		const currentUrl = new URL(String(event.properties.current_url));
		const referrer = new URL(String(event.properties.referrer));
		expect(currentUrl.searchParams.get('blogType')).toBe('TECH');
		expect(currentUrl.searchParams.get('page')).toBe('2');
		expect(currentUrl.searchParams.get('size')).toBe('12');
		expect(currentUrl.searchParams.get('safe')).toBe('kept');
		expect(currentUrl.searchParams.get('EMAIL')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('e-mail')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('invite')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('INVITE')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('error')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('ERROR')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('error-description')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('ERROR_DESCRIPTION')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('nickname')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('Nick_name')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('nick-name')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('slug')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('SLUG')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('sl-ug')).toBe('[Masked]');
		expect(currentUrl.searchParams.get('series')).toBe('public-series');
		expect(currentUrl.searchParams.get('chapter')).toBe('1');
		expect(currentUrl.searchParams.get('colog')).toBe('team');
		expect(currentUrl.searchParams.get('category')).toBe('TECH');
		expect(currentUrl.searchParams.get('tab')).toBe('all');
		expect(currentUrl.hash).toBe('#chapter-1');
		expect(referrer.searchParams.get('draftId')).not.toBe('42');
		expect(referrer.searchParams.get('postId')).not.toBe('7');
		expect(referrer.searchParams.get('nickname')).toBe('[Masked]');
		expect(referrer.searchParams.get('slug')).toBe('[Masked]');
		expect(referrer.searchParams.get('safe')).toBe('kept');
		expect(referrer.searchParams.get('category')).toBe('TECH');
		expect(referrer.hash).toBe('#editor');

		const callbackRequest = options.session_recording.maskCapturedNetworkRequestFn({
			name: '/auth/github/callback?code=oauth-secret&safe=kept#callback',
		});
		const callbackUrl = new URL(String(callbackRequest.name), 'https://www.rilog.kr');
		expect(callbackUrl.searchParams.get('code')).not.toBe('oauth-secret');
		expect(callbackUrl.searchParams.get('safe')).toBe('[Masked]');
		expect(callbackUrl.hash).toBe('#callback');

		const draftRequest = options.session_recording.maskCapturedNetworkRequestFn({
			name: '/v1/drafts/42?X-Amz-Signature=aws-secret&safe=kept&series=public-series#draft',
		});
		const draftUrl = new URL(String(draftRequest.name), 'https://www.rilog.kr');
		expect(draftUrl.pathname).not.toContain('42');
		expect(draftUrl.searchParams.get('X-Amz-Signature')).not.toBe('aws-secret');
		expect(draftUrl.searchParams.get('safe')).toBe('kept');
		expect(draftUrl.searchParams.get('series')).toBe('public-series');
		expect(draftUrl.hash).toBe('#draft');

		const nicknameAvailabilityRequest = options.session_recording.maskCapturedNetworkRequestFn({
			name: '/v1/availability/nickname?nickname=private-nickname&safe=kept#availability',
		});
		const nicknameAvailabilityUrl = new URL(String(nicknameAvailabilityRequest.name), 'https://www.rilog.kr');
		expect(nicknameAvailabilityUrl.searchParams.get('nickname')).toBe('[Masked]');
		expect(nicknameAvailabilityUrl.searchParams.get('safe')).toBe('kept');
		expect(nicknameAvailabilityUrl.hash).toBe('#availability');

		const slugAvailabilityRequest = options.session_recording.maskCapturedNetworkRequestFn({
			name: '/v1/availability/slug?slug=private-slug&safe=kept',
		});
		const slugAvailabilityUrl = new URL(String(slugAvailabilityRequest.name), 'https://www.rilog.kr');
		expect(slugAvailabilityUrl.searchParams.get('slug')).toBe('[Masked]');
		expect(slugAvailabilityUrl.searchParams.get('safe')).toBe('kept');

		const userLookupRequest = options.session_recording.maskCapturedNetworkRequestFn({
			name: '/v1/users/private-slug?tab=profile#activity',
		});
		const userLookupUrl = new URL(String(userLookupRequest.name), 'https://www.rilog.kr');
		expect(userLookupUrl.pathname).toBe('/v1/users/[Masked]');
		expect(userLookupUrl.searchParams.get('tab')).toBe('profile');
		expect(userLookupUrl.hash).toBe('#activity');

		const absoluteUserLookupRequest = options.session_recording.maskCapturedNetworkRequestFn({
			name: 'https://api.rilog.test/v1/users/private-slug?tab=profile',
		});
		const absoluteUserLookupUrl = new URL(String(absoluteUserLookupRequest.name));
		expect(absoluteUserLookupUrl.origin).toBe('https://api.rilog.test');
		expect(absoluteUserLookupUrl.pathname).toBe('/v1/users/[Masked]');
		expect(absoluteUserLookupUrl.searchParams.get('tab')).toBe('profile');

		const myUserRequest = options.session_recording.maskCapturedNetworkRequestFn({ name: '/v1/users/me?tab=profile' });
		expect(myUserRequest.name).toBe('/v1/users/me?tab=profile');

		const publicProfileRequest = options.session_recording.maskCapturedNetworkRequestFn({
			name: '/@public-slug?colog=team&series=public-series#chapter-1',
		});
		expect(publicProfileRequest.name).toBe('/@public-slug?colog=team&series=public-series#chapter-1');

		const malformedRequest = options.session_recording.maskCapturedNetworkRequestFn({ name: 'http://[malformed' });
		expect(malformedRequest.name).toBe('[Masked]');
		const malformedEvent = {
			get properties(): never {
				throw new Error('malformed event');
			},
		};
		expect(options.before_send(malformedEvent)).toBeNull();
		expect(() => options.before_send(null)).not.toThrow();
	});

	it('before_send는 $web_vitals 중첩 지표의 민감한 URL을 정제하고 측정값과 공개 URL은 유지한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		const { initializeAnalytics } = await import('./posthog');

		initializeAnalytics();
		const options = initMock.mock.calls[0]?.[1] as {
			before_send: (event: unknown) => { properties: Record<string, unknown> } | null;
		};
		const performanceEntry = {
			toJSON: () => ({
				entryType: 'largest-contentful-paint',
				startTime: 1234,
				url: 'https://storage.rilog.test/private/image.png?X-Amz-Signature=aws-secret&safe=kept',
			}),
		};
		const emptyUrlEntry = {
			entryType: 'largest-contentful-paint',
			startTime: 800,
			url: '',
		};
		const event = options.before_send({
			event: '$web_vitals',
			properties: {
				$current_url: 'https://www.rilog.kr/write?draftId=42&category=TECH#editor',
				$web_vitals_LCP_value: 1234,
				$web_vitals_LCP_event: {
					name: 'LCP',
					value: 1234,
					rating: 'good',
					$current_url: 'https://www.rilog.kr/write?draftId=42&category=TECH#editor',
					navigationURL: 'https://www.rilog.kr/auth/github/callback?code=oauth-secret&safe=kept',
					entries: [performanceEntry, emptyUrlEntry],
				},
			},
		});
		if (event === null) {
			throw new Error('before_send unexpectedly dropped a valid $web_vitals event');
		}

		const topUrl = new URL(String(event.properties.$current_url));
		expect(topUrl.searchParams.get('draftId')).toBe('[Masked]');
		expect(topUrl.searchParams.get('category')).toBe('TECH');
		expect(topUrl.hash).toBe('#editor');
		expect(event.properties.$web_vitals_LCP_value).toBe(1234);

		const lcpEvent = event.properties.$web_vitals_LCP_event as {
			name: string;
			value: number;
			rating: string;
			$current_url: string;
			navigationURL: string;
			entries: Array<{ startTime: number; url: string }>;
		};
		expect(lcpEvent.name).toBe('LCP');
		expect(lcpEvent.value).toBe(1234);
		expect(lcpEvent.rating).toBe('good');

		const nestedUrl = new URL(lcpEvent.$current_url);
		expect(nestedUrl.searchParams.get('draftId')).toBe('[Masked]');
		expect(nestedUrl.searchParams.get('category')).toBe('TECH');
		expect(nestedUrl.hash).toBe('#editor');

		const navUrl = new URL(lcpEvent.navigationURL);
		expect(navUrl.searchParams.get('code')).toBe('[Masked]');
		expect(navUrl.searchParams.get('safe')).toBe('[Masked]');

		const entryUrl = new URL(lcpEvent.entries[0].url);
		expect(entryUrl.searchParams.get('X-Amz-Signature')).toBe('[Masked]');
		expect(entryUrl.searchParams.get('safe')).toBe('kept');
		expect(lcpEvent.entries[0].startTime).toBe(1234);
		expect(lcpEvent.entries[1].url).toBe('');
	});

	it('설정된 환경에서는 사용자 식별과 로그아웃 초기화를 수행한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		const { identifyAnalyticsUser, initializeAnalytics, resetAnalyticsIdentity } = await import('./posthog');

		initializeAnalytics();
		identifyAnalyticsUser('1', { slug: 'rilog', nickname: '리로그' });
		resetAnalyticsIdentity();

		expect(identifyMock).toHaveBeenCalledWith('1', { slug: 'rilog', nickname: '리로그' });
		expect(resetMock).toHaveBeenCalledOnce();
	});

	it.each([
		['init', initMock, 'initializeAnalytics'],
		['capture', captureMock, 'captureAnalyticsEvent'],
		['identify', identifyMock, 'identifyAnalyticsUser'],
		['reset', resetMock, 'resetAnalyticsIdentity'],
	] as const)('%s SDK 오류를 호출자에게 전파하지 않는다', async (_operation, sdkMock, publicFunction) => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		sdkMock.mockImplementationOnce(() => {
			throw new Error('sdk failed');
		});
		const analyticsModule = await import('./posthog');
		const invoke = {
			initializeAnalytics: () => analyticsModule.initializeAnalytics(),
			captureAnalyticsEvent: () => analyticsModule.captureAnalyticsEvent('test event'),
			identifyAnalyticsUser: () => analyticsModule.identifyAnalyticsUser('1', { slug: 'rilog', nickname: '리로그' }),
			resetAnalyticsIdentity: () => analyticsModule.resetAnalyticsIdentity(),
		}[publicFunction];

		expect(invoke).not.toThrow();
	});

	it('초기화 실패 이후 SDK를 다시 호출하지 않는다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		initMock.mockImplementationOnce(() => {
			throw new Error('init failed');
		});
		const { captureAnalyticsEvent, identifyAnalyticsUser, initializeAnalytics, resetAnalyticsIdentity } =
			await import('./posthog');

		initializeAnalytics();
		initializeAnalytics();
		captureAnalyticsEvent('test event');
		identifyAnalyticsUser('1', { slug: 'rilog', nickname: '리로그' });
		resetAnalyticsIdentity();

		expect(initMock).toHaveBeenCalledOnce();
		expect(captureMock).not.toHaveBeenCalled();
		expect(identifyMock).not.toHaveBeenCalled();
		expect(resetMock).not.toHaveBeenCalled();
	});

	it('개별 이벤트 실패 후 다음 이벤트를 다시 시도한다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		captureMock.mockImplementationOnce(() => {
			throw new Error('capture failed');
		});
		const { captureAnalyticsEvent } = await import('./posthog');

		captureAnalyticsEvent('first event');
		captureAnalyticsEvent('second event');

		expect(captureMock).toHaveBeenCalledTimes(2);
	});

	it('개발 환경의 SDK 오류에는 operation 이름만 경고한다', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		captureMock.mockImplementationOnce(() => {
			throw new Error('capture failed with sensitive payload');
		});
		const { captureAnalyticsEvent } = await import('./posthog');

		captureAnalyticsEvent('private event', { token: 'secret' });

		expect(warn).toHaveBeenCalledWith('[PostHog] capture 실패');
	});

	it('운영 환경의 SDK 오류는 경고하지 않는다', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		captureMock.mockImplementationOnce(() => {
			throw new Error('capture failed');
		});
		const { captureAnalyticsEvent } = await import('./posthog');

		captureAnalyticsEvent('test event');

		expect(warn).not.toHaveBeenCalled();
	});

	it('feature analytics 이벤트도 SDK 오류를 서비스 흐름으로 전파하지 않는다', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://us.i.posthog.com');
		captureMock.mockImplementationOnce(() => {
			throw new Error('capture failed');
		});
		const { analytics } = await import('@/features/analytics/model/events');

		expect(() =>
			analytics.postPublished({
				postId: '42',
				ownerType: 'COLOG',
				category: 'TECH',
				cologId: 1,
				imageSource: 'default',
				blockCountBucket: '1-5',
			}),
		).not.toThrow();
	});
});
