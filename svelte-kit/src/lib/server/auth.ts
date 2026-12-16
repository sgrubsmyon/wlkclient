import { redirect } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';

export function requireLogin() {
	const { locals, url } = getRequestEvent();

	// assume `locals.user` is populated in `handle`
	if (!locals.user) {
		const redirectTo = url.pathname + url.search;
		const params = new URLSearchParams({ redirectTo });

		redirect(303, `/login?${params}`);
	}

	return locals.user;
}

/** Like `requireLogin`, but only for admins; everyone else is sent to the till. */
export function requireAdmin() {
	const user = requireLogin();
	if (user.role !== 'admin') redirect(303, '/kassieren');
	return user;
}
