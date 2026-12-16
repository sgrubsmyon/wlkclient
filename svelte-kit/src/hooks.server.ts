import { randomBytes } from 'node:crypto';
import { dev } from '$app/env';
import type { Handle } from '@sveltejs/kit/hooks';
import { API_URL } from '#lib/server/api.js';

const TERMINAL_COOKIE = 'terminal_token';

export const handle: Handle = async ({ event, resolve }) => {
	// The device token identifies the terminal, not the session: it is created on
	// the first request and survives a logout. Only its hash is stored by the API.
	let terminalToken = event.cookies.get(TERMINAL_COOKIE);
	if (!terminalToken) {
		terminalToken = randomBytes(32).toString('base64url');
		event.cookies.set(TERMINAL_COOKIE, terminalToken, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: !dev,
			maxAge: 60 * 60 * 24 * 365 * 10
		});
	}
	event.locals.terminalToken = terminalToken;

	const token = event.cookies.get('access_token');
	if (token) {
		// The API is the authority: it also rejects expired tokens and logged-out sessions.
		const response = await fetch(`${API_URL}/auth/me`, {
			headers: { authorization: `Bearer ${token}` }
		});
		if (response.ok) {
			event.locals.user = await response.json();
		} else {
			event.cookies.delete('access_token', { path: '/' });
		}
	}

	if (event.locals.user && !event.url.pathname.startsWith('/api/')) {
		// 404 means this device is not approved yet; the layout then locks the app.
		// The /api proxy does not need this: it forwards the token itself.
		const response = await fetch(`${API_URL}/terminal/current`, {
			headers: {
				authorization: `Bearer ${token}`,
				'x-terminal-token': terminalToken
			}
		});
		if (response.ok) event.locals.terminal = await response.json();
	}

	return resolve(event);
};
