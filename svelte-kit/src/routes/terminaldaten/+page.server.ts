import { fail, redirect } from '@sveltejs/kit';
import { API_URL } from '#lib/server/api.js';
import { requireAdmin, requireLogin } from '#lib/server/auth.js';
import type { Actions, PageServerLoad } from './$types';

const FIELDS = ['name', 'dsfinvk_terminal_id', 'brand', 'modell', 'seriennr'] as const;

function readTerminal(form: FormData) {
	const values: Record<string, string | null> = {};
	for (const field of FIELDS) {
		const value = String(form.get(field) ?? '').trim();
		values[field] = value === '' ? null : value;
	}
	if (!values.name) return { error: 'Bitte geben Sie eine Bezeichnung an.' };
	return { values };
}

async function call(
	cookies: Parameters<PageServerLoad>[0]['cookies'],
	locals: App.Locals,
	fetch: typeof globalThis.fetch,
	path: string,
	init: RequestInit = {}
) {
	const headers = new Headers(init.headers);
	headers.set('authorization', `Bearer ${cookies.get('access_token')}`);
	headers.set('x-terminal-token', locals.terminalToken);
	if (init.body) headers.set('content-type', 'application/json');
	return fetch(`${API_URL}/${path}`, { ...init, headers });
}

export const load: PageServerLoad = async ({ cookies, locals, fetch }) => {
	const user = requireLogin();
	// A non-admin on an unapproved device stays on the layout's lock screen; with a
	// known device the page is admin-only.
	if (user.role !== 'admin') {
		if (locals.terminal) redirect(303, '/kassieren');
		return { terminal: null, terminals: [] };
	}
	const terminals = await call(cookies, locals, fetch, 'terminal/');
	return {
		terminal: locals.terminal ?? null,
		terminals: terminals.ok ? ((await terminals.json()) as App.Terminal[]) : []
	};
};

export const actions: Actions = {
	// Save the data of this device: create the terminal on first use, else update it.
	save: async ({ request, cookies, locals, fetch }) => {
		requireAdmin();
		const parsed = readTerminal(await request.formData());
		if ('error' in parsed) return fail(400, { error: parsed.error });
		const path = locals.terminal ? `terminal/${locals.terminal.terminal_id}` : 'terminal/';
		const response = await call(cookies, locals, fetch, path, {
			method: locals.terminal ? 'PATCH' : 'POST',
			body: JSON.stringify(parsed.values)
		});
		if (!response.ok)
			return fail(response.status, { error: 'Daten konnten nicht gespeichert werden.' });
		return { message: 'Terminaldaten gespeichert.' };
	},

	// Take over the data of an existing terminal (e.g. after a browser reset).
	bind: async ({ request, cookies, locals, fetch }) => {
		requireAdmin();
		const form = await request.formData();
		const response = await call(
			cookies,
			locals,
			fetch,
			`terminal/${Number(form.get('terminal_id'))}/bind`,
			{ method: 'POST' }
		);
		if (!response.ok)
			return fail(response.status, { error: 'Terminal konnte nicht übernommen werden.' });
		return { message: 'Gerät übernommen.' };
	},

	// Forget the device of a terminal; it needs a new approval on next login.
	reset: async ({ request, cookies, locals, fetch }) => {
		requireAdmin();
		const form = await request.formData();
		const response = await call(
			cookies,
			locals,
			fetch,
			`terminal/${Number(form.get('terminal_id'))}/reset`,
			{ method: 'POST' }
		);
		if (!response.ok)
			return fail(response.status, { error: 'Zuordnung konnte nicht gelöst werden.' });
		return { message: 'Gerätezuordnung gelöst.' };
	},

	delete: async ({ request, cookies, locals, fetch }) => {
		requireAdmin();
		const form = await request.formData();
		const response = await call(
			cookies,
			locals,
			fetch,
			`terminal/${Number(form.get('terminal_id'))}`,
			{
				method: 'DELETE'
			}
		);
		if (!response.ok)
			return fail(response.status, { error: 'Terminal konnte nicht gelöscht werden.' });
		return { message: 'Terminal gelöscht.' };
	}
};
