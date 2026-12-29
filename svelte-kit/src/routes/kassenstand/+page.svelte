<script lang="ts">
	import { onMount, tick } from 'svelte';
	import 'datatables.net-dt/css/dataTables.dataTables.css';
	import Alert from '#lib/Alert.svelte';
	import Toast from '#lib/Toast.svelte';
	import { api } from '#lib/api.js';
	import { euro, parseDecimal, parseTimestamp } from '#lib/format.js';

	type Kassenstand = {
		kassenstand_id: number;
		buchungsdatum: string;
		neuer_kassenstand: number;
		manuell: boolean;
		entnahme: boolean;
		beleg_nr: number | null;
		kommentar: string | null;
		user_id: number | null;
		username: string | null;
	};

	let betrag = $state('');
	let begruendung = $state('');
	let entnahme = $state(false);
	let von = $state('');
	let bis = $state('');
	let nurManuell = $state(false);

	let eintraege = $state<Kassenstand[]>([]);
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let meldung = $state<string | null>(null);

	let tableEl: HTMLTableElement | undefined = $state();
	let dataTable: { destroy: () => void } | undefined;

	const bereit = $derived(Boolean(betrag.trim() && begruendung.trim()));

	// Ziffern mit höchstens einem Trennzeichen und zwei Nachkommastellen.
	function betragEingabe(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		if (/^\d*[.,]?\d{0,2}$/.test(input.value)) betrag = input.value;
		else input.value = betrag;
	}

	function datum(value: string) {
		const date = parseTimestamp(value);
		const wochentag = date.toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2);
		return `${wochentag}, ${date.toLocaleString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			year: '2-digit',
			hour: '2-digit',
			minute: '2-digit'
		})}`;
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
			language: {
				search: 'Suche:',
				lengthMenu: '_MENU_ pro Seite',
				info: '_START_ bis _END_ von _TOTAL_ Einträgen',
				infoEmpty: 'Keine Einträge',
				infoFiltered: '(gefiltert von _MAX_)',
				zeroRecords: 'Keine Kassenstandsänderungen gefunden',
				emptyTable: 'Keine Kassenstandsänderungen vorhanden',
				paginate: { first: 'Erste', previous: 'Zurück', next: 'Weiter', last: 'Letzte' }
			}
		});
	}

	async function load() {
		dataTable?.destroy();
		dataTable = undefined;
		loading = true;
		error = null;
		try {
			let path = 'kassenstand/?limit=100';
			if (!nurManuell) path += '&belege=true';
			if (von) path += `&von=${encodeURIComponent(new Date(`${von}T00:00:00`).toISOString())}`;
			if (bis) path += `&bis=${encodeURIComponent(new Date(`${bis}T23:59:59.999`).toISOString())}`;
			eintraege = await api<Kassenstand[]>(path);
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
			eintraege = [];
		} finally {
			loading = false;
		}
		await tick();
		await initTable();
	}

	async function abschicken(event: SubmitEvent) {
		event.preventDefault();
		const wert = parseDecimal(betrag);
		if (wert == null) {
			error = 'Bitte einen gültigen Betrag eingeben.';
			return;
		}
		busy = true;
		error = null;
		meldung = null;
		try {
			await api('kassenstand/', {
				method: 'POST',
				body: JSON.stringify({
					neuer_kassenstand: wert,
					manuell: true,
					entnahme,
					kommentar: begruendung.trim()
				})
			});
			betrag = '';
			begruendung = '';
			entnahme = false;
			meldung = 'Kassenstand gesetzt.';
			await load();
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			busy = false;
		}
	}

	onMount(load);
</script>

