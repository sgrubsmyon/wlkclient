import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WarenkorbStore } from './warenkorb.svelte.js';
import type { Artikel, Position } from './types.js';

const artikel: Artikel = {
	artikel_id: 1,
	artikel_nr: 'A1',
	artikel_name: 'Apfel',
	kurzname: null,
	barcode: '123',
	vk_preis: 2.5,
	vpe: 6,
	beliebtheit: 2,
	kommentare: null,
	variabler_preis: false,
	sortiment: true,
	lieferant_name: 'Hof',
	lieferant_kurzname: 'HOF',
	produktgruppen_name: 'Obst',
	pfand_artikel_id: 9,
	pfand_wert: 0.5
};

function row(overrides: Partial<Position> = {}): Position {
	return {
		ref: 'r1',
		parent_ref: null,
		kind: 'artikel',
		artikel_id: 1,
		artikel_name: 'Apfel',
		kurzname: null,
		lieferant_name: 'Hof',
		lieferant_kurzname: 'HOF',
		artikel_nr: 'A1',
		stueckzahl: 1,
		einzelpreis: 2.5,
		ges_preis: 2.5,
		mwst_satz: 0.07,
		variabler_preis: false,
		rabatt_id: null,
		rabatt_absolut: null,
		hat_rabatt: false,
		gutschein_nr: null,
		...overrides
	};
}

const calls: { url: string; body: unknown }[] = [];
let responses: Record<string, unknown>;
let storage: Map<string, string>;

function localStore() {
	return {
		getItem: (key: string) => storage.get(key) ?? null,
		setItem: (key: string, value: string) => storage.set(key, String(value)),
		removeItem: (key: string) => storage.delete(key),
		clear: () => storage.clear()
	};
}

