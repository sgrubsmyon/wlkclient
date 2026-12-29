<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteDate } from 'svelte/reactivity';
	import Calendar from '@lucide/svelte/icons/calendar';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import FileText from '@lucide/svelte/icons/file-text';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Alert from '#lib/Alert.svelte';
	import BestellArtikel from '#lib/BestellArtikel.svelte';
	import BestellTabelle from '#lib/BestellTabelle.svelte';
	import Modal from '#lib/Modal.svelte';
	import PillGroup from '#lib/PillGroup.svelte';
	import Toast from '#lib/Toast.svelte';
	import { api } from '#lib/api.js';
	import { downloadExport, type FehlenderArtikel } from '#lib/download.js';
	import { euro } from '#lib/format.js';
	import {
		bearbeiten,
		backupFuer,
		gesPreis,
		typName,
		type BestellBackup,
		type BestellPosition,
		type BestellTyp
	} from '#lib/bestellung.svelte.js';

	type Bestellung = {
		bestell_nr: number;
		typ: string;
		bestell_datum: string;
		jahr: number;
		kw: number;
		positionen: number;
	};

	type BestellungDetail = {
		position: number;
		artikel_id: number;
		stueckzahl: number;
		artikel_name: string | null;
		artikel_nr: string | null;
		lieferant_name: string | null;
		lieferant_kurzname: string | null;
		vk_preis: number | null;
		vpe: number | null;
		beliebtheit: number | null;
	};

	type BestellungDetails = Bestellung & { details: BestellungDetail[] };

	let bestellungen = $state<Bestellung[]>([]);
	let gesamt = $state(0);
	let seite = $state(0);
	let proSeite = $state(25);
	let selected = $state<string | null>(null);
	let details = $state<BestellungDetails | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let hinweis = $state<string | null>(null);
	let loeschen = $state<Bestellung | null>(null);
	let bearbeitenAuftrag = $state<{ typ: BestellTyp; backup: BestellBackup } | null>(null);
	let exportAuftrag = $state<Bestellung | null>(null);
	let fehlende = $state<FehlenderArtikel[]>([]);
	let fehlendeOffen = $state(false);
	let busy = $state(false);
	const ansichten = [
		{ value: 'liste', label: 'Liste' },
		{ value: 'tabelle', label: 'Tabelle' }
	];
	let ansicht = $state('liste');

	let vonText = $state('');
	let bisText = $state('');
	let vonDatum = $state('');
	let bisDatum = $state('');
	let filterVon = $state<string | null>(null);
	let filterBis = $state<string | null>(null);
	let filterError = $state<string | null>(null);
	let suchText = $state('');
	let suchBegriffe = $state<string[]>([]);
	let suchTimer: ReturnType<typeof setTimeout> | undefined;

	const seiten = $derived(Math.max(1, Math.ceil(gesamt / proSeite)));

	// `bestellung` is keyed by (bestell_nr, typ); legacy data can repeat a number.
	function schluessel(bestellung: Bestellung) {
		return `${bestellung.bestell_nr}-${bestellung.typ}`;
	}

	// The server picks the ODS template from the order type; inventory has its own endpoint.
	function exportPfad(bestellung: Bestellung) {
		return bestellung.typ === 'IVT'
			? `export/inventur/${bestellung.bestell_nr}/ods`
			: `export/bestellung/${bestellung.bestell_nr}/ods?typ=${bestellung.typ}`;
	}

	async function exportieren(bestellung: Bestellung) {
		exportAuftrag = bestellung;
		error = null;
		try {
			const ergebnis = await downloadExport(
				exportPfad(bestellung),
				`Bestellvorlage_${bestellung.typ}_${bestellung.bestell_nr}.ods`
			);
			hinweis = `Bestellung Nr. ${bestellung.bestell_nr} exportiert.`;
			if (ergebnis.fehlende.length) {
				fehlende = ergebnis.fehlende;
				fehlendeOffen = true;
			}
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			exportAuftrag = null;
		}
	}

	function toPosition(row: BestellungDetail): BestellPosition {
		return {
			ref: `best-${row.position}`,
			artikel_id: row.artikel_id,
			artikel_name: row.artikel_name ?? `Artikel ${row.artikel_id}`,
			artikel_nr: row.artikel_nr ?? '',
			lieferant_name: row.lieferant_name,
			lieferant_kurzname: row.lieferant_kurzname,
			vk_preis: row.vk_preis,
			vpe: row.vpe,
			beliebtheit: row.beliebtheit,
			stueckzahl: row.stueckzahl
		};
	}

	// Each space separated term must occur in the article's name or number.
	function passt(artikel_name: string | null, artikel_nr: string | null) {
		const text = `${artikel_name ?? ''} ${artikel_nr ?? ''}`.toLowerCase();
		return suchBegriffe.every((term) => text.includes(term.toLowerCase()));
	}

	const positionen = $derived(
		(details?.details ?? [])
			.filter((row) => passt(row.artikel_name, row.artikel_nr))
			.map(toPosition)
	);
	const summe = $derived(positionen.reduce((summe, row) => summe + gesPreis(row), 0));
	const anzahlEinzelartikel = $derived(
		positionen.reduce((summe, row) => summe + row.stueckzahl, 0)
	);

	function datum(value: string) {
		return new Date(value).toLocaleString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			year: '2-digit',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function parseGermanDate(text: string): Date | null {
		const match = text.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
		if (!match) return null;
		const [, day, month, year] = match.map(Number);
		const date = new Date(year, month - 1, day);
		if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
			return null;
		}
		return date;
	}

	function isoStart(date: Date) {
		const copy = new SvelteDate(date);
		copy.setHours(0, 0, 0, 0);
		return copy.toISOString();
	}

	function isoEnd(date: Date) {
		const copy = new SvelteDate(date);
		copy.setHours(23, 59, 59, 999);
		return copy.toISOString();
	}

	function formatGerman(value: string) {
		const [year, month, day] = value.split('-');
		return day && month && year ? `${day}.${month}.${year}` : '';
	}

	function pickerValue(text: string) {
		const date = parseGermanDate(text);
		if (!date) return '';
		const pad = (value: number) => String(value).padStart(2, '0');
		return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
	}

	function filterQuery() {
		let query = '';
		if (filterVon) query += `&von=${encodeURIComponent(filterVon)}`;
		if (filterBis) query += `&bis=${encodeURIComponent(filterBis)}`;
		if (suchBegriffe.length)
			query += `&search_string=${encodeURIComponent(suchBegriffe.join(' '))}`;
		return query;
	}

	// Debounced like the article search fields.
	function sucheAnwenden() {
		clearTimeout(suchTimer);
		suchTimer = setTimeout(() => {
			suchBegriffe = suchText.split(/\s+/).filter(Boolean);
			seite = 0;
			void load();
		}, 200);
	}

	async function applyFilter() {
		filterError = null;
		let von: Date | null = null;
		let bis: Date | null = null;
		if (vonText.trim()) {
			von = parseGermanDate(vonText);
			if (!von) {
				filterError = 'Bitte „Von“ als TT.MM.JJJJ eingeben.';
				return;
			}
		}
		if (bisText.trim()) {
			bis = parseGermanDate(bisText);
			if (!bis) {
				filterError = 'Bitte „Bis“ als TT.MM.JJJJ eingeben.';
				return;
			}
		}
		if (von && bis && von > bis) {
			filterError = '„Von“ muss vor „Bis“ liegen.';
			return;
		}
		filterVon = von ? isoStart(von) : null;
		filterBis = bis ? isoEnd(bis) : null;
		vonDatum = pickerValue(vonText);
		bisDatum = pickerValue(bisText);
		seite = 0;
		await load();
	}

	function setFromPicker(which: 'von' | 'bis', value: string) {
		if (which === 'von') vonText = formatGerman(value);
		else bisText = formatGerman(value);
		void applyFilter();
	}

	// Only the current page is requested; the count feeds the page indicator.
	async function load() {
		loading = true;
		error = null;
		try {
			const query = filterQuery();
			const [rows, anzahl] = await Promise.all([
				api<Bestellung[]>(`bestellung?limit=${proSeite}&offset=${seite * proSeite}${query}`),
				api<{ anzahl: number }>(`bestellung/anzahl?${query.slice(1)}`)
			]);
			bestellungen = rows;
			gesamt = anzahl.anzahl;
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
			bestellungen = [];
			gesamt = 0;
		} finally {
			loading = false;
		}
	}

	async function gotoSeite(ziel: number) {
		if (ziel < 0 || ziel >= seiten || ziel === seite) return;
		seite = ziel;
		await load();
	}

	async function proSeiteAendern(wert: number) {
		proSeite = wert;
		seite = 0;
		await load();
	}

	async function auswaehlen(bestellung: Bestellung) {
		selected = schluessel(bestellung);
		try {
			details = await api<BestellungDetails>(
				`bestellung/${bestellung.bestell_nr}?typ=${bestellung.typ}`
			);
		} catch (caught) {
			details = null;
			error = caught instanceof Error ? caught.message : String(caught);
		}
	}

	async function loeschenBestaetigen() {
		if (!loeschen) return;
		busy = true;
		error = null;
		try {
			await api(`bestellung/${loeschen.bestell_nr}?typ=${loeschen.typ}`, { method: 'DELETE' });
			hinweis = `Bestellung Nr. ${loeschen.bestell_nr} (${typName(loeschen.typ)}) gelöscht.`;
			loeschen = null;
			selected = null;
			details = null;
			await load();
			if (!bestellungen.length && seite > 0) {
				seite -= 1;
				await load();
			}
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
			loeschen = null;
		} finally {
			busy = false;
		}
	}

	async function bearbeitenKlick(bestellung: Bestellung) {
		error = null;
		hinweis = null;
		try {
			const order = await api<BestellungDetails>(
				`bestellung/${bestellung.bestell_nr}?typ=${bestellung.typ}`
			);
			const typ = order.typ as BestellTyp;
			const backup: BestellBackup = {
				bestellNr: order.bestell_nr,
				jahr: order.jahr,
				kw: order.kw,
				positionen: order.details.map(toPosition)
			};
			if (backupFuer(typ)?.positionen.length) {
				bearbeitenAuftrag = { typ, backup };
			} else {
				await inEntwurfUebernehmen(typ, backup);
			}
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		}
	}

	async function inEntwurfUebernehmen(typ: BestellTyp, backup: BestellBackup) {
		bearbeiten(typ, backup);
		bearbeitenAuftrag = null;
		await goto(resolve('/bestellen/neu'));
	}

	onMount(() => {
		if (window.matchMedia('(max-width: 1100px)').matches) proSeite = 10;
		void load();
	});
