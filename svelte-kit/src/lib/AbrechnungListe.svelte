<script lang="ts">
	import { onMount } from 'svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Alert from '#lib/Alert.svelte';
	import Modal from '#lib/Modal.svelte';
	import Toast from '#lib/Toast.svelte';
	import { api } from '#lib/api.js';
	import { downloadExport } from '#lib/download.js';
	import { euro, parseDecimal, parseTimestamp, vatLabel } from '#lib/format.js';
	import config from '#lib/config.json';
	import type {
		AbrechnungJahr,
		AbrechnungMonat,
		AbrechnungMwst,
		AbrechnungTag,
		AbrechnungVorschau,
		AbrechnungZaehlprotokoll,
		KassenstandVorschlag
	} from '#lib/types.js';

	let { kind }: { kind: 'tag' | 'monat' | 'jahr' } = $props();

	type Zeile = AbrechnungTag | AbrechnungMonat | AbrechnungJahr;

	type Spalte = {
		id: number | null;
		titel: string;
		roh: string[];
		mwst: AbrechnungMwst[];
		entnahmen?: number;
		zaehlprotokolle: AbrechnungZaehlprotokoll[];
		offen?: boolean;
	};

	type ZeileDef = {
		label: string;
		cls?: string;
		wert: (spalte: Spalte) => string;
		zelle?: (spalte: Spalte) => string | undefined;
		/** Renders a button instead of the value (edit row below the active count). */
		knopf?: (spalte: Spalte) => void;
	};

	const proSeite = config.abrechnungenProSeite;
	const einheiten = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200];

	// Coin and banknote pictures, taken from the Java POS resources.
	const geldBilder = import.meta.glob('./assets/geld/*.{gif,jpg}', {
		eager: true,
		query: '?url',
		import: 'default'
	}) as Record<string, string>;
	const geldDateien: Record<number, string> = {
		0.01: '1cent_klein.gif',
		0.02: '2cent_klein.gif',
		0.05: '5cent_klein.gif',
		0.1: '10cent_klein.gif',
		0.2: '20cent_klein.gif',
		0.5: '50cent_klein.gif',
		1: '1euro_klein.gif',
		2: '2euro_klein.gif',
		5: '5euro_neu_vorne_klein.jpg',
		10: '10euro_neu_vorne_klein.jpg',
		20: '20euro_neu_vorne_klein.jpg',
		50: '50euro_neu_vorne_klein.jpg',
		100: '100euro_klein.gif',
		200: '200euro_klein.gif'
	};

	let zeilen = $state<Zeile[]>([]);
	let vorschau = $state<AbrechnungVorschau | null>(null);
	let seite = $state(1);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let meldung = $state<string | null>(null);
	let von = $state('');
	let bis = $state('');

	let zaehlenOffen = $state(false);
	/** Settlement whose active count protocol is being edited; null = new count. */
	let bearbeitenTagId = $state<number | null>(null);
	let bearbeitenSoll = $state(0);
	let anzahl = $state<number[]>(einheiten.map(() => 0));
	let kommentar = $state('');
	let busy = $state(false);
	let exportAuftrag = $state<string | null>(null);
	let exportHinweis = $state<string | null>(null);
	let resetOffen = $state(false);
	/** Settlement just created: its ODS is offered for printing once the reset dialog is done. */
	let druckAuftragId = $state<number | null>(null);
	let vorschlag = $state<KassenstandVorschlag | null>(null);
	let neuerKassenstand = $state('');
	let resetBusy = $state(false);
	let resetError = $state<string | null>(null);

	async function exportieren(spalte: Spalte) {
		exportAuftrag = spalte.titel;
		error = null;
		try {
			await downloadExport(`export/abrechnung/${kind}/${spalte.id}/ods`);
			exportHinweis = `Abrechnung ${spalte.titel} exportiert.`;
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			exportAuftrag = null;
		}
	}

	function zeitpunktText(value: string) {
		return parseTimestamp(value).toLocaleString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			year: '2-digit',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function monatText(value: string) {
		return new Date(value).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
	}

	/** Column title of a day: "Mi, 23.12.2026, 10:51". */
	function tagTitel(value: string) {
		const zeitpunkt = parseTimestamp(value);
		const wochentag = zeitpunkt.toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2);
		const datum = zeitpunkt.toLocaleDateString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			year: 'numeric'
		});
		const uhrzeit = zeitpunkt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
		return `${wochentag}, ${datum}, ${uhrzeit}`;
	}

	function spalteFuer(zeile: Zeile): Spalte {
		if (kind === 'tag') {
			const tag = zeile as AbrechnungTag;
			return {
				id: tag.id,
				titel: tagTitel(tag.zeitpunkt),
				roh: [
					String(tag.id),
					zeitpunktText(tag.zeitpunkt),
					zeitpunktText(tag.zeitpunkt_real),
					tag.kassenstand_id == null ? '–' : String(tag.kassenstand_id),
					tag.username ?? '–',
					String(tag.beleg_nr_von),
					String(tag.beleg_nr_bis),
					tag.last_tse_sig_counter == null ? '–' : String(tag.last_tse_sig_counter),
					tag.z_kasse_id
				],
				mwst: tag.mwst,
				entnahmen: tag.entnahmen,
				zaehlprotokolle: tag.zaehlprotokolle
			};
		}
		if (kind === 'monat') {
			const monat = zeile as AbrechnungMonat;
			return {
				id: monat.id,
				titel: monatText(monat.monat),
				roh: [
					String(monat.id),
					monatText(monat.monat),
					String(monat.abrechnung_tag_id_von),
					String(monat.abrechnung_tag_id_bis)
				],
				mwst: monat.mwst,
				zaehlprotokolle: []
			};
		}
		const jahr = zeile as AbrechnungJahr;
		return {
			id: jahr.id,
			titel: String(jahr.jahr),
			roh: [
				String(jahr.id),
				String(jahr.jahr),
				String(jahr.abrechnung_tag_id_von),
				String(jahr.abrechnung_tag_id_bis)
			],
			mwst: jahr.mwst,
			zaehlprotokolle: []
		};
	}

	function vorschauSpalte(preview: AbrechnungVorschau): Spalte {
		const nummer = (value: number | null) => (value == null ? '–' : String(value));
		return {
			id: null,
			titel:
				preview.beleg_nr_von == null
					? 'Offen'
					: `Offen (Nr. ${preview.beleg_nr_von}–${preview.beleg_nr_bis})`,
			roh: [
				'–',
				'–',
				'–',
				'–',
				'–',
				nummer(preview.beleg_nr_von),
				nummer(preview.beleg_nr_bis),
				'–',
				'–'
			],
			mwst: preview.mwst,
			entnahmen: preview.entnahmen,
			zaehlprotokolle: [],
			offen: true
		};
	}

	const spalten = $derived.by(() => {
		const liste: Spalte[] = [];
		if (kind === 'tag' && vorschau?.open) liste.push(vorschauSpalte(vorschau));
		for (const zeile of zeilen) liste.push(spalteFuer(zeile));
		return liste;
	});

	const rohLabels = $derived(
		kind === 'tag'
			? [
					'Laufende Nr. (Z_NR)',
					'Zeitpunkt',
					'Zeitpunkt (real)',
					'Kassenstand-ID',
					'Benutzername',
					'Beleg-Nr. von',
					'Beleg-Nr. bis',
					'Letzter TSE-Signaturzähler',
					'Kassen-ID'
				]
			: kind === 'monat'
				? ['Laufende Nr. (Z_NR)', 'Monat', 'Tagesabrechnung von', 'Tagesabrechnung bis']
				: ['Laufende Nr. (Z_NR)', 'Jahr', 'Tagesabrechnung von', 'Tagesabrechnung bis']
	);

	const mwstSaetze = $derived(
		[...new Set(spalten.flatMap((spalte) => spalte.mwst.map((m) => m.mwst_satz)))].sort(
			(a, b) => a - b
		)
	);

	const zaehlprotokolleAnzahl = $derived(
		Math.max(0, ...spalten.map((spalte) => spalte.zaehlprotokolle.length))
	);

	const zaehlEinheiten = $derived(
		[
			...new Set(
				spalten.flatMap((spalte) =>
					spalte.zaehlprotokolle.flatMap((protokoll) =>
						protokoll.details.map((detail) => detail.einheit)
					)
				)
			)
		].sort((a, b) => a - b)
	);

	// Mirrors AbrechnungenTag.fillDataArrayColumn: the count protocols are listed
	// below the export row, the newest first, inactive ones greyed out.
	function zaehlprotokollZeilen(defs: ZeileDef[], index: number) {
		const protokoll = (spalte: Spalte) => spalte.zaehlprotokolle[index];
		const inaktiv = index > 0;
		const basis = inaktiv ? 'inaktiv' : undefined;
		const zelle = (spalte: Spalte): string | undefined =>
			inaktiv || !protokoll(spalte) ? 'inaktiv' : undefined;
		const push = (label: string, wert: (proto: AbrechnungZaehlprotokoll) => string) =>
			defs.push({
				label,
				cls: basis,
				zelle,
				wert: (spalte) => {
					const proto = protokoll(spalte);
					return proto ? wert(proto) : '';
				}
			});

		defs.push({
			label: inaktiv ? 'Inaktives Zählprotokoll' : 'Aktives Zählprotokoll',
			cls: inaktiv ? 'inaktiv zaehl-titel' : 'zaehl-titel',
			zelle,
			wert: () => ''
		});
		push('Zeitpunkt', (proto) => zeitpunktText(proto.zeitpunkt));
		for (const einheit of zaehlEinheiten) {
			push(`${euro(einheit)}, Anzahl =`, (proto) => {
				const detail = proto.details.find((d) => d.einheit === einheit);
				return detail ? String(detail.anzahl) : '';
			});
		}
		push('Zähl-Kassenstand', (proto) => euro(proto.summe));
		push('Soll-Kassenstand', (proto) =>
			proto.soll_kassenstand == null ? '' : euro(proto.soll_kassenstand)
		);
		defs.push({
			label: 'Differenz',
			cls: basis,
			wert: (spalte) => {
				const proto = protokoll(spalte);
				return proto?.differenz == null ? '' : euro(proto.differenz);
			},
			zelle: (spalte) => {
				if (inaktiv) return 'inaktiv';
				const proto = protokoll(spalte);
				if (!proto || proto.differenz == null) return 'inaktiv';
				return Math.abs(proto.differenz) < 0.005 ? 'gut' : 'schlecht';
			}
		});
		push('Bar-Tageseinnahmen', (proto) =>
			proto.tageseinnahmen == null ? '' : euro(proto.tageseinnahmen)
		);
		defs.push({
			label: 'Kommentar',
			cls: basis ? `${basis} kommentar-zeile` : 'kommentar-zeile',
			zelle,
			wert: (spalte) => protokoll(spalte)?.kommentar ?? ''
		});
		// Like Java: the edit button sits directly below the active protocol's comment.
		if (!inaktiv) {
			defs.push({ label: '', wert: () => '', knopf: (spalte) => oeffneBearbeitung(spalte) });
		}
	}

	const zeilenDefs = $derived.by(() => {
		const defs: ZeileDef[] = rohLabels.map((label, index) => ({
			label,
			wert: (spalte) => spalte.roh[index] ?? ''
		}));
		const summen = (spalte: Spalte) => {
			const brutto = spalte.mwst.reduce((total, m) => total + m.mwst_netto + m.mwst_betrag, 0);
			const bar = spalte.mwst.reduce((total, m) => total + m.bar_brutto, 0);
			return [brutto, bar, brutto - bar];
		};
		['Gesamt Brutto', 'Gesamt Bar Brutto', 'Gesamt EC Brutto'].forEach((label, index) =>
			defs.push({ label, wert: (spalte) => euro(summen(spalte)[index]) })
		);
		for (const satz of mwstSaetze) {
			const mwst = (spalte: Spalte) => spalte.mwst.find((m) => m.mwst_satz === satz);
			defs.push(
				{
					label: `${vatLabel(satz)} Brutto`,
					wert: (spalte) => {
						const row = mwst(spalte);
						return euro(row ? row.mwst_netto + row.mwst_betrag : 0);
					}
				},
				{
					label: `${vatLabel(satz)} Netto`,
					wert: (spalte) => euro(mwst(spalte)?.mwst_netto)
				},
				{
					label: `${vatLabel(satz)} Betrag`,
					wert: (spalte) => euro(mwst(spalte)?.mwst_betrag)
				}
			);
		}
		// Cancelled receipts and returned articles; blue when the day has any.
		for (const feld of ['storno', 'retouren'] as const) {
			for (const satz of mwstSaetze) {
				const wert = (spalte: Spalte) => spalte.mwst.find((m) => m.mwst_satz === satz)?.[feld] ?? 0;
				defs.push({
					label: `${feld === 'storno' ? 'Storno' : 'Retouren'} (${vatLabel(satz)})`,
					wert: (spalte) => euro(wert(spalte)),
					zelle: (spalte) => (wert(spalte) !== 0 ? 'blau' : undefined)
				});
			}
		}
		// Cash withdrawals of the settled period (daily settlements only, like Java).
		if (kind === 'tag') {
			defs.push({
				label: 'Entnahmen',
				wert: (spalte) => euro(spalte.entnahmen),
				zelle: (spalte) => (spalte.entnahmen !== 0 ? 'rot' : undefined)
			});
		}
		return defs;
	});

	// The Zählprotokoll sits below the export row of the settlements.
	const zaehlZeilenDefs = $derived.by(() => {
		const defs: ZeileDef[] = [];
		for (let index = 0; index < zaehlprotokolleAnzahl; index++) {
			zaehlprotokollZeilen(defs, index);
		}
		return defs;
	});

	async function lade() {
		loading = true;
		error = null;
		try {
			let pfad = `abrechnung/${kind}/?desc=true&offset=${(seite - 1) * proSeite}&limit=${proSeite}`;
			if (von) pfad += `&von=${von}`;
			if (bis) pfad += `&bis=${bis}`;
			zeilen = await api<Zeile[]>(pfad);
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
			zeilen = [];
		} finally {
			loading = false;
		}
	}

	async function ladeVorschau() {
		if (kind !== 'tag') return;
		try {
			vorschau = await api<AbrechnungVorschau>('abrechnung/tag/vorschau');
		} catch {
			vorschau = null;
		}
	}

	function filterAnwenden() {
		seite = 1;
		void lade();
	}

	function blaettern(richtung: number) {
		seite += richtung;
		void lade();
	}

	function oeffneZaehlung() {
		bearbeitenTagId = null;
		anzahl = einheiten.map(() => 0);
		kommentar = '';
		error = null;
		zaehlenOffen = true;
	}

	/** Edit the active Zählprotokoll: a new one replaces it (Java `setZaehlprotokollInactive`). */
	function oeffneBearbeitung(spalte: Spalte) {
		const proto = spalte.zaehlprotokolle[0];
		if (!proto || spalte.id == null) return;
		bearbeitenTagId = spalte.id;
		bearbeitenSoll = proto.soll_kassenstand ?? 0;
		anzahl = einheiten.map(
			(einheit) => proto.details.find((detail) => detail.einheit === einheit)?.anzahl ?? 0
		);
		kommentar = proto.kommentar ?? '';
		error = null;
		zaehlenOffen = true;
	}

	const gezaehlt = $derived(
		einheiten.reduce((summe, einheit, i) => summe + einheit * (anzahl[i] || 0), 0)
	);
	const soll = $derived(
		bearbeitenTagId == null ? (vorschau?.expected_balance ?? 0) : bearbeitenSoll
	);

	const zaehlDetails = $derived(
		einheiten
			.map((einheit, i) => ({ anzahl: anzahl[i] || 0, einheit }))
			.filter((detail) => detail.anzahl > 0)
	);

	async function zaehlprotokollSpeichern() {
		if (bearbeitenTagId == null) return;
		if (!confirm('Bitte genau prüfen, ob die Eingaben stimmen!\n\nStimmt alles?')) return;
		busy = true;
		error = null;
		try {
			await api('zaehlprotokoll/', {
				method: 'POST',
				body: JSON.stringify({
					abrechnung_tag_id: bearbeitenTagId,
					kommentar,
					details: zaehlDetails
				})
			});
			zaehlenOffen = false;
			meldung = 'Zählprotokoll gespeichert.';
			await lade();
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			busy = false;
		}
	}

	async function tagesabrechnung() {
		if (!confirm('Bitte genau prüfen, ob die Eingaben stimmen!\n\nStimmt alles?')) return;
		busy = true;
		error = null;
		try {
			const details = zaehlDetails;
			const kassenstandVorschlag = await api<KassenstandVorschlag>(
				'kassenstand/zuruecksetzen/vorschau',
				{ method: 'POST', body: JSON.stringify(details) }
			);
			const abrechnung = await api<AbrechnungTag>('abrechnung/tag/', {
				method: 'POST',
				body: JSON.stringify({ zaehlprotokoll: { kommentar, details } })
			});
			druckAuftragId = abrechnung.id;
			zaehlenOffen = false;
			meldung = 'Tagesabrechnung gespeichert.';
			seite = 1;
			vorschlag = kassenstandVorschlag;
			neuerKassenstand = kassenstandVorschlag.soll_kassenstand.toFixed(2).replace('.', ',');
			resetError = null;
			resetOffen = true;
			await Promise.all([lade(), ladeVorschau()]);
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			busy = false;
		}
	}

	async function kassenstandSpeichern() {
		const wert = parseDecimal(neuerKassenstand);
		if (wert == null) {
			resetError = 'Bitte einen gültigen Betrag eingeben.';
			return;
		}
		resetBusy = true;
		resetError = null;
		try {
			await api('kassenstand/', {
				method: 'POST',
				body: JSON.stringify({
					neuer_kassenstand: wert,
					manuell: true,
					kommentar: 'Tagesabschluss'
				})
			});
			resetOffen = false;
			meldung = `Kassenstand auf ${euro(wert)} gesetzt.`;
			await ladeVorschau();
			void abrechnungDrucken();
		} catch (caught) {
			resetError = caught instanceof Error ? caught.message : String(caught);
		} finally {
			resetBusy = false;
		}
	}

	/** Offer the new settlement's ODS for printing, like the Java POS export. */
	async function abrechnungDrucken() {
		const id = druckAuftragId;
		if (id == null) return;
		druckAuftragId = null;
		exportAuftrag = 'Tagesabrechnung';
		try {
			await downloadExport(`export/abrechnung/tag/${id}/ods`);
			exportHinweis = 'Tagesabrechnung zum Drucken heruntergeladen.';
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			exportAuftrag = null;
		}
	}

	function resetSchliessen() {
		resetOffen = false;
		void abrechnungDrucken();
	}

	onMount(() => {
		void lade();
		void ladeVorschau();
	});
