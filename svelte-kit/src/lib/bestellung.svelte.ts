import { SvelteDate } from 'svelte/reactivity';
import { api } from '#lib/api.js';
import type { Artikel } from '#lib/types.js';

export type BestellTyp = 'LM' | 'KHW' | 'IVT' | 'FHZ';

export const BESTELL_TYPEN: BestellTyp[] = ['LM', 'KHW', 'IVT', 'FHZ'];

/** Display name of a typ; only food articles can go into the FHZ template. */
export function typName(typ: string) {
	return typ === 'FHZ' ? 'LM FHZ' : typ;
}

export type BestellPosition = {
	ref: string;
	artikel_id: number;
	artikel_name: string;
	artikel_nr: string;
	lieferant_name: string | null;
	lieferant_kurzname: string | null;
	vk_preis: number | null;
	vpe: number | null;
	beliebtheit: number | null;
	stueckzahl: number;
};

/** Colours and texts of the Java POS popularity scale (`fillBeliebtWerte`). */
export const BELIEBTHEIT: Record<number, { name: string; text: string; color: string }> = {
	[-1]: {
		name: 'ausgelistet',
		text: 'Nicht bestellen! (ausgelistet oder nicht bestellbar)',
		color: '#8b0000'
	},
	0: { name: 'keine Angabe', text: '?', color: '#808080' },
	1: {
		name: 'niedrig',
		text: 'Erst bestellen, wenn nur noch 1 Pkg. im Regal ist',
		color: '#e00000'
	},
	2: {
		name: 'mittel',
		text: 'Bestellen, wenn noch 3-4 Pkg. im Regal sind (Lager leer)',
		color: '#e0c000'
	},
	3: { name: 'hoch', text: 'Sollte immer vorrätig sein', color: '#00a000' }
};

/** Popularity of an article; unknown or missing values count as "keine Angabe". */
export function beliebtheitInfo(wert: number | null | undefined) {
	return BELIEBTHEIT[wert ?? 0] ?? BELIEBTHEIT[0];
}

export type BestellBackup = {
	bestellNr: number | null;
	/** Typ of the stored order when the draft has been moved to another typ. */
	originalTyp?: BestellTyp | null;
	jahr: number;
	kw: number;
	positionen: BestellPosition[];
};

type Gespeichert = {
	typ: BestellTyp;
	bestellungen: Partial<Record<BestellTyp, BestellBackup>>;
};

const STORAGE_KEY = 'wlk-bestellung';

/** Line total; `vk_preis` is the price the Java POS shows in the order list. */
export function gesPreis(row: BestellPosition) {
	return Math.round((row.vk_preis ?? 0) * row.stueckzahl * 100) / 100;
}

/** VPE count of a row; `null` when the article has no VPE size. */
export function vpeAnzahl(row: BestellPosition) {
	return row.vpe && row.vpe > 0 ? Math.floor(row.stueckzahl / row.vpe) : null;
}

export function istVolleVpe(row: BestellPosition) {
	return !row.vpe || row.vpe <= 0 || row.stueckzahl % row.vpe === 0;
}

let refCounter = 0;

function newRef() {
	refCounter += 1;
	return `best-${Date.now().toString(36)}-${refCounter}`;
}

/** ISO year and calendar week, matching the `jahr`/`kw` columns of `bestellung`. */
function isoJahrUndKw(date: Date) {
	const day = new SvelteDate(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
	const weekday = day.getUTCDay() || 7;
	day.setUTCDate(day.getUTCDate() + 4 - weekday);
	const start = new SvelteDate(Date.UTC(day.getUTCFullYear(), 0, 1));
	return {
		jahr: day.getUTCFullYear(),
		kw: Math.ceil(((day.getTime() - start.getTime()) / 86400000 + 1) / 7)
	};
}

/** Default delivery week: the following ISO week, which may already be in the next year. */
function naechsteWoche() {
	const date = new SvelteDate();
	date.setDate(date.getDate() + 7);
	return isoJahrUndKw(date);
}

function lesen(): Gespeichert {
	try {
		const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
		if (raw && typeof raw === 'object' && raw.bestellungen) {
			return {
				typ: BESTELL_TYPEN.includes(raw.typ) ? raw.typ : 'LM',
				bestellungen: raw.bestellungen
			};
		}
	} catch {
		// ignore unavailable or broken storage
	}
	return { typ: 'LM', bestellungen: {} };
}

function schreiben(data: Gespeichert) {
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
	} catch {
		// storage disabled/full: the order just stays in memory
	}
}

/** Saved draft of a typ, if any (used by the "Bestellungen ansehen" tab). */
export function backupFuer(typ: BestellTyp): BestellBackup | null {
	return lesen().bestellungen[typ] ?? null;
}

/** Put a stored order into the draft of its typ and activate that typ. */
export function bearbeiten(typ: BestellTyp, backup: BestellBackup) {
	const data = lesen();
	data.typ = typ;
	data.bestellungen[typ] = backup;
	schreiben(data);
}

/**
 * Editing an article creates a new version with a new id and deactivates the
 * old row, so open drafts must point to the new article instead.
 */