</script>

{#if error}
	<Alert severity="error">{error}</Alert>
{/if}
{#if hinweis}
	<Toast onclose={() => (hinweis = null)}>{hinweis}</Toast>
{/if}

<div class="inhalt">
	<div class="tabelle">
		<div class="filter">
			<span class="filter-label">Filtern:</span>
			<label for="filter-von">Von:</label>
			<div class="datum">
				<input
					id="filter-von"
					type="text"
					bind:value={vonText}
					placeholder="TT.MM.JJJJ"
					inputmode="numeric"
					onchange={applyFilter}
				/>
				<span class="kalender">
					<Calendar size={16} />
					<input
						type="date"
						tabindex="-1"
						aria-label="Von-Datum wählen"
						bind:value={vonDatum}
						onchange={() => setFromPicker('von', vonDatum)}
					/>
				</span>
			</div>
			<label for="filter-bis">Bis:</label>
			<div class="datum">
				<input
					id="filter-bis"
					type="text"
					bind:value={bisText}
					placeholder="TT.MM.JJJJ"
					inputmode="numeric"
					onchange={applyFilter}
				/>
				<span class="kalender">
					<Calendar size={16} />
					<input
						type="date"
						tabindex="-1"
						aria-label="Bis-Datum wählen"
						bind:value={bisDatum}
						onchange={() => setFromPicker('bis', bisDatum)}
					/>
				</span>
			</div>
			<label for="filter-suche">Suche:</label>
			<input
				id="filter-suche"
				type="text"
				class="suche"
				bind:value={suchText}
				placeholder="Artikelname/-nummer"
				oninput={sucheAnwenden}
			/>
		</div>
		{#if filterError}
			<p class="filter-error">{filterError}</p>
		{/if}

		<div class="pagination">
			<button type="button" title="Erste Seite" disabled={seite === 0} onclick={() => gotoSeite(0)}>
				<ChevronLeft size={16} /><ChevronLeft size={16} />
			</button>
			<button type="button" disabled={seite === 0} onclick={() => gotoSeite(seite - 1)}>
				<ChevronLeft size={16} /> Zurück
			</button>
			<span>Seite {seite + 1} von {seiten} ({gesamt} Bestellungen)</span>
			<button type="button" disabled={seite + 1 >= seiten} onclick={() => gotoSeite(seite + 1)}>
				Weiter <ChevronRight size={16} />
			</button>
			<button
				type="button"
				title="Letzte Seite"
				disabled={seite + 1 >= seiten}
				onclick={() => gotoSeite(seiten - 1)}
			>
				<ChevronRight size={16} /><ChevronRight size={16} />
			</button>
			<label for="pro-seite">pro Seite</label>
			<select
				id="pro-seite"
				value={proSeite}
				onchange={(event) => proSeiteAendern(Number(event.currentTarget.value))}
			>
				{#each [10, 25, 50, 100] as wert (wert)}
					<option value={wert}>{wert}</option>
				{/each}
			</select>
		</div>

		{#if loading}
			<p class="hinweis">Lade Bestellungen…</p>
		{:else}
			<div class="scroll">
				<table>
					<thead>
						<tr>
							<th>Nr.</th>
							<th>Typ</th>
							<th>Jahr</th>
							<th>KW</th>
							<th>Datum</th>
							<th>Positionen</th>
							<th>Aktionen</th>
						</tr>
					</thead>
					<tbody>
						{#each bestellungen as bestellung (schluessel(bestellung))}
							<tr
								class:selected={selected === schluessel(bestellung)}
								onclick={() => auswaehlen(bestellung)}
								onkeydown={(event) => {
									if (event.key === 'Enter') auswaehlen(bestellung);
								}}
								tabindex="0"
							>
								<td>{bestellung.bestell_nr}</td>
								<td>{typName(bestellung.typ)}</td>
								<td>{bestellung.jahr}</td>
								<td>{bestellung.kw}</td>
								<td>{datum(bestellung.bestell_datum)}</td>
								<td>{bestellung.positionen}</td>
								<td>
									<div class="aktionen">
										<button
											type="button"
											class="aktion"
											title="Bestellung als ODS exportieren"
											disabled={exportAuftrag !== null}
											onclick={(event) => {
												event.stopPropagation();
												exportieren(bestellung);
											}}
										>
											<FileText size={16} />
										</button>
										<button
											type="button"
											class="aktion"
											title="Bestellung bearbeiten"
											onclick={(event) => {
												event.stopPropagation();
												bearbeitenKlick(bestellung);
											}}
										>
											<Pencil size={16} />
										</button>
										<button
											type="button"
											class="aktion loeschen"
											title="Bestellung löschen"
											onclick={(event) => {
												event.stopPropagation();
												loeschen = bestellung;
											}}
										>
											<Trash2 size={16} />
										</button>
									</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
				{#if !bestellungen.length}
					<p class="hinweis">Keine Bestellungen gefunden.</p>
				{/if}
			</div>
		{/if}
	</div>

	<div class="details">
		{#if details}
			<div class="kopf">
				<strong>Bestellung Nr. {details.bestell_nr}</strong>
				<span>Typ {typName(details.typ)}</span>
				<span>{datum(details.bestell_datum)}</span>
				<PillGroup options={ansichten} bind:value={ansicht} />
			</div>
			{#if ansicht === 'tabelle'}
				<BestellTabelle {positionen} />
			{:else}
				<div class="positionen">
					{#each positionen as position, index (position.ref)}
						<BestellArtikel {position} nummer={index + 1} readonly />
					{/each}
				</div>
			{/if}
			<div class="zahlen">
				<div><strong>Summe:</strong><strong>{euro(summe)}</strong></div>
				<div><span>Anzahl Positionen:</span><span>{positionen.length}</span></div>
				<div><span>Anzahl Einzelartikel:</span><span>{anzahlEinzelartikel}</span></div>
			</div>
		{:else}
			<p class="hinweis">Für Details eine Bestellung auswählen.</p>
		{/if}
	</div>
</div>

<Modal open={loeschen != null} title="Bestellung löschen" onclose={() => (loeschen = null)}>
	<p>
		Bestellung Nr. {loeschen?.bestell_nr} (Typ {typName(loeschen?.typ ?? '')}) wirklich löschen?
	</p>
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={() => (loeschen = null)}>Nein</button>
		<button type="button" class="primary" disabled={busy} onclick={loeschenBestaetigen}>Ja</button>
	</div>
</Modal>

<Modal
	open={bearbeitenAuftrag != null}
	title="Bestellung bearbeiten"
	onclose={() => (bearbeitenAuftrag = null)}
>
	<p>
		Es wird bereits an einer Bestellung vom Typ {typName(bearbeitenAuftrag?.typ ?? '')} gearbeitet. Um
		diese Bestellung zu bearbeiten, muss die bisherige Bestellung gelöscht werden. Fortfahren?
	</p>
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={() => (bearbeitenAuftrag = null)}>
			Nein
		</button>
		<button
			type="button"
			class="primary"
			onclick={() => {
				if (bearbeitenAuftrag) {
					void inEntwurfUebernehmen(bearbeitenAuftrag.typ, bearbeitenAuftrag.backup);
				}
			}}
		>
			Ja
		</button>
	</div>
</Modal>

<Modal open={fehlendeOffen} title="Nicht gefundene Artikel" onclose={() => (fehlendeOffen = false)}>
	<p>Folgende Artikel wurden in der FHZ-Bestellvorlage nicht gefunden:</p>
	<ul>
		{#each fehlende as artikel (artikel.artikel_nr)}
			<li>{artikel.artikel_nr}: {artikel.artikel_name}</li>
		{/each}
	</ul>
	<div class="modal-actions">
		<button type="button" class="primary" onclick={() => (fehlendeOffen = false)}>Schließen</button>
	</div>
</Modal>

{#if exportAuftrag}
	<div class="export" role="status" aria-live="polite">
		<span>ODS-Export für Bestellung Nr. {exportAuftrag.bestell_nr} läuft…</span>
		<progress></progress>
	</div>
{/if}

<style>
	.inhalt {
		display: flex;
		gap: 1rem;
		align-items: flex-start;
	}

	/* Large screens: fill the page, each pane scrolls on its own. */
	@media (min-width: 1101px) {
		.inhalt {
			flex: 1;
			height: 100%;
			gap: 0;
			align-items: stretch;
		}

		.tabelle {
			min-height: 0;
			padding-right: 1rem;
		}

		.details {
			overflow-y: auto;
			min-height: 0;
			padding-left: 1rem;
			padding-right: 1rem;
			border-left: 1px solid var(--border);
		}
	}

	.tabelle {
		display: flex;
		flex: 1 1 50%;
		flex-direction: column;
		min-width: 0;
	}

	.details {
		display: flex;
		flex: 1 1 50%;
		flex-direction: column;
		gap: 0.75rem;
		min-width: 0;
	}

	.scroll {
		flex: 1;
		min-height: 0;
		overflow-x: auto;
		overflow-y: scroll;
		padding-right: 0.5rem;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.9rem;
	}

	th,
	td {
		padding: 0.35rem 0.45rem;
		border-bottom: 1px solid var(--border);
		text-align: left;
		white-space: nowrap;
	}

	th {
		position: sticky;
		top: 0;
		background-color: var(--surface);
	}

	tbody tr {
		cursor: pointer;
	}

	tbody tr:hover {
		background-color: color-mix(in srgb, var(--selection) 12%, transparent);
	}

	tbody tr.selected,
	tbody tr.selected td {
		background-color: var(--selection);
		color: #fff;
	}

	.kopf {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		font-size: 1rem;
	}

	.positionen {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding-right: 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		background-color: var(--surface);
	}

	.zahlen {
		display: flex;
		flex-shrink: 0;
		flex-direction: column;
		gap: 0.35rem;
		padding: 0.6rem;
		border: 1px solid var(--text);
		border-radius: 0.5rem;
	}

	.zahlen div {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}

	.hinweis {
		margin: 0;
		padding: 0.5rem 0;
		font-size: 0.9rem;
		opacity: 0.7;
	}

	.filter {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}

	.filter-label {
		font-weight: 700;
	}

	.datum {
		position: relative;
		display: inline-flex;
	}

	.datum input[type='text'] {
		width: 9rem;
		padding: 0.3rem 1.9rem 0.3rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	.suche {
		width: 12rem;
		padding: 0.3rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	.kalender {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		display: grid;
		place-items: center;
		width: 1.8rem;
		color: var(--text);
		pointer-events: none;
	}

	.kalender input[type='date'] {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		padding: 0;
		border: none;
		opacity: 0;
		cursor: pointer;
		pointer-events: auto;
	}

	.filter-error {
		margin: 0 0 0.5rem;
		color: var(--alert-error);
		font-size: 0.9rem;
	}

	.pagination {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
		font-size: 0.9rem;
	}

	.pagination button {
		display: flex;
		align-items: center;
		gap: 0.2rem;
		padding: 0.25rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--surface);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.pagination button:hover:not(:disabled) {
		background-color: var(--primary);
		color: #000;
	}

	.pagination button:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.pagination select {
		padding: 0.25rem 0.4rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	.aktionen {
		display: flex;
		gap: 0.25rem;
	}

	.aktion {
		display: grid;
		place-items: center;
		padding: 0.25rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background-color: var(--surface);
		color: var(--text);
		text-decoration: none;
		cursor: pointer;
	}

	.aktion:hover {
		background-color: var(--border);
	}

	.aktion:disabled {
		opacity: 0.5;
		cursor: wait;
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

	.aktion.loeschen {
		border: none;
		background-color: var(--alert-error);
		color: #fff;
	}

	.aktion.loeschen:hover {
		filter: brightness(0.92);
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
		background-color: var(--alert-error);
		color: #fff;
	}

	.modal-actions .secondary {
		background-color: var(--border);
		color: var(--text);
	}

	@media (max-width: 1100px) {
		.inhalt {
			flex-direction: column;
		}

		.tabelle,
		.details {
			flex: none;
			width: 100%;
		}

		.scroll {
			overflow: visible;
		}

		.positionen {
			flex: none;
			overflow: visible;
		}

		th {
			position: static;
		}
	}
</style>
