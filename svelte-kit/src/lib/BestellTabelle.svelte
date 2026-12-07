<script lang="ts">
	import { onDestroy } from 'svelte';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import TriangleExclamationPoint from '@lucide/svelte/icons/triangle-exclamation-point';
	import 'datatables.net-dt/css/dataTables.dataTables.css';
	import { euro } from '#lib/format.js';
	import { gesPreis, istVolleVpe, vpeAnzahl, beliebtheitInfo } from '#lib/bestellung.svelte.js';
	import type { BestellPosition } from '#lib/bestellung.svelte.js';

	let {
		positionen,
		onstueckzahl,
		onvpe,
		onremove
	}: {
		positionen: BestellPosition[];
		onstueckzahl?: (ref: string, stueckzahl: number) => void;
		onvpe?: (ref: string, anzahl: number) => void;
		onremove?: (ref: string) => void;
	} = $props();

	let tableEl = $state<HTMLTableElement>();
	let dataTable: { destroy: () => void } | undefined;
	let generation = 0;

	// Adding or removing rows has to destroy the table first: DataTables drops rows
	// it does not know about, and Svelte would then update a detached tbody.
	const refs = $derived(positionen.map((row) => row.ref).join('|'));

	$effect.pre(() => {
		void refs;
		dataTable?.destroy();
		dataTable = undefined;
	});

	$effect(() => {
		void refs;
		void initTable();
	});

	async function initTable() {
		const element = tableEl;
		if (!element) return;
		const lauf = ++generation;
		dataTable?.destroy();
		dataTable = undefined;
		const { default: DataTable } = await import('datatables.net-dt');
		if (lauf !== generation) return;
		const smallScreen = window.matchMedia('(max-width: 1100px)').matches;
		dataTable = new DataTable(element, {
			order: [],
			pageLength: smallScreen ? 10 : 25,
			lengthMenu: [10, 25, 50, 100],
			columnDefs: onremove ? [{ orderable: false, searchable: false, targets: 9 }] : [],
			language: {
				search: 'Suche:',
				lengthMenu: '_MENU_ pro Seite',
				info: '_START_ bis _END_ von _TOTAL_ Einträgen',
				infoEmpty: 'Keine Einträge',
				infoFiltered: '(gefiltert von _MAX_)',
				zeroRecords: 'Keine Positionen gefunden',
				emptyTable: 'Die Bestellung ist leer',
				paginate: { first: 'Erste', previous: 'Zurück', next: 'Weiter', last: 'Letzte' }
			}
		});
	}

	onDestroy(() => dataTable?.destroy());
</script>

<div class="tabelle">
	<table class="display" bind:this={tableEl}>
		<thead>
			<tr>
				<th>Pos.</th>
				<th>Artikel</th>
				<th>Beliebtheit</th>
				<th>Lieferant</th>
				<th>Art.-Nr.</th>
				<th>VK-Preis</th>
				<th>Stückzahl</th>
				<th>VPE</th>
				<th>Gesamt</th>
				{#if onremove}
					<th></th>
				{/if}
			</tr>
		</thead>
		<tbody>
			{#each positionen as position, index (position.ref)}
				{@const vpe = vpeAnzahl(position)}
				<tr>
					<td data-order={index + 1}>{index + 1}</td>
					<td>{position.artikel_name}</td>
					<td data-order={position.beliebtheit ?? 0}>
						<span
							class="kuller"
							style:background-color={beliebtheitInfo(position.beliebtheit).color}
							title={beliebtheitInfo(position.beliebtheit).text}
						></span>
					</td>
					<td>{position.lieferant_kurzname ?? ''}</td>
					<td>{position.artikel_nr}</td>
					<td data-order={position.vk_preis ?? 0}>{euro(position.vk_preis)}</td>
					<td data-order={position.stueckzahl}>
						{#if onstueckzahl}
							<input
								class="qty-input"
								class:ungerade={!istVolleVpe(position)}
								value={position.stueckzahl}
								inputmode="numeric"
								aria-label="Stückzahl"
								onchange={(event) => {
									const value = Number.parseInt(event.currentTarget.value, 10);
									if (Number.isFinite(value) && value >= 1) onstueckzahl(position.ref, value);
									else event.currentTarget.value = String(position.stueckzahl);
								}}
							/>
						{:else}
							<span class:ungerade={!istVolleVpe(position)}>{position.stueckzahl}</span>
						{/if}
					</td>
					<td data-order={vpe ?? 0}>
						{#if vpe != null && onvpe}
							<input
								class="qty-input"
								class:ungerade={!istVolleVpe(position)}
								value={vpe}
								inputmode="numeric"
								aria-label="Anzahl VPE"
								onchange={(event) => {
									const value = Number.parseInt(event.currentTarget.value, 10);
									if (Number.isFinite(value) && value >= 1) onvpe(position.ref, value);
									else event.currentTarget.value = String(vpe);
								}}
							/>
						{:else}
							<span class:ungerade={!istVolleVpe(position)}>{vpe ?? '–'}</span>
						{/if}
						{#if !istVolleVpe(position)}
							<span class="warnung" title="Warnung: keine volle VPE!">
								<TriangleExclamationPoint size={16} />
							</span>
						{/if}
					</td>
					<td data-order={gesPreis(position)}>{euro(gesPreis(position))}</td>
					{#if onremove}
						<td>
							<button
								type="button"
								class="remove"
								title="Artikel entfernen"
								onclick={() => onremove(position.ref)}
							>
								<Trash2 size={16} />
							</button>
						</td>
					{/if}
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	/* Only the table scrolls sideways, the page layout stays put. */
	.tabelle {
		min-width: 0;
		overflow-x: auto;
	}

	.kuller {
		display: inline-block;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 50%;
		vertical-align: middle;
	}

	.qty-input {
		width: 4rem;
		padding: 0.1rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
		text-align: center;
	}

	.ungerade {
		color: var(--alert-error);
		font-weight: 700;
	}

	.warnung {
		display: inline-grid;
		vertical-align: middle;
		margin-left: 0.25rem;
		color: var(--alert-error);
	}

	.remove {
		display: grid;
		place-items: center;
		width: 1.75rem;
		height: 1.75rem;
		border: none;
		border-radius: 0.25rem;
		background-color: var(--alert-error);
		color: #fff;
		cursor: pointer;
	}

	/* DataTables follows the theme colours. */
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

	:global(.dt-container .dt-paging .dt-paging-button) {
		color: var(--text);
	}

	:global(.dt-container .dt-paging .dt-paging-button.current) {
		background-color: var(--primary);
		color: #000;
	}
</style>