</script>

{#if meldung}
	<Toast onclose={() => (meldung = null)}>{meldung}</Toast>
{/if}
{#if exportHinweis}
	<Toast onclose={() => (exportHinweis = null)}>{exportHinweis}</Toast>
{/if}
{#if error && !zaehlenOffen}
	<Alert severity="error">{error}</Alert>
{/if}

<div class="kopf">
	<div class="filter">
		<span class="filter-label">Filtern:</span>
		<label for="von">Von:</label>
		<input id="von" type="date" bind:value={von} onchange={filterAnwenden} />
		<label for="bis">Bis:</label>
		<input id="bis" type="date" bind:value={bis} onchange={filterAnwenden} />
	</div>
	{#if kind === 'tag'}
		<div class="aktion">
			<span>Zahlen in rot werden als neue Tagesabrechnung gespeichert.</span>
			<button type="button" class="primary" disabled={!vorschau?.open} onclick={oeffneZaehlung}>
				Tagesabrechnung machen
			</button>
		</div>
	{/if}
</div>

<div class="blaettern">
	<button
		type="button"
		title="Vorherige Seite"
		disabled={seite === 1 || loading}
		onclick={() => blaettern(-1)}
	>
		<ChevronLeft size={18} />
	</button>
	<span>Seite {seite}</span>
	<button
		type="button"
		title="Nächste Seite"
		disabled={zeilen.length < proSeite || loading}
		onclick={() => blaettern(1)}
	>
		<ChevronRight size={18} />
	</button>
</div>

{#if loading}
	<p class="hinweis">Lade Abrechnungen…</p>
{:else if spalten.length === 0}
	<p class="hinweis">Keine Abrechnungen vorhanden.</p>
{:else}
	<div class="tabelle">
		<table>
			<thead>
				<tr>
					<th></th>
					{#each spalten as spalte (spalte.id ?? 'offen')}
						<th class:offen={spalte.offen}>{spalte.titel}</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each zeilenDefs as zeile, index (`${index}-${zeile.label}`)}
					<tr class={zeile.cls}>
						<th scope="row">{zeile.label}</th>
						{#each spalten as spalte (spalte.id ?? 'offen')}
							<td class={zeile.zelle?.(spalte) ?? ''} class:offen={spalte.offen}>
								{zeile.wert(spalte)}
							</td>
						{/each}
					</tr>
				{/each}
				<tr>
					<th scope="row"></th>
					{#each spalten as spalte (spalte.id ?? 'offen')}
						<td>
							{#if spalte.id != null}
								<button
									type="button"
									class="primary"
									disabled={exportAuftrag !== null}
									onclick={() => exportieren(spalte)}
								>
									Exportieren
								</button>
							{/if}
						</td>
					{/each}
				</tr>
				{#each zaehlZeilenDefs as zeile, index (`zaehl-${index}-${zeile.label}`)}
					<tr class={zeile.cls}>
						<th scope="row">{zeile.label}</th>
						{#each spalten as spalte (spalte.id ?? 'offen')}
							<td class={zeile.zelle?.(spalte) ?? ''} class:offen={spalte.offen}>
								{#if zeile.knopf && spalte.id != null && spalte.zaehlprotokolle.length}
									<button type="button" class="primary" onclick={() => zeile.knopf?.(spalte)}>
										Bearbeiten
									</button>
								{:else}
									{zeile.wert(spalte)}
								{/if}
							</td>
						{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<Modal
	open={zaehlenOffen}
	title={bearbeitenTagId == null ? 'Tagesabrechnung machen' : 'Bearbeitung des Kassenbestands'}
	onclose={() => (zaehlenOffen = false)}
>
	{#if error}
		<Alert severity="error">{error}</Alert>
	{/if}
	<p>Bitte den Kassenbestand zählen.</p>
	<div class="zaehlung">
		{#each einheiten as einheit, index (einheit)}
			<div class="zaehl-zeile">
				<img class="geld" src={geldBilder[`./assets/geld/${geldDateien[einheit]}`]} alt="" />
				<span class="einheit">{euro(einheit)}</span>
				<button
					type="button"
					title="Weniger"
					onclick={() => (anzahl[index] = Math.max(0, (anzahl[index] || 0) - 1))}
				>
					<Minus size={16} />
				</button>
				<input type="number" min="0" step="1" inputmode="numeric" bind:value={anzahl[index]} />
				<button
					type="button"
					title="Mehr"
					onclick={() => (anzahl[index] = (anzahl[index] || 0) + 1)}
				>
					<Plus size={16} />
				</button>
				<span class="summe">{euro(einheit * (anzahl[index] || 0))}</span>
			</div>
		{/each}
	</div>
	<div class="differenz">
		<div><span>Gezählt:</span><span>{euro(gezaehlt)}</span></div>
		<div><span>Soll-Kassenstand:</span><span>{euro(soll)}</span></div>
		<div><strong>Differenz:</strong><strong>{euro(gezaehlt - soll)}</strong></div>
	</div>
	<label class="kommentar">
		<span>Kommentar:</span>
		<textarea
			rows="3"
			bind:value={kommentar}
			placeholder={bearbeitenTagId == null
				? 'Bitte eingeben: Was ist der Grund für die Differenz? Wenn die Differenz 0,00 € ist, dann einfach „Kasse stimmt“, „passt“ o.ä. eintragen'
				: 'Bitte eingeben: Was ist der Grund für diese Änderung? Und ggf.: Was ist der Grund für die verbleibende Differenz?'}
		></textarea>
	</label>
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={() => (zaehlenOffen = false)}>Abbrechen</button
		>
		<button
			type="button"
			class="primary"
			disabled={busy || !kommentar.trim()}
			onclick={bearbeitenTagId == null ? tagesabrechnung : zaehlprotokollSpeichern}
		>
			Speichern
		</button>
	</div>
</Modal>

<Modal open={resetOffen} title="Kassenstand zurücksetzen" onclose={resetSchliessen}>
	{#if resetError}
		<Alert severity="error">{resetError}</Alert>
	{/if}
	{#if vorschlag}
		<p>
			Der Kassenstand soll auf <strong>{euro(vorschlag.soll_kassenstand)}</strong> gebracht werden ({euro(
				vorschlag.soll_scheine
			)} in Scheinen, {euro(vorschlag.soll_muenzen)} in Münzen).
		</p>
		<p>
			Gezählt: <strong>{euro(vorschlag.gezaehlt_kassenstand)}</strong>
			({euro(vorschlag.gezaehlt_scheine)} in Scheinen, {euro(vorschlag.gezaehlt_muenzen)} in Münzen).
		</p>
		{#if vorschlag.entnahme > 0}
			<p><strong>{euro(vorschlag.entnahme)} aus der Kasse entnehmen.</strong></p>
		{:else if vorschlag.entnahme < 0}
			<p>
				<strong>{euro(-vorschlag.entnahme)} aus der Wechselgeldkasse in die Kasse geben.</strong>
			</p>
		{/if}
		{#if vorschlag.tausch > 0}
			<p>
				{euro(vorschlag.tausch)} in Scheinen aus der Kasse nehmen und mit Münzgeld aus der Wechselgeldkasse
				tauschen.
			</p>
		{:else if vorschlag.tausch < 0}
			<p>
				{euro(-vorschlag.tausch)} in Münzen aus der Kasse nehmen und mit Scheingeld aus der Wechselgeldkasse
				tauschen.
			</p>
		{/if}
		{#if vorschlag.scheine_delta < 0}
			<p>Danach {euro(-vorschlag.scheine_delta)} Scheingeld entnehmen.</p>
		{:else if vorschlag.scheine_delta > 0}
			<p>Danach {euro(vorschlag.scheine_delta)} Scheingeld aus der Wechselgeldkasse auffüllen.</p>
		{/if}
		{#if vorschlag.muenzen_delta < 0}
			<p>Danach {euro(-vorschlag.muenzen_delta)} Münzgeld entnehmen.</p>
		{:else if vorschlag.muenzen_delta > 0}
			<p>Danach {euro(vorschlag.muenzen_delta)} Münzgeld aus der Wechselgeldkasse auffüllen.</p>
		{/if}
	{/if}
	<label class="kommentar">
		<span>Neuer Kassenstand:</span>
		<input type="text" inputmode="decimal" bind:value={neuerKassenstand} />
	</label>
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={resetSchliessen}>Abbrechen</button>
		<button type="button" class="primary" disabled={resetBusy} onclick={kassenstandSpeichern}>
			Speichern
		</button>
	</div>
</Modal>

{#if exportAuftrag}
	<div class="export" role="status" aria-live="polite">
		<span>ODS-Export für Abrechnung {exportAuftrag} läuft…</span>
		<progress></progress>
	</div>
{/if}

<style>
	.kopf {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 0.75rem;
	}

	.filter {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.filter-label {
		font-weight: 700;
	}

	.filter input {
		padding: 0.3rem 0.4rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	.aktion {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		font-size: 0.9rem;
	}

	/* The export and Tagesabrechnung buttons share one look. */
	button.primary {
		padding: 0.25rem 0.6rem;
		border: none;
		border-radius: 0.375rem;
		background-color: var(--primary);
		color: #000;
		text-decoration: none;
		cursor: pointer;
	}

	button.primary:disabled {
		opacity: 0.5;
		cursor: default;
	}

	/* The main action is the same button, a bit larger. */
	.aktion button.primary {
		padding: 0.45rem 1rem;
		font-size: 1rem;
		font-weight: 700;
	}

	.blaettern {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin-top: 0.75rem;
		margin-bottom: 0.75rem;
	}

	.export {
		position: fixed;
		right: 1rem;
		bottom: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 18rem;
		padding: 0.75rem 1rem;
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		background-color: var(--surface);
		box-shadow: 0 4px 12px rgb(0 0 0 / 0.15);
		z-index: 50;
	}

	.export progress {
		width: 100%;
	}

	.tabelle {
		overflow: auto;
		padding-right: 0.5rem;
	}

	table {
		border-collapse: collapse;
		font-size: 0.9rem;
	}

	th,
	td {
		padding: 0.35rem 0.6rem;
		border: 1px solid var(--border);
		white-space: nowrap;
	}

	tbody th[scope='row'] {
		text-align: left;
		font-weight: 700;
	}

	thead th {
		background-color: var(--surface);
	}

	td {
		text-align: right;
	}

	/* Long comments wrap instead of widening their column. */
	tr.kommentar-zeile td {
		white-space: normal;
		overflow-wrap: anywhere;
		min-width: 10rem;
		text-align: left;
	}

	.offen {
		color: var(--alert-error);
	}

	:global(body[data-theme='dark']) .offen {
		color: color-mix(in srgb, var(--alert-error) 40%, white);
	}

	tr.zaehl-titel th {
		font-style: italic;
	}

	tr.inaktiv th,
	td.inaktiv {
		color: #808080;
	}

	td.gut {
		color: var(--alert-success);
		font-weight: 700;
	}

	td.schlecht {
		color: var(--alert-error);
		font-weight: 700;
	}

	td.blau {
		color: var(--selection);
		font-weight: 700;
	}

	:global(body[data-theme='dark']) td.blau {
		color: color-mix(in srgb, var(--selection) 40%, white);
	}

	td.rot {
		color: var(--alert-error);
		font-weight: 700;
	}

	:global(body[data-theme='dark']) td.rot {
		color: color-mix(in srgb, var(--alert-error) 40%, white);
	}

	:global(body[data-theme='dark']) td.gut {
		color: color-mix(in srgb, var(--alert-success) 40%, white);
	}

	:global(body[data-theme='dark']) td.schlecht {
		color: color-mix(in srgb, var(--alert-error) 40%, white);
	}

	.hinweis {
		margin: 0;
		font-size: 0.9rem;
		opacity: 0.7;
	}

	.blaettern button,
	.zaehl-zeile button {
		display: grid;
		place-items: center;
		width: 1.8rem;
		height: 1.8rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background-color: var(--surface);
		color: var(--text);
		cursor: pointer;
	}

	.blaettern button:disabled,
	.zaehl-zeile button:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.zaehlung {
		display: grid;
		grid-template-columns: repeat(2, minmax(16rem, 1fr));
		grid-template-rows: repeat(8, auto);
		grid-auto-flow: column;
		gap: 0.25rem 1rem;
		margin: 0.75rem 0;
	}

	@media (max-width: 700px) {
		.zaehlung {
			grid-template-columns: 1fr;
			grid-template-rows: none;
			grid-auto-flow: row;
		}
	}

	.zaehl-zeile {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	.zaehl-zeile .geld {
		flex-shrink: 0;
		width: 3.75rem;
		height: 2.25rem;
		object-fit: contain;
	}

	.zaehl-zeile .einheit {
		width: 4rem;
	}

	.zaehl-zeile button {
		width: 1.5rem;
		height: 1.5rem;
	}

	.zaehl-zeile input {
		width: 2.75rem;
		padding: 0.15rem 0.35rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
		text-align: right;
		/* The +/- buttons replace the native spinner arrows. */
		appearance: textfield;
	}

	.zaehl-zeile input::-webkit-inner-spin-button,
	.zaehl-zeile input::-webkit-outer-spin-button {
		-webkit-appearance: none;
		margin: 0;
	}

	/* Fixed width keeps the dialog from jumping while counting; 100 of the
	   largest denomination still fit (20.000,00 €). */
	.zaehl-zeile .summe {
		flex-shrink: 0;
		margin-left: auto;
		width: 5.5rem;
		font-size: 0.85rem;
		text-align: right;
		white-space: nowrap;
	}

	.differenz {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--text);
		border-radius: 0.5rem;
	}

	.differenz div {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}

	.kommentar {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		margin-top: 0.75rem;
	}

	.kommentar textarea,
	.kommentar input {
		padding: 0.4rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	.kommentar textarea {
		resize: vertical;
	}

	.modal-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-top: 1rem;
	}

	.modal-actions button {
		padding: 0.4rem 1rem;
		border: none;
		border-radius: 0.375rem;
		font: inherit;
		cursor: pointer;
	}

	.modal-actions .primary {
		background-color: var(--primary);
		color: #000;
	}

	.modal-actions .primary:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.modal-actions .secondary {
		background-color: var(--border);
		color: var(--text);
	}
</style>
