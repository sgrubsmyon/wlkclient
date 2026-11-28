import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { printReceipt } from './print.js';

const calls: { url: string; init?: RequestInit }[] = [];

beforeEach(() => {
	calls.length = 0;
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			calls.push({ url, init });
			if (url.includes('/escpos')) {
				return new Response(new Uint8Array([0x1b, 0x40]), {
					status: 200,
					headers: { 'content-type': 'application/octet-stream' }
				});
			}
			return new Response(null, { status: 204 });
		})
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('printReceipt', () => {
	it('loads the receipt bytes and posts them to the local agent', async () => {
		await printReceipt(7);

		expect(calls.map((call) => call.url)).toEqual([
			'/api/verkauf/7/escpos',
			'http://127.0.0.1:9191/print'
		]);
		expect(calls[1].init?.method).toBe('POST');
		expect(new Uint8Array(calls[1].init?.body as ArrayBuffer)).toEqual(
			new Uint8Array([0x1b, 0x40])
		);
	});

	it('reports an unreachable agent without throwing an API error', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) => {
				if (url.includes('/escpos')) return new Response(new Uint8Array([1]), { status: 200 });
				throw new TypeError('connection refused');
			})
		);

		await expect(printReceipt(7)).rejects.toThrow('Druck-Agent nicht erreichbar');
	});
});
