'use client';

import { useEffect } from 'react';

const HISTORY_KEY = '__rilogNotificationScrollY';

export function saveNotificationScrollPosition() {
	if (window.location.pathname !== '/notifications') return;
	window.history.replaceState({ ...window.history.state, [HISTORY_KEY]: window.scrollY }, '');
}

export function useNotificationScrollRestoration(isReady: boolean) {
	useEffect(() => {
		if (!isReady) return;
		const state: unknown = window.history.state;
		const savedY = typeof state === 'object' && state !== null && HISTORY_KEY in state ? state[HISTORY_KEY] : null;
		// Run after the router's layout/focus handling, with the cached list already rendered.
		const frame = requestAnimationFrame(() => {
			if (window.location.pathname !== '/notifications') return;
			if (typeof savedY === 'number' && Number.isFinite(savedY) && savedY >= 0) {
				window.scrollTo({ top: savedY, behavior: 'instant' });
			}
		});
		return () => {
			cancelAnimationFrame(frame);
		};
	}, [isReady]);
}
