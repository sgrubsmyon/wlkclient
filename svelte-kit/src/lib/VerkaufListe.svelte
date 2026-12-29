<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { SvelteDate } from 'svelte/reactivity';
	import Calendar from '@lucide/svelte/icons/calendar';
	import Printer from '@lucide/svelte/icons/printer';
	import QrCode from '@lucide/svelte/icons/qr-code';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import 'datatables.net-dt/css/dataTables.dataTables.css';
	import Alert from '#lib/Alert.svelte';
	import KassierArtikel from '#lib/KassierArtikel.svelte';
	import Modal from '#lib/Modal.svelte';
	import Toast from '#lib/Toast.svelte';
	import { api } from '#lib/api.js';
	import { euro, parseTimestamp, vatSeverity } from '#lib/format.js';
	import { printReceipt } from '#lib/print.js';
	import type {
		Position,
		PositionKind,
		VerkaufDetail,
		VerkaufDetails,
		VerkaufUebersicht
	} from '#lib/types.js';

	let { nurHeute }: { nurHeute: boolean } = $props();

	let verkaeufe = $state<VerkaufUebersicht[]>([]);
	// Sales stornoed by another row of the list.
	const stornoNrn = $derived(
		new Set(verkaeufe.map((verkauf) => verkauf.storno_von).filter((nr) => nr != null))
	);
	let selectedNr = $state<number | null>(null);
	let details = $state<VerkaufDetails | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let hinweis = $state<string | null>(null);
	let storno = $state<VerkaufUebersicht | null>(null);
	let stornoBusy = $state(false);
	let printingNr = $state<number | null>(null);
	let onlineNr = $state<number | null>(null);

	let vonText = $state('');
	let bisText = $state('');
	let vonDatum = $state('');
	let bisDatum = $state('');
	let filterVon = $state<string | null>(null);
	let filterBis = $state<string | null>(null);
	let filterError = $state<string | null>(null);

	let tableEl: HTMLTableElement | undefined = $state();
	let dataTable: { destroy: () => void } | undefined;

	const positionen = $derived.by(() => {
		let lastArticle: string | null = null;
		return (details?.verkauf_details ?? []).map((row) => {
			const position = toPosition(row);
			// The stored position number marks sub-lines (Pfand, Rabatt); a
			// Leergut return uses the Pfand article but keeps its own number.
			const child = row.position == null && position.kind !== 'beleg_rabatt';
			if (child && lastArticle) {
				position.parent_ref = lastArticle;
			}
			if (!child && position.kind === 'artikel') {
				lastArticle = position.ref;
			}
			return position;
		});
	});

	const summe = $derived(
		(details?.verkauf_details ?? []).reduce((total, row) => total + Number(row.ges_preis), 0)
	);

	// Positionsnummern kommen aus der DB; Unterzeilen (Pfand, Rabatt) haben keine.
	const nummern = $derived.by(() => {
		const map: Record<string, number> = {};
		for (const row of details?.verkauf_details ?? []) {
			if (row.position != null) map[`vd-${row.vd_id}`] = row.position;
		}
		return map;
	});

	const rabatte = $derived(
		-(details?.verkauf_details ?? [])
			.filter((row) => row.artikel_nr === 'RABATT1' || row.artikel_nr === 'RABATT2')
			.reduce((total, row) => total + Number(row.ges_preis), 0)
	);

	const mwstZeilen = $derived.by(() => {
		const vorhanden = details?.verkauf_mwst ?? [];
		const zeilen = [0, 0.07, 0.19].map(
			(satz) =>
				vorhanden.find((row) => Math.abs(Number(row.mwst_satz) - satz) < 0.0001) ?? {
					mwst_satz: satz,
					mwst_betrag: 0
				}
		);
		for (const row of vorhanden) {
			if (![0, 0.07, 0.19].some((satz) => Math.abs(Number(row.mwst_satz) - satz) < 0.0001)) {
				zeilen.push(row);
			}
		}
		return zeilen;
	});

	const spezialKinds: Record<string, PositionKind> = {
		RABATT1: 'rabatt',
		RABATT2: 'beleg_rabatt',
		ANPASSUNG: 'preisanpassung',
		ANZAHLUNG: 'anzahlung',
		ANZAHLAUFLOES: 'anzahlungsaufloesung',
		GUTSCHEINEINLOES: 'gutschein'
	};

	function toPosition(row: VerkaufDetail): Position {
		const stueckzahl = row.stueckzahl || 1;
		const kind =
			row.rabatt_id != null
				? 'rabatt'
				: row.ist_pfand
					? 'pfand'
					: (spezialKinds[row.artikel_nr ?? ''] ?? 'artikel');
		const name =
			kind === 'gutschein' && row.gutschein_nr != null
				? `Einlösung Gutschein Nr. ${row.gutschein_nr}`
				: row.artikel_nr === 'GUTSCHEIN' && row.gutschein_nr != null
					? `Gutschein Nr. ${row.gutschein_nr}`
					: (row.aktionsname ?? row.artikel_name ?? '');
		return {
			ref: `vd-${row.vd_id}`,
			parent_ref: null,
			kind,
			artikel_id: row.artikel_id ?? 0,
			artikel_name: name,
			kurzname: row.artikel_kurzname,
			lieferant_name: row.lieferant_name,
			lieferant_kurzname: row.lieferant_kurzname,
			artikel_nr: row.artikel_nr ?? '',
			stueckzahl,
			einzelpreis: row.ges_preis / stueckzahl,
			ges_preis: Number(row.ges_preis),
			mwst_satz: Number(row.mwst_satz),
			variabler_preis: Boolean(row.artikel_variabler_preis),
			rabatt_id: row.rabatt_id,
			aktionsname: row.aktionsname,
			rabatt_absolut: null,
			hat_rabatt: false,
			gutschein_nr: row.gutschein_nr
		};
	}

	function datum(value: string) {
		return parseTimestamp(value).toLocaleString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			year: '2-digit',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function datum_lang(value: string) {
		return parseTimestamp(value).toLocaleString('de-DE', {
			weekday: 'long',
			day: '2-digit',
			month: 'long',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit'
		}) + " Uhr";
	}

	async function initTable() {
		if (!tableEl) return;
		const { default: DataTable } = await import('datatables.net-dt');
		dataTable?.destroy();
		const columns = nurHeute
			? [{ orderable: false, searchable: false, targets: [9, 10] }]
			: [{ orderable: false, searchable: false, targets: [9] }];
		const smallScreen = window.matchMedia('(max-width: 1100px)').matches;
		dataTable = new DataTable(tableEl, {
			order: [],
			pageLength: smallScreen ? 10 : 25,
			lengthMenu: [10, 25, 50, 100],
			columnDefs: columns,
			language: {
				search: 'Suche:',
				lengthMenu: '_MENU_ pro Seite',
				info: '_START_ bis _END_ von _TOTAL_ Einträgen',
				infoEmpty: 'Keine Einträge',
				infoFiltered: '(gefiltert von _MAX_)',
				zeroRecords: 'Keine Verkäufe gefunden',
				emptyTable: 'Keine Verkäufe vorhanden',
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
			let path = `verkauf/uebersicht?nur_heute=${nurHeute}&limit=500`;
			if (!nurHeute) {
				if (filterVon) path += `&von=${encodeURIComponent(filterVon)}`;
				if (filterBis) path += `&bis=${encodeURIComponent(filterBis)}`;
			}
			verkaeufe = await api<VerkaufUebersicht[]>(path);
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
			verkaeufe = [];
		} finally {
			loading = false;
		}
		await tick();
		await initTable();
	}

	async function auswaehlen(verkauf: VerkaufUebersicht) {
		selectedNr = verkauf.beleg_nr;
		try {
			details = await api<VerkaufDetails>(`verkauf/${verkauf.beleg_nr}`);
		} catch (caught) {
			details = null;
			error = caught instanceof Error ? caught.message : String(caught);
		}
	}

	async function stornieren() {
		if (!storno) return;
		stornoBusy = true;
		error = null;
		try {
			await api(`verkauf/${storno.beleg_nr}/storno`, { method: 'POST' });
			storno = null;
			selectedNr = null;
			details = null;
			await load();
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
			storno = null;
		} finally {
			stornoBusy = false;
		}
	}

	async function belegDrucken(verkauf: VerkaufUebersicht) {
		error = null;
		hinweis = null;
		printingNr = verkauf.beleg_nr;
		try {
			await printReceipt(verkauf.beleg_nr);
			hinweis = `Beleg Nr. ${verkauf.beleg_nr} wird gedruckt.`;
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			printingNr = null;
		}
	}

	async function onlineQuittung(verkauf: VerkaufUebersicht) {
		error = null;
		hinweis = null;
		onlineNr = verkauf.beleg_nr;
		try {
			const result = await api<{ token: string; status: string }>(
				`verkauf/${verkauf.beleg_nr}/online-quittung`,
				{ method: 'POST' }
			);
			hinweis =
				result.status === 'ready'
					? `QR-Anzeige zeigt jetzt Beleg Nr. ${verkauf.beleg_nr}.`
					: `Beleg Nr. ${verkauf.beleg_nr} wird für die Online-Quittung neu erzeugt.`;
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			onlineNr = null;
		}
	}

	onMount(load);
</script>

{#if error}
	<Alert severity="error">{error}</Alert>
{/if}
{#if hinweis}
	<Toast onclose={() => (hinweis = null)}>{hinweis}</Toast>
{/if}

<div class="inhalt">
	<div class="tabelle">
		{#if !nurHeute}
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
		{/if}
		{#if filterError}
			<p class="filter-error">{filterError}</p>
		{/if}
		{#if loading}
			<p class="hinweis">Lade Verkäufe…</p>
		{:else}
			<table class="display" bind:this={tableEl}>
				<thead>
					<tr>
						<th>Nr.</th>
						<th>Datum</th>
						<th>Summe</th>
						<th>7% MwSt</th>
						<th>19% MwSt</th>
						<th>Zahlungsart</th>
						<th>Kunde gibt</th>
						<th>Storniert Nr.</th>
						<th>User</th>
						<th>Beleg</th>
						{#if nurHeute}<th>Storno</th>{/if}
					</tr>
				</thead>
				<tbody>
					{#each verkaeufe as verkauf (verkauf.beleg_nr)}
						<tr
							class:selected={selectedNr === verkauf.beleg_nr}
							class:storno-zeile={verkauf.storno_von != null || stornoNrn.has(verkauf.beleg_nr)}
							onclick={() => auswaehlen(verkauf)}
							onkeydown={(event) => {
								if (event.key === 'Enter') auswaehlen(verkauf);
							}}
							tabindex="0"
						>
							<td>{verkauf.beleg_nr}</td>
							<td data-order={verkauf.verkaufsdatum} title={datum_lang(verkauf.verkaufsdatum)}>
								{datum(verkauf.verkaufsdatum)}
							</td>
							<td data-order={verkauf.summe}><strong>{euro(verkauf.summe)}</strong></td>
							<td data-order={verkauf.mwst_7}>{euro(verkauf.mwst_7)}</td>
							<td data-order={verkauf.mwst_19}>{euro(verkauf.mwst_19)}</td>
							<td>{verkauf.ec_zahlung ? 'Karte' : 'Bar'}</td>
							<td data-order={verkauf.kunde_gibt ?? ''}>
								{verkauf.ec_zahlung ? '' : euro(verkauf.kunde_gibt)}
							</td>
							<td>{verkauf.storno_von ?? ''}</td>
							<td>{verkauf.username ?? ''}</td>
							<td>
								<div class="beleg-aktionen">
									<button
										type="button"
										class="aktion"
										title="Beleg drucken"
										disabled={printingNr === verkauf.beleg_nr}
										onclick={(event) => {
											event.stopPropagation();
											belegDrucken(verkauf);
										}}
									>
										<Printer size={16} />
									</button>
									<button
										type="button"
										class="aktion"
										title="QR-Anzeige auf diesen Beleg setzen"
										disabled={onlineNr === verkauf.beleg_nr}
										onclick={(event) => {
											event.stopPropagation();
											onlineQuittung(verkauf);
										}}
									>
										<QrCode size={16} />
									</button>
								</div>
							</td>
							{#if nurHeute}
								<td>
									{#if verkauf.storno_von == null}
										<button
											type="button"
											class="storno"
											title="Stornieren"
											onclick={(event) => {
												event.stopPropagation();
												storno = verkauf;
											}}
										>
											<Trash2 size={16} />
										</button>
									{/if}
								</td>
							{/if}
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
	</div>

	<div class="details">
		{#if details}
			<div class="positionen">
				{#each positionen as position (position.ref)}
					<KassierArtikel
						{position}
						nummer={nummern[position.ref] ?? null}
						readonly
						selected={false}
						onselect={() => {}}
						onquantity={() => {}}
						onremove={() => {}}
						onprice={() => {}}
					/>
				{/each}
			</div>
			<div class="zahlen">
				<div class="summe">
					<strong>Summe:</strong>
					<strong>{euro(summe)}</strong>
				</div>
				{#each mwstZeilen as zeile (zeile.mwst_satz)}
					<div class="mwst-zeile {vatSeverity(Number(zeile.mwst_satz))}">
						<span>inkl. {Math.round(Number(zeile.mwst_satz) * 100)}% MwSt:</span>
						<span>{euro(zeile.mwst_betrag)}</span>
					</div>
				{/each}
				<div class="rabatte"><span>Rabatte:</span><span>{euro(rabatte)}</span></div>
			</div>
		{:else}
			<p class="hinweis">Für Details einen Verkauf auswählen.</p>
		{/if}
	</div>
</div>

<Modal open={storno != null} title="Verkauf stornieren" onclose={() => (storno = null)}>
	<p>
		Verkauf Nr. {storno?.beleg_nr} über <strong>{euro(storno?.summe)}</strong> wirklich stornieren?
	</p>
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={() => (storno = null)}>Nein</button>
		<button type="button" class="primary" disabled={stornoBusy} onclick={stornieren}>Ja</button>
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

		.details > * {
			flex-shrink: 0;
		}
	}

	.tabelle {
		display: flex;
		flex: 1 1 50%;
		flex-direction: column;
		min-width: 0;
	}

	/* Filter and hints above the table keep their natural height. */
	.tabelle > :global(*:not(.dt-container)) {
		flex: none;
	}

	.details {
		flex: 1 1 50%;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.positionen {
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		background-color: var(--surface);
		overflow: hidden;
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

	.zahlen .mwst-zeile {
		padding: 0.1rem 0.35rem;
		border-radius: 0.25rem;
	}

	.zahlen .mwst-zeile.success {
		background-color: var(--alert-success);
		color: #fff;
	}

	.zahlen .mwst-zeile.info {
		background-color: var(--alert-info);
		color: #fff;
	}

	.zahlen .mwst-zeile.error {
		background-color: var(--alert-error);
		color: #fff;
	}

	.zahlen .rabatte {
		font-style: italic;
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

	.beleg-aktionen {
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

	.aktion:hover:not(:disabled) {
		background-color: var(--border);
	}

	.aktion:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.storno {
		display: grid;
		place-items: center;
		padding: 0.25rem;
		border: none;
		border-radius: 0.25rem;
		background-color: var(--alert-error);
		color: #fff;
		cursor: pointer;
	}

	.storno:hover {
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

	/* The DataTables wrapper fills the remaining height; only the table body scrolls. */
	:global(.dt-container) {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		box-sizing: border-box;
		min-height: 0;
		color: var(--text);
	}

	:global(.dt-container > .dt-layout-row:not(.dt-layout-table)) {
		flex: none;
	}

	:global(.dt-container .dt-layout-row.dt-layout-table) {
		flex: 1 1 auto;
		align-items: stretch;
		min-height: 0;
		margin: 0;
	}

	/* Both scroll directions live on the table cell, so the header can stick. */
	:global(.dt-container .dt-layout-full) {
		overflow: auto;
		min-height: 0;
	}

	:global(table.dataTable thead th) {
		position: sticky;
		top: 0;
		z-index: 1;
		color: var(--text);
		background-color: var(--bg);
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
	}

	:global(table.dataTable) {
		font-size: 0.9rem;
	}

	:global(table.dataTable thead th),
	:global(table.dataTable tbody td) {
		padding: 0.35rem 0.45rem;
		border-bottom: 1px solid var(--border);
	}

	:global(table.dataTable thead th) {
		color: var(--text);
	}

	tr.storno-zeile td {
		color: var(--alert-error);
		font-style: italic;
	}

	:global(body[data-theme='dark']) tr.storno-zeile td {
		color: color-mix(in srgb, var(--alert-error) 40%, white);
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
