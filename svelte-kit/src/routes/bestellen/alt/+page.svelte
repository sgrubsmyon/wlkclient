<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { SvelteDate } from 'svelte/reactivity';
	import { Calendar, Pencil, Trash2 } from '@lucide/svelte';
	import 'datatables.net-dt/css/dataTables.dataTables.css';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Alert from '#lib/Alert.svelte';
	import BestellArtikel from '#lib/BestellArtikel.svelte';
	import Modal from '#lib/Modal.svelte';
	import { api } from '#lib/api.js';
	import { euro } from '#lib/format.js';
	import {
		bearbeiten,
		backupFuer,
		gesPreis,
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
	};

	type BestellungDetail = {
		position: number;
		artikel_id: number;
		stueckzahl: number;
		artikel_name: string | null;
		artikel_nr: string | null;
		lieferant_kurzname: string | null;
		vk_preis: number | null;
		vpe: number | null;
		beliebtheit: number | null;
	};

	type BestellungDetails = Bestellung & { details: BestellungDetail[] };

	let bestellungen = $state<Bestellung[]>([]);
	let selectedNr = $state<number | null>(null);
	let details = $state<BestellungDetails | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let hinweis = $state<string | null>(null);
	let loeschen = $state<Bestellung | null>(null);
	let bearbeitenAuftrag = $state<{ typ: BestellTyp; backup: BestellBackup } | null>(null);
	let busy = $state(false);

	let vonText = $state('');
	let bisText = $state('');
	let vonDatum = $state('');
	let bisDatum = $state('');
	let filterVon = $state<string | null>(null);
	let filterBis = $state<string | null>(null);
	let filterError = $state<string | null>(null);

	let tableEl: HTMLTableElement | undefined = $state();
	let dataTable: { destroy: () => void } | undefined;

	function toPosition(row: BestellungDetail): BestellPosition {
		return {
			ref: `best-${row.position}`,
			artikel_id: row.artikel_id,
			artikel_name: row.artikel_name ?? `Artikel ${row.artikel_id}`,
			artikel_nr: row.artikel_nr ?? '',
			lieferant_kurzname: row.lieferant_kurzname,
			vk_preis: row.vk_preis,
			vpe: row.vpe,
			stueckzahl: row.stueckzahl
		};
	}

	const positionen = $derived((details?.details ?? []).map(toPosition));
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

	async function initTable() {
		if (!tableEl) return;
		const { default: DataTable } = await import('datatables.net-dt');
		dataTable?.destroy();
		const smallScreen = window.matchMedia('(max-width: 1100px)').matches;
		dataTable = new DataTable(tableEl, {
			order: [],
			pageLength: smallScreen ? 10 : 25,
			lengthMenu: [10, 25, 50, 100],
			columnDefs: [{ orderable: false, searchable: false, targets: [5] }],
			language: {
				search: 'Suche:',
				lengthMenu: '_MENU_ pro Seite',
				info: '_START_ bis _END_ von _TOTAL_ Einträgen',
				infoEmpty: 'Keine Einträge',
				infoFiltered: '(gefiltert von _MAX_)',
				zeroRecords: 'Keine Bestellungen gefunden',
				emptyTable: 'Keine Bestellungen vorhanden',
				paginate: { first: 'Erste', previous: 'Zurück', next: 'Weiter', last: 'Letzte' }
			}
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
		await load();
	}

	function setFromPicker(which: 'von' | 'bis', value: string) {
		if (which === 'von') vonText = formatGerman(value);
		else bisText = formatGerman(value);
		void applyFilter();
	}

	async function load() {
		dataTable?.destroy();
		dataTable = undefined;
		loading = true;
		error = null;
		try {
			let path = 'bestellung/?limit=100';
			if (filterVon) path += `&von=${encodeURIComponent(filterVon)}`;
			if (filterBis) path += `&bis=${encodeURIComponent(filterBis)}`;
			bestellungen = (await api<Bestellung[]>(path)).reverse();
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
			bestellungen = [];
		} finally {
			loading = false;
		}
		await tick();
		await initTable();
	}

	async function auswaehlen(bestellung: Bestellung) {
		selectedNr = bestellung.bestell_nr;
		try {
			details = await api<BestellungDetails>(`bestellung/${bestellung.bestell_nr}`);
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
			await api(`bestellung/${loeschen.bestell_nr}`, { method: 'DELETE' });
			hinweis = `Bestellung Nr. ${loeschen.bestell_nr} gelöscht.`;
			loeschen = null;
			selectedNr = null;
			details = null;
			await load();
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
			const order = await api<BestellungDetails>(`bestellung/${bestellung.bestell_nr}`);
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

	onMount(load);
</script>

{#if error}
	<Alert severity="error">{error}</Alert>
{/if}
{#if hinweis}
	<Alert severity="success">{hinweis}</Alert>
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
		</div>
		{#if filterError}
			<p class="filter-error">{filterError}</p>
		{/if}
		{#if loading}
			<p class="hinweis">Lade Bestellungen…</p>
		{:else}
			<table class="display" bind:this={tableEl}>
				<thead>
					<tr>
						<th>Nr.</th>
						<th>Typ</th>
						<th>Jahr</th>
						<th>KW</th>
						<th>Datum</th>
						<th>Aktionen</th>
					</tr>
				</thead>
				<tbody>
					{#each bestellungen as bestellung (bestellung.bestell_nr)}
						<tr
							class:selected={selectedNr === bestellung.bestell_nr}
							onclick={() => auswaehlen(bestellung)}
							onkeydown={(event) => {
								if (event.key === 'Enter') auswaehlen(bestellung);
							}}
							tabindex="0"
						>
							<td>{bestellung.bestell_nr}</td>
							<td>{bestellung.typ}</td>
							<td>{bestellung.jahr}</td>
							<td>{bestellung.kw}</td>
							<td data-order={bestellung.bestell_datum}>{datum(bestellung.bestell_datum)}</td>
							<td>
								<div class="aktionen">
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
		{/if}
	</div>

	<div class="details">
		{#if details}
			<div class="kopf">
				<strong>Bestellung Nr. {details.bestell_nr}</strong>
				<span>Typ {details.typ}</span>
				<span>{datum(details.bestell_datum)}</span>
			</div>
			<div class="positionen">
				{#each positionen as position (position.ref)}
					<BestellArtikel {position} readonly />
				{/each}
			</div>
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
	<p>Bestellung Nr. {loeschen?.bestell_nr} wirklich löschen?</p>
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
		Es wird bereits an einer Bestellung vom Typ {bearbeitenAuftrag?.typ} gearbeitet. Um diese Bestellung
		zu bearbeiten, muss die bisherige Bestellung gelöscht werden. Fortfahren?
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

<style>
	.inhalt {
		display: flex;
		gap: 1rem;
		align-items: flex-start;
	}

	/* Large screens: fill the page, each pane scrolls on its own. */
	@media (min-width: 1101px) {
		.inhalt {
			height: 100%;
			gap: 0;
			align-items: stretch;
		}

		.tabelle {
			overflow: auto;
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
		flex: 1 1 50%;
		min-width: 0;
	}

	.details {
		display: flex;
		flex: 1 1 50%;
		flex-direction: column;
		gap: 0.75rem;
		min-width: 0;
	}

	.kopf {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		font-size: 1rem;
	}

	.positionen {
		overflow: hidden;
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		background-color: var(--surface);
	}

	.zahlen {
		display: flex;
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
		font-size: 0.9rem;
		opacity: 0.7;
	}

	.filter {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.6rem;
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
		cursor: pointer;
	}

	.aktion:hover {
		background-color: var(--border);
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

	/* Only the table scrolls sideways, the filter above stays put. */
	:global(.dt-container .dt-layout-full) {
		overflow-x: auto;
	}

	:global(.dt-container) {
		color: var(--text);
	}

	:global(.dt-container .dt-search input),
	:global(.dt-container .dt-length select) {
		padding: 0.25rem 0.4rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	:global(table.dataTable) {
		background-color: transparent;
		color: var(--text);
		font-size: 0.9rem;
	}

	:global(table.dataTable thead th),
	:global(table.dataTable tbody td) {
		padding: 0.35rem 0.45rem;
		border-bottom: 1px solid var(--border);
	}

	:global(table.dataTable tbody tr) {
		background-color: transparent;
	}

	:global(table.dataTable tbody tr.selected),
	:global(table.dataTable tbody tr.selected td) {
		background-color: var(--selection);
		color: #fff;
	}

	:global(.dt-container .dt-paging .dt-paging-button) {
		color: var(--text);
	}

	:global(.dt-container .dt-paging .dt-paging-button.current) {
		background-color: var(--primary);
		color: #000;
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
	}
</style>
