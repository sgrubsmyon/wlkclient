<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Pencil from '@lucide/svelte/icons/pencil';
	import TagPlus from '@lucide/svelte/icons/tag-plus';
	import Tags from '@lucide/svelte/icons/tags';
	import 'datatables.net-dt/css/dataTables.dataTables.css';
	import Alert from '#lib/Alert.svelte';
	import { api } from '#lib/api.js';
	import { beliebtheitInfo } from '#lib/bestellung.svelte.js';
	import { datum, euro } from '#lib/format.js';
	import type { ArtikelDetail } from '#lib/types.js';
	import type { Api, Config } from 'datatables.net';

	let {
		search = '',
		produktgruppe = 0,
		rekursiv = false
	}: { search?: string; produktgruppe?: number; rekursiv?: boolean } = $props();

	let tableEl: HTMLTableElement | undefined = $state();
	let dataTable: Api<ArtikelDetail> | undefined;
	let error = $state<string | null>(null);
	const startwerte = page.url.searchParams;
	const zurueck = startwerte.get('zurueck');
	// Fresh image URLs per page load, so a deleted picture cannot come from the cache.
	const bildToken = Date.now();
	let inaktive = $state(startwerte.get('inaktive') === '1');
	let nurSortiment = $state(startwerte.get('sortiment') === '1');
	let ausgewaehlt = $state<number[]>([]);
	let letzterIndex: number | null = null;
	let vorschau = $state<{ src: string; left: string; top: string; transform: string } | null>(null);

	const bool = (value: boolean | null) => (value == null ? '' : value ? 'Ja' : 'Nein');
	const zahl = (value: number | null) => (value == null ? '' : String(value));
	const preis = (value: number | null) => (value == null ? '' : euro(value));
	/** Popularity as the coloured dot of the order lists, with its meaning as tooltip. */
	const kreis = (value: number | null) => {
		const info = beliebtheitInfo(value);
		return `<span class="kuller" style="background-color:${info.color}" title="${info.text}"></span>`;
	};

	const columns: Config['columns'] = [
		{
			data: 'artikel_id',
			title: 'Bild',
			orderable: false,
			className: 'bild-spalte',
			render: (_data, _type, row: ArtikelDetail) =>
				`<img class="artikel-bild" src="/api/artikel/${row.artikel_id}/bild?v=${bildToken}" alt="" onerror="this.style.visibility='hidden'">`
		},
		{ data: 'artikel_id', title: 'ID', name: 'artikel_id' },
		{ data: 'lieferant_name', title: 'Lieferant', name: 'lieferant_name' },
		{ data: 'artikel_nr', title: 'Artikel-Nr.', name: 'artikel_nr' },
		{ data: 'artikel_name', title: 'Artikelname', name: 'artikel_name' },
		{ data: 'kurzname', title: 'Kurzname', name: 'kurzname' },
		{ data: 'menge', title: 'Menge', name: 'menge', render: zahl },
		{ data: 'einheit', title: 'Einheit', name: 'einheit' },
		{ data: 'barcode', title: 'Barcode', name: 'barcode' },
		{ data: 'herkunft', title: 'Herkunft', name: 'herkunft' },
		{ data: 'vpe', title: 'VPE', name: 'vpe', render: zahl },
		{ data: 'setgroesse', title: 'Setgröße', name: 'setgroesse', render: zahl },
		{ data: 'vk_preis', title: 'VK-Preis', name: 'vk_preis', render: preis },
		{ data: 'empf_vk_preis', title: 'Empf. VK-Preis', name: 'empf_vk_preis', render: preis },
		{ data: 'ek_rabatt', title: 'EK-Rabatt', name: 'ek_rabatt', render: zahl },
		{ data: 'ek_preis', title: 'EK-Preis', name: 'ek_preis', render: preis },
		{ data: 'variabler_preis', title: 'Variabler Preis', name: 'variabler_preis', render: bool },
		{ data: 'sortiment', title: 'Sortiment', name: 'sortiment', render: bool },
		{ data: 'lieferbar', title: 'Lieferbar', name: 'lieferbar', render: bool },
		{ data: 'beliebtheit', title: 'Beliebtheit', name: 'beliebtheit', render: kreis },
		{ data: 'bestand', title: 'Bestand', name: 'bestand', render: zahl },
		{ data: 'bio', title: 'Bio', name: 'bio', render: bool },
		{ data: 'vegan', title: 'Vegan', name: 'vegan', render: bool },
		{ data: 'kommentare', title: 'Kommentare', name: 'kommentare' },
		{
			data: 'von',
			title: 'Von',
			name: 'von',
			render: (value: string | null) => (value ? datum(value) : '')
		},
		{
			data: 'bis',
			title: 'Bis',
			name: 'bis',
			render: (value: string | null) => (value ? datum(value) : '')
		},
		{ data: 'aktiv', title: 'Aktiv', name: 'aktiv', render: bool },
		{ data: 'produktgruppen_name', title: 'Produktgruppe', name: 'produktgruppen_name' },
		{
			data: 'pfand_wert',
			title: 'Pfandwert',
			name: 'pfand_wert',
			orderable: false,
			render: preis
		}
	];

	async function ladeDaten(anfrage: {
		start?: number;
		length?: number;
		order?: { column: number; dir: string }[];
		search?: { value: string };
	}) {
		const params = new SvelteURLSearchParams({
			offset: String(anfrage.start ?? 0),
			limit: String(anfrage.length ?? 25),
			aktiv_only: String(!inaktive),
			sortiment_only: String(nurSortiment)
		});
		const begriffe = [search, anfrage.search?.value ?? '']
			.map((term) => term.trim())
			.filter(Boolean);
		if (begriffe.length) params.set('search_string', begriffe.join(' '));
		if (produktgruppe) {
			params.set('produktgruppen_id', String(produktgruppe));
			if (rekursiv) params.set('rekursiv', 'true');
		}
		const order = anfrage.order?.[0];
		if (order) {
			const spalte = columns?.[order.column];
			if (spalte?.name) {
				params.set('order_by', spalte.name);
				params.set('order_dir', order.dir);
			}
		}
		return api<{ artikel: ArtikelDetail[]; gesamt: number }>(`artikel/uebersicht?${params}`);
	}

	function markieren() {
		if (!dataTable || !tableEl) return;
		for (const row of tableEl.querySelectorAll<HTMLElement>('tbody tr')) {
			const data = dataTable.row(row).data();
			row.classList.toggle('markiert', ausgewaehlt.includes(data.artikel_id));
		}
	}

	// Shift-click marks a range; keep the browser from selecting the row text.
	function unterdrueckeShiftAuswahl(event: MouseEvent) {
		if (event.shiftKey && (event.target as HTMLElement).closest('tbody tr')) {
			event.preventDefault();
		}
	}

	async function zeileGeklickt(event: MouseEvent) {
		const row = (event.target as HTMLElement).closest('tbody tr');
		if (!row || !dataTable) return;
		const data = dataTable.row(row).data();
		const sichtbar = dataTable.rows({ page: 'current' }).data().toArray() as ArtikelDetail[];
		const index = sichtbar.findIndex((eintrag) => eintrag.artikel_id === data.artikel_id);
		if (event.shiftKey && letzterIndex !== null) {
			for (const eintrag of sichtbar.slice(
				Math.min(letzterIndex, index),
				Math.max(letzterIndex, index) + 1
			)) {
				if (!ausgewaehlt.includes(eintrag.artikel_id)) ausgewaehlt.push(eintrag.artikel_id);
			}
			ausgewaehlt = [...ausgewaehlt];
		} else {
			ausgewaehlt = ausgewaehlt.includes(data.artikel_id)
				? ausgewaehlt.filter((id) => id !== data.artikel_id)
				: [...ausgewaehlt, data.artikel_id];
			letzterIndex = index;
		}
		markieren();
	}

	function markierungAufheben() {
		ausgewaehlt = [];
		letzterIndex = null;
		markieren();
	}

	function zurueckGehen() {
		if (!zurueck) {
			goto(resolve('/artikel'));
			return;
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(zurueck);
	}

	function neuLaden() {
		ausgewaehlt = [];
		letzterIndex = null;
		dataTable?.ajax.reload();
	}

	/** Keep the current table state, so the edit page can lead back to it. */
	function bearbeiten() {
		if (!dataTable || !ausgewaehlt.length) return;
		const info = dataTable.page.info();
		const order = dataTable.order()[0] ?? [4, 'asc'];
		const zurueck = new SvelteURLSearchParams(page.url.search);
		zurueck.set('seite', String(info.page));
		zurueck.set('laenge', String(info.length));
		zurueck.set('sort', `${order[0]}:${order[1]}`);
		zurueck.set('inaktive', inaktive ? '1' : '0');
		zurueck.set('sortiment', nurSortiment ? '1' : '0');
		const tabellensuche = String(dataTable.search());
		if (tabellensuche) zurueck.set('suche', tabellensuche);
		else zurueck.delete('suche');
		const url = `${page.url.pathname}?${zurueck.toString()}`;
		const ziel = resolve('/artikel/bearbeiten/[...ids]', { ids: ausgewaehlt.join(',') });
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(`${ziel}?zurueck=${encodeURIComponent(url)}`);
	}

	/** Open the empty article form, preselecting the group of this table. */
	function neuerArtikel() {
		const params = new SvelteURLSearchParams();
		if (produktgruppe) params.set('produktgruppe', String(produktgruppe));
		params.set('zurueck', `${page.url.pathname}${page.url.search}`);
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(`${resolve('/artikel/neu')}?${params}`);
	}

	/** Same form, prefilled with the marked articles as a template. */
	function aehnlicherArtikel() {
		if (!ausgewaehlt.length) return;
		const params = new SvelteURLSearchParams();
		params.set('vorlage', ausgewaehlt.join(','));
		params.set('zurueck', `${page.url.pathname}${page.url.search}`);
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(`${resolve('/artikel/neu')}?${params}`);
	}

	// Fixed-position preview next to the cursor, vertically centred so it always fits.
	function zeigeVorschau(event: MouseEvent) {
		const bild = (event.target as HTMLElement).closest<HTMLImageElement>('img.artikel-bild');
		if (!bild?.src) return;
		const x = event.clientX;
		const xFlip = x > window.innerWidth / 2;
		vorschau = {
			src: bild.src,
			left: `${x}px`,
			top: '50vh',
			transform: `translate(${xFlip ? 'calc(-100% - 1rem)' : '1rem'}, -50%)`
		};
	}

	function verbergeVorschau(event: MouseEvent) {
		if ((event.target as HTMLElement).closest('img.artikel-bild')) vorschau = null;
	}

	async function initTable() {
		if (!tableEl) return;
		const { default: DataTable } = await import('datatables.net-dt');
		dataTable?.destroy();
		const laenge = Number(startwerte.get('laenge'));
		const seite = Number(startwerte.get('seite'));
		const sortierung = startwerte.get('sort')?.split(':') ?? [];
		const sortierspalte = Number(sortierung[0]);
		const gueltigeSortierung =
			sortierung.length === 2 &&
			(sortierung[1] === 'asc' || sortierung[1] === 'desc') &&
			sortierspalte >= 0 &&
			sortierspalte < (columns?.length ?? 0) &&
			columns?.[sortierspalte]?.orderable !== false;
		const tabellensuche = startwerte.get('suche') ?? '';
		dataTable = new DataTable(tableEl, {
			serverSide: true,
			processing: true,
			order: gueltigeSortierung ? [[sortierspalte, sortierung[1] as 'asc' | 'desc']] : [[4, 'asc']],
			search: { search: tabellensuche },
			displayStart:
				Number.isInteger(seite) && seite > 0 && [10, 25, 50, 100].includes(laenge)
					? seite * laenge
					: 0,
			pageLength: [10, 25, 50, 100].includes(laenge) ? laenge : 25,
			lengthMenu: [10, 25, 50, 100],
			searchDelay: 300,
			columns,
			ajax: (anfrage, callback) => {
				error = null;
				ladeDaten(anfrage)
					.then((ergebnis) =>
						callback({
							data: ergebnis.artikel,
							recordsTotal: ergebnis.gesamt,
							recordsFiltered: ergebnis.gesamt
						})
					)
					.catch((caught) => {
						error = caught instanceof Error ? caught.message : String(caught);
						callback({ data: [], recordsTotal: 0, recordsFiltered: 0 });
					});
			},
			drawCallback: () => {
				letzterIndex = null;
				markieren();
			},
			language: {
				search: 'Suche:',
				lengthMenu: '_MENU_ pro Seite',
				info: '_START_ bis _END_ von _TOTAL_ Artikeln',
				infoEmpty: 'Keine Artikel',
				infoFiltered: '(gefiltert von _MAX_)',
				zeroRecords: 'Keine Artikel gefunden',
				emptyTable: 'Keine Artikel vorhanden',
				processing: 'Lade Artikel…',
				paginate: { first: 'Erste', previous: 'Zurück', next: 'Weiter', last: 'Letzte' }
			}
		});
	}

	onMount(() => {
		tableEl?.addEventListener('click', zeileGeklickt);
		tableEl?.addEventListener('mousedown', unterdrueckeShiftAuswahl);
		void initTable();
	});
</script>

<div class="steuerung">
	<button type="button" class="zurueck" onclick={zurueckGehen}>
		<ArrowLeft size={18} />
		Zurück
	</button>
	<label>
		<input type="checkbox" bind:checked={inaktive} onchange={neuLaden} />
		Inaktive Artikel anzeigen
	</label>
	<label>
		<input type="checkbox" bind:checked={nurSortiment} onchange={neuLaden} />
		Nur Sortiment anzeigen
	</label>
</div>

{#if error}
	<Alert severity="error">{error}</Alert>
{/if}

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_mouse_events_have_key_events -->
<div class="tabelle" onmouseover={zeigeVorschau} onmouseout={verbergeVorschau}>
	<table class="display" bind:this={tableEl}>
		<thead>
			<tr>
				{#each columns ?? [] as spalte (spalte?.name ?? spalte?.title)}
					<th>{spalte?.title}</th>
				{/each}
			</tr>
		</thead>
		<tbody></tbody>
	</table>
</div>

<div class="fuss">
	<div class="auswahl-info">
		<span>
			{ausgewaehlt.length
				? `${ausgewaehlt.length} Artikel markiert`
				: 'Artikel durch Anklicken markieren (Shift für einen Bereich)'}
		</span>
		{#if ausgewaehlt.length}
			<button type="button" class="zurueck" onclick={markierungAufheben}>
				Markierung aufheben
			</button>
		{/if}
	</div>
	<div class="aktionen">
		<button type="button" class="bearbeiten" disabled={!ausgewaehlt.length} onclick={bearbeiten}>
			<Pencil size={18} />
			Markierte Artikel bearbeiten
		</button>
		<button type="button" class="bearbeiten" onclick={neuerArtikel}>
			<TagPlus size={18} />
			Neuer Artikel
		</button>
		<button
			type="button"
			class="bearbeiten"
			disabled={!ausgewaehlt.length}
			onclick={aehnlicherArtikel}
		>
			<Tags size={18} />
			Ähnlichen Artikel hinzufügen
		</button>
	</div>
</div>

{#if vorschau}
	<img
		class="vorschau"
		src={vorschau.src}
		alt=""
		style:left={vorschau.left}
		style:top={vorschau.top}
		style:transform={vorschau.transform}
	/>
{/if}

<style>
	.steuerung {
		display: flex;
		flex-shrink: 0;
		flex-wrap: wrap;
		gap: 1.25rem;
		margin-bottom: 0.75rem;
	}

	.steuerung label {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		cursor: pointer;
	}

	.zurueck {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.3rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--surface);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.zurueck:hover {
		background-color: var(--border);
	}

	.tabelle {
		flex: 1;
		min-height: 0;
		overflow: auto;
	}

	.auswahl-info {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		white-space: nowrap;
	}

	.fuss {
		display: flex;
		flex-shrink: 0;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-top: 0.75rem;
	}

	.aktionen {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.bearbeiten {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.4rem 1rem;
		border: none;
		border-radius: 0.375rem;
		background-color: var(--primary);
		color: #000;
		font: inherit;
		font-weight: 700;
		cursor: pointer;
	}

	.bearbeiten:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.vorschau {
		position: fixed;
		z-index: 400;
		max-width: 40vw;
		max-height: 70vh;
		object-fit: contain;
		pointer-events: none;
		box-shadow: 0 0.25rem 1rem rgba(0, 0, 0, 0.4);
	}

	/* Only the table scrolls sideways, the controls above stay put. */
	:global(.tabelle .dt-container .dt-layout-full) {
		overflow-x: auto;
	}

	/* DataTables follows the theme colours. */
	:global(.tabelle .dt-container) {
		color: var(--text);
	}

	:global(.tabelle .dt-container .dt-search input),
	:global(.tabelle .dt-container .dt-length select) {
		padding: 0.25rem 0.4rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	:global(.tabelle table.dataTable) {
		background-color: transparent;
		color: var(--text);
		font-size: 0.9rem;
	}

	:global(.tabelle table.dataTable thead th),
	:global(.tabelle table.dataTable tbody td) {
		padding: 0.3rem 0.45rem;
		border-bottom: 1px solid var(--border);
		white-space: nowrap;
	}

	:global(.tabelle table.dataTable thead th) {
		color: var(--text);
	}

	:global(.tabelle table.dataTable tbody tr) {
		background-color: transparent;
		cursor: pointer;
	}

	:global(.tabelle table.dataTable tbody tr.markiert) {
		background-color: #1f5fbf !important;
		color: #fff;
	}

	:global(.tabelle .kuller) {
		display: inline-block;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 50%;
		vertical-align: middle;
	}

	:global(.tabelle img.artikel-bild) {
		display: block;
		width: 40px;
		height: 40px;
		border-radius: 0.25rem;
		object-fit: cover;
	}

	:global(.tabelle .dt-container .dt-paging .dt-paging-button) {
		color: var(--text);
	}

	:global(.tabelle .dt-container .dt-paging .dt-paging-button.current) {
		background-color: var(--primary);
		color: #000;
	}
</style>
