import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import BestellTabelle from './BestellTabelle.svelte';
import type { BestellPosition } from './bestellung.svelte.js';

function row(n: number): BestellPosition {
	return {
		ref: `r${n}`,
		artikel_id: n,
		artikel_name: `Artikel ${n}`,
		artikel_nr: `A${n}`,
		lieferant_name: 'Hof',
		lieferant_kurzname: 'HOF',
		vk_preis: 2.5,
		vpe: 6,
		beliebtheit: 2,
		stueckzahl: 6
	};
}

describe('BestellTabelle.svelte', () => {
	it('keeps known rows when a row is added', async () => {
		const { rerender } = await render(BestellTabelle, {
			positionen: [row(1), row(2)],
			onremove: () => {}
		});
		await expect.element(page.getByText('Artikel 1')).toBeInTheDocument();

		await rerender({ positionen: [row(1), row(2), row(3)], onremove: () => {} });

		await expect.element(page.getByText('Artikel 3')).toBeInTheDocument();
		await expect.element(page.getByText('Artikel 1')).toBeInTheDocument();
	});

	it('drops a removed row', async () => {
		const { rerender } = await render(BestellTabelle, {
			positionen: [row(1), row(2)],
			onremove: () => {}
		});
		await rerender({ positionen: [row(2)], onremove: () => {} });

		await expect.element(page.getByText('Artikel 1')).not.toBeInTheDocument();
		await expect.element(page.getByText('Artikel 2')).toBeInTheDocument();
	});
});
