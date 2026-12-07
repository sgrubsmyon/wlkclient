import config from '#lib/config.json';
import { euro } from '#lib/format.js';
import type { Position } from '#lib/types.js';

/**
 * Customer display (BA63 on a USB-to-serial adapter). The browser cannot open the
 * serial port, so the print agent writes the two text rows; see `print-agent`.
 *
 * The screen returns to the welcome text once the configured time has passed
 * after a sale and is blanked after the idle time, both in `config.json`.
 */

let willkommenTimer: ReturnType<typeof setTimeout> | undefined;
let leerTimer: ReturnType<typeof setTimeout> | undefined;
let shopName: string | null = null;

function rechts(text: string) {
	return text.padStart(config.displayBreite);
}

async function sende(lines: string[]): Promise<void> {
	try {
		await fetch(`${config.printAgentUrl}/display`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			// Intl.NumberFormat separates the amount with a non-breaking space.
			body: JSON.stringify({ lines: lines.map((line) => line.replace(/\u00a0/g, ' ')) }),
			signal: AbortSignal.timeout(2000)
		});
	} catch {
		// No agent or no display: cashiering keeps working.
	}
}

/** Show two rows and restart the idle timer that blanks the display. */
function zeige(...lines: string[]) {
	clearTimeout(willkommenTimer);
	clearTimeout(leerTimer);
	willkommenTimer = undefined;
	void sende(lines);
	leerTimer = setTimeout(() => {
		leerTimer = undefined;
		void sende(['', '']);
	}, config.displayLeerMs);
}

async function shopNameLaden(): Promise<string> {
	if (shopName != null) return shopName;
	let name = '';
	try {
		const response = await fetch('/api/shop/', { headers: { accept: 'application/json' } });
		if (response.ok) name = (await response.json()).name ?? '';
	} catch {
		// without the shop name the welcome text keeps its first row
	}
	shopName = name;
	return name;
}

/** Welcome screen, e.g. after login or once a sale is done. */
export async function willkommen(): Promise<void> {
	const name = await shopNameLaden();
	zeige('Herzlich Willkommen', name ? `im ${name}` : '');
}

/** Article row after adding to the cart or changing its quantity. */
export function zeigeArtikel(position: Position, zwischensumme: number) {
	const betrag = `${position.stueckzahl} x ${euro(position.einzelpreis)} = ${euro(position.ges_preis)}`;
	const mitZws = `${betrag}  ZWS ${euro(zwischensumme)}`;
	zeige(
		position.kurzname ?? position.artikel_name,
		mitZws.length <= config.displayBreite ? mitZws : betrag
	);
}

/** Payment step: the amount to pay, right aligned in the second row. */
export function zeigeZuZahlen(summe: number) {
	zeige('', rechts(`ZU ZAHLEN ${euro(summe)}`));
}

/** Cash payment: amount handed over and change, right aligned. */
export function zeigeKundeGibt(gibt: number, rueckgeld: number) {
	zeige(rechts(`KUNDE GIBT ${euro(gibt)}`), rechts(`RÜCKGELD ${euro(rueckgeld)}`));
}

/** After a sale: back to the welcome screen once the configured time has passed. */
export function transaktionFertig() {
	clearTimeout(willkommenTimer);
	clearTimeout(leerTimer);
	leerTimer = undefined;
	willkommenTimer = setTimeout(() => void willkommen(), config.displayWillkommenMs);
}