beforeEach(() => {
	calls.length = 0;
	responses = {};
	storage = new Map();
	vi.stubGlobal('localStorage', localStore());
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
			const key = Object.keys(responses).find((path) => url.includes(path));
			const body = key ? responses[key] : [];
			return new Response(JSON.stringify(body), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});
		})
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('WarenkorbStore', () => {
	it('appends the returned rows, including Pfand', async () => {
		responses['warenkorb/hinzufuegen'] = [
			row(),
			row({ ref: 'r1-pfand-1', parent_ref: 'r1', kind: 'pfand', artikel_id: 9, ges_preis: 0.5 })
		];
		responses['tse/transaction/start'] = { transaction_id: 7 };
		responses['warenkorb/summen'] = {
			zwischensumme: 3,
			rabatte: 0,
			zu_zahlen: 3,
			mwst: [],
			rueckgeld: null
		};

		const store = new WarenkorbStore();
		await store.add(artikel, 'normal');

		expect(store.positionen).toHaveLength(2);
		expect(store.positionen[1].kind).toBe('pfand');
		expect(store.tseTransactionId).toBe(7);
		expect(store.summen?.zu_zahlen).toBe(3);
	});

	it('negates the rows for Rückgabe and drops the Pfand child', async () => {
		responses['warenkorb/hinzufuegen'] = [
			row(),
			row({ ref: 'r1-pfand-1', parent_ref: 'r1', kind: 'pfand', artikel_id: 9 })
		];
		const store = new WarenkorbStore();
		await store.add(artikel, 'rueckgabe');

		expect(store.positionen).toHaveLength(1);
		expect(store.positionen[0].kind).toBe('rueckgabe');
		expect(store.positionen[0].ges_preis).toBe(-2.5);
	});

	it('re-requests the parent row with the new quantity', async () => {
		responses['warenkorb/hinzufuegen'] = [row()];
		const store = new WarenkorbStore();
		await store.add(artikel, 'normal');

		responses['warenkorb/hinzufuegen'] = [row({ stueckzahl: 3, ges_preis: 7.5, einzelpreis: 2.5 })];
		await store.changeQuantity('r1', 3);

		const addCall = calls.filter((call) => call.url.includes('hinzufuegen')).at(-1);
		expect(addCall?.body).toMatchObject({ artikel_id: 1, stueckzahl: 3 });
		expect(store.positionen[0].stueckzahl).toBe(3);
	});

	it('removes the source row together with its children and toggles selection', async () => {
		responses['warenkorb/hinzufuegen'] = [
			row(),
			row({ ref: 'r1-pfand-1', parent_ref: 'r1', kind: 'pfand', artikel_id: 9 })
		];
		const store = new WarenkorbStore();
		await store.add(artikel, 'normal');

		store.toggleSelected('r1');
		expect(store.isSelected('r1')).toBe(true);
		store.toggleSelected('r1');
		expect(store.isSelected('r1')).toBe(false);

		store.toggleSelected('r1');
		await store.remove('r1');
		expect(store.positionen).toHaveLength(0);
		expect(store.selected).toHaveLength(0);
	});

	it('inserts discount rows below the selected article', async () => {
		responses['warenkorb/hinzufuegen'] = [row({ ges_preis: 10, einzelpreis: 10 })];
		const store = new WarenkorbStore();
		await store.add(artikel, 'normal');
		store.toggleSelected('r1');

		responses['warenkorb/rabatt'] = [
			row({ ges_preis: 10, einzelpreis: 10, rabatt_absolut: 1, hat_rabatt: true }),
			row({
				ref: 'r1-rabatt-1',
				parent_ref: 'r1',
				kind: 'rabatt',
				ges_preis: -1,
				einzelpreis: -1
			})
		];
		await store.applyRabatt({ art: 'relativ', wert: 0.1 });

		expect(store.positionen.map((position) => position.kind)).toEqual(['artikel', 'rabatt']);
		expect(store.positionen[0].rabatt_absolut).toBe(1);
		expect(store.saleDetails()).toEqual([{ artikel_id: 1, stueckzahl: 1, rabatt_absolut: 1 }]);
	});

	it('sends the sale payload and resets the cart', async () => {
		responses['warenkorb/hinzufuegen'] = [row()];
		const store = new WarenkorbStore();
		await store.add(artikel, 'normal');
		store.addGutschein(5, 3, 10);
		store.staged = true;
		responses['verkauf/'] = { beleg_nr: 42, change: 16, ec_warning: null };

		const verkauf = await store.abschliessen({
			ecZahlung: false,
			kundeGibt: 20,
			anzahlungBetrag: null,
			anzahlungAufloesenNr: null
		});

		const saleCall = calls.find((call) => call.url.endsWith('/verkauf/'));
		expect(saleCall?.body).toMatchObject({
			ec_zahlung: false,
			kunde_gibt: 20,
			gutschein_einloesung_nr: 5,
			gutschein_einloesung_betrag: 3,
			verkauf_details: [{ artikel_id: 1, stueckzahl: 1 }]
		});
		expect(verkauf.beleg_nr).toBe(42);
		expect(store.positionen).toHaveLength(0);
		expect(store.gutschein).toBeNull();
	});

	it('claims the shown voucher number and offsets a second voucher', async () => {
		responses['warenkorb/hinzufuegen'] = [
			row({ artikel_nr: 'GUTSCHEIN', variabler_preis: true, gutschein_nr: 200 })
		];
		const store = new WarenkorbStore();
		await store.add(artikel, 'normal');
		responses['warenkorb/hinzufuegen'] = [
			row({ ref: 'r2', artikel_nr: 'GUTSCHEIN', variabler_preis: true, gutschein_nr: 201 })
		];
		await store.add(artikel, 'normal');

		const calls2 = calls.filter((call) => call.url.endsWith('/hinzufuegen'));
		expect(calls2.map((call) => call.body)).toMatchObject([
			{ gutschein_offset: 0 },
			{ gutschein_offset: 1 }
		]);
		expect(store.saleDetails()).toMatchObject([
			{ artikel_id: 1, gutschein_nr: 200 },
			{ artikel_id: 1, gutschein_nr: 201 }
		]);
	});

	it('cancels a voucher redemption by removing its row', async () => {
		responses['warenkorb/hinzufuegen'] = [row()];
		const store = new WarenkorbStore();
		await store.add(artikel, 'normal');
		store.addGutschein(5, 3, 10);
		expect(store.positionen).toHaveLength(2);

		await store.remove('gutschein-einloesung');

		expect(store.positionen.map((position) => position.kind)).toEqual(['artikel']);
		expect(store.gutschein).toBeNull();
	});

	it('persists and restores the cart of the same day', async () => {
		responses['warenkorb/hinzufuegen'] = [
			row(),
			row({ ref: 'r1-pfand-1', parent_ref: 'r1', kind: 'pfand', artikel_id: 9 })
		];
		responses['warenkorb/summen'] = {
			zwischensumme: 3,
			rabatte: 0,
			zu_zahlen: 3,
			mwst: [],
			rueckgeld: null
		};
		const store = new WarenkorbStore();
		await store.add(artikel, 'normal');
		store.toggleSelected('r1');
		store.tseTransactionId = 42;
		store.persist();
		expect(storage.size).toBe(1);

		const restored = new WarenkorbStore();
		await restored.restore();
		expect(restored.positionen).toHaveLength(2);
		expect(restored.isSelected('r1')).toBe(true);
		expect(restored.tseTransactionId).toBe(42);
		expect(restored.summen?.zu_zahlen).toBe(3);
	});

	it('drops a cart from an earlier day', async () => {
		storage.set(
			'wlk-warenkorb',
			JSON.stringify({ datum: '2000-01-01', positionen: [row()], selected: [] })
		);
		const store = new WarenkorbStore();
		await store.restore();
		expect(store.positionen).toHaveLength(0);
		expect(storage.size).toBe(0);
	});

	it('removes the saved cart when cleared or sold', async () => {
		responses['warenkorb/hinzufuegen'] = [row()];
		const store = new WarenkorbStore();
		await store.add(artikel, 'normal');
		store.persist();
		expect(storage.size).toBe(1);

		await store.clear();
		store.persist();
		expect(storage.size).toBe(0);
	});

	it('builds the sale payload from source rows only', async () => {
		responses['warenkorb/hinzufuegen'] = [
			row({ rabatt_absolut: 0.25 }),
			row({ ref: 'r1-rabatt-1', parent_ref: 'r1', kind: 'rabatt', ges_preis: -0.25 })
		];
		const store = new WarenkorbStore();
		await store.add(artikel, 'normal');

		expect(store.saleDetails()).toEqual([{ artikel_id: 1, stueckzahl: 1, rabatt_absolut: 0.25 }]);
	});
});