<main>
	<h1>Kassenstand</h1>

	{#if error}
		<Alert severity="error">{error}</Alert>
	{/if}
	{#if meldung}
		<Toast onclose={() => (meldung = null)}>{meldung}</Toast>
	{/if}

	<form class="setzen" onsubmit={abschicken}>
		<label>
			<span>Kassenstand setzen</span>
			<div class="betrag">
				<input
					type="text"
					inputmode="decimal"
					placeholder="0,00"
					value={betrag}
					oninput={betragEingabe}
				/>
				<span class="waehrung">€</span>
			</div>
		</label>
		<label>
			<span>Begründung</span>
			<input type="text" maxlength="70" bind:value={begruendung} />
		</label>
		<label class="entnahme">
			<input type="checkbox" bind:checked={entnahme} />
			Entnahme
		</label>
		<button type="submit" class="primary" disabled={!bereit || busy}>Abschicken</button>
	</form>

	<div class="filter">
		<span class="filter-label">Filtern:</span>
		<label for="von">Von:</label>
		<input id="von" type="date" bind:value={von} onchange={() => load()} />
		<label for="bis">Bis:</label>
		<input id="bis" type="date" bind:value={bis} onchange={() => load()} />
		<label class="manuell">
			<input type="checkbox" bind:checked={nurManuell} onchange={() => load()} />
			Nur manuelle anzeigen
		</label>
	</div>

	{#if loading}
		<p class="hinweis">Lade Kassenstand…</p>
	{:else}
		<table class="display" bind:this={tableEl}>
			<thead>
				<tr>
					<th>ID</th>
					<th>Buchungsdatum</th>
					<th>Neuer Kassenstand</th>
					<th>Manuell</th>
					<th>Entnahme</th>
					<th>Beleg</th>
					<th>Kommentar</th>
					<th>User</th>
				</tr>
			</thead>
			<tbody>
				{#each eintraege as eintrag (eintrag.kassenstand_id)}
					<tr>
						<td>{eintrag.kassenstand_id}</td>
						<td data-order={eintrag.buchungsdatum}>{datum(eintrag.buchungsdatum)}</td>
						<td data-order={eintrag.neuer_kassenstand}>
							{euro(eintrag.neuer_kassenstand)}
						</td>
						<td>{eintrag.manuell ? 'Ja' : 'Nein'}</td>
						<td>{eintrag.entnahme ? 'Ja' : 'Nein'}</td>
						<td>{eintrag.beleg_nr ?? ''}</td>
						<td>{eintrag.kommentar ?? ''}</td>
						<td>{eintrag.username ?? ''}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}
</main>

<style>
	main {
		display: flex;
		flex: 1;
		flex-direction: column;
		box-sizing: border-box;
		min-height: 0;
		padding: 1rem;
		overflow: hidden;
	}

	/* Everything except the table keeps its natural height. */
	main > :global(*:not(.dt-container)) {
		flex: none;
	}

	h1 {
		margin: 0 0 1rem;
	}

	.setzen {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 1rem;
		margin-bottom: 1.5rem;
	}

	label {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	label > span {
		font-size: 0.85rem;
		font-weight: 600;
	}

	input[type='text'],
	input[type='date'] {
		padding: 0.4rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	.betrag {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.betrag input {
		width: 10rem;
		text-align: right;
	}

	.waehrung {
		font-weight: 600;
	}

	button.primary {
		padding: 0.45rem 1rem;
		border: none;
		border-radius: 0.375rem;
		background-color: var(--primary);
		color: #000;
		font: inherit;
		font-weight: 700;
		cursor: pointer;
	}

	button.primary:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.filter {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.filter-label {
		font-weight: 700;
	}

	.setzen .entnahme {
		flex-direction: row;
		align-items: center;
		gap: 0.35rem;
	}

	.filter label {
		flex-direction: row;
		align-items: center;
	}

	.filter .manuell {
		gap: 0.35rem;
	}

	.hinweis {
		margin: 0;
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

	:global(.dt-container .dt-paging .dt-paging-button) {
		color: var(--text);
	}

	:global(.dt-container .dt-paging .dt-paging-button.current) {
		background-color: var(--primary);
		color: #000;
	}
</style>