export function artikelErsetzen(altId: number, neu: Artikel) {
	const data = lesen();
	const vpe = neu.vpe && neu.vpe > 0 ? neu.vpe : null;
	for (const backup of Object.values(data.bestellungen)) {
		if (!backup) continue;
		backup.positionen = backup.positionen.map((row) =>
			row.artikel_id === altId
				? {
						...row,
						artikel_id: neu.artikel_id,
						artikel_name: neu.artikel_name,
						artikel_nr: neu.artikel_nr,
						lieferant_name: neu.lieferant_name,
						lieferant_kurzname: neu.lieferant_kurzname,
						vk_preis: neu.vk_preis,
						vpe,
						beliebtheit: neu.beliebtheit
					}
				: row
		);
	}
	schreiben(data);
}

/**
 * Client state of a purchase order. Like the Java POS, every typ (LM/KHW/IVT)
 * has its own draft in `localStorage`, written on every change, so leaving the
 * page or closing the browser cannot lose a long order.
 */
export class BestellungStore {
	typ = $state<BestellTyp>('LM');
	bestellNr = $state<number | null>(null);
	/** Typ of the stored order; differs from `typ` after "Typ ändern". */
	originalTyp = $state<BestellTyp | null>(null);
	jahr = $state(naechsteWoche().jahr);
	kw = $state(naechsteWoche().kw);
	positionen = $state<BestellPosition[]>([]);
	restored = $state(false);
	busy = $state(false);

	get summe() {
		return this.positionen.reduce((summe, row) => summe + gesPreis(row), 0);
	}

	get anzahlPositionen() {
		return this.positionen.length;
	}

	get anzahlEinzelartikel() {
		return this.positionen.reduce((summe, row) => summe + row.stueckzahl, 0);
	}

	restore() {
		const data = lesen();
		this.typ = data.typ;
		this.uebernehmen(data.bestellungen[data.typ]);
		this.restored = true;
	}

	private uebernehmen(backup?: BestellBackup) {
		this.bestellNr = backup?.bestellNr ?? null;
		this.originalTyp = backup?.bestellNr != null ? (backup.originalTyp ?? this.typ) : null;
		this.jahr = backup?.jahr ?? naechsteWoche().jahr;
		this.kw = backup?.kw ?? naechsteWoche().kw;
		this.positionen = (backup?.positionen ?? []).map((row) => ({ ...row }));
	}

	private backup(): BestellBackup {
		return {
			bestellNr: this.bestellNr,
			originalTyp: this.originalTyp,
			jahr: this.jahr,
			kw: this.kw,
			positionen: this.positionen
		};
	}

	persist() {
		const data = lesen();
		data.typ = this.typ;
		if (!this.positionen.length && this.bestellNr == null) delete data.bestellungen[this.typ];
		else data.bestellungen[this.typ] = this.backup();
		schreiben(data);
	}

	/** Switch to the draft of another typ; the current one is kept. */
	wechselTyp(typ: BestellTyp) {
		if (typ === this.typ) return;
		this.persist();
		const data = lesen();
		this.typ = typ;
		this.uebernehmen(data.bestellungen[typ]);
	}

	/** Move the current order to another typ, overwriting that typ's draft. */
	typAendern(typ: BestellTyp) {
		if (typ === this.typ) return;
		const data = lesen();
		delete data.bestellungen[this.typ];
		this.typ = typ;
		data.typ = typ;
		data.bestellungen[typ] = this.backup();
		schreiben(data);
	}

	add(artikel: Artikel) {
		const vpe = artikel.vpe && artikel.vpe > 0 ? artikel.vpe : null;
		this.positionen = [
			...this.positionen,
			{
				ref: newRef(),
				artikel_id: artikel.artikel_id,
				artikel_name: artikel.artikel_name,
				artikel_nr: artikel.artikel_nr,
				lieferant_name: artikel.lieferant_name,
				lieferant_kurzname: artikel.lieferant_kurzname,
				vk_preis: artikel.vk_preis,
				vpe,
				beliebtheit: artikel.beliebtheit,
				// one VPE by default, like the Java POS
				stueckzahl: vpe ?? 1
			}
		];
	}

	remove(ref: string) {
		this.positionen = this.positionen.filter((row) => row.ref !== ref);
	}

	changeStueckzahl(ref: string, stueckzahl: number) {
		if (!Number.isInteger(stueckzahl) || stueckzahl < 1) return;
		this.positionen = this.positionen.map((row) =>
			row.ref === ref ? { ...row, stueckzahl } : row
		);
	}

	changeVpe(ref: string, anzahl: number) {
		const row = this.positionen.find((item) => item.ref === ref);
		if (!row || !row.vpe || row.vpe <= 0) return;
		const vpe = Math.max(1, Math.floor(anzahl));
		this.changeStueckzahl(ref, vpe * row.vpe);
	}

	/** Save to the API; an order opened for editing keeps its number (PATCH). */
	async speichern() {
		const payload = {
			typ: this.typ,
			jahr: this.jahr,
			kw: this.kw,
			details: this.positionen.map((row, index) => ({
				position: index + 1,
				artikel_id: row.artikel_id,
				stueckzahl: row.stueckzahl
			}))
		};
		this.busy = true;
		try {
			const order =
				this.bestellNr != null
					? await api<{ bestell_nr: number }>(
							`bestellung/${this.bestellNr}?typ=${this.originalTyp}`,
							{
								method: 'PATCH',
								body: JSON.stringify(payload)
							}
						)
					: await api<{ bestell_nr: number }>('bestellung/', {
							method: 'POST',
							body: JSON.stringify(payload)
						});
			this.positionen = [];
			this.bestellNr = null;
			this.originalTyp = null;
			this.persist();
			return order.bestell_nr;
		} finally {
			this.busy = false;
		}
	}
}
