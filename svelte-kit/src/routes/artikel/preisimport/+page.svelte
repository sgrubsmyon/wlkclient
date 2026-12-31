<script lang="ts">
	import { onMount } from 'svelte';
	import FileUp from '@lucide/svelte/icons/file-up';
	import { page } from '$app/state';
	import Alert from '#lib/Alert.svelte';
	import Toast from '#lib/Toast.svelte';
	import { ApiError, api } from '#lib/api.js';
	import type { Produktgruppe } from '#lib/types.js';

	type Aenderung = { feld: string; alt: unknown; neu: unknown };
	type PlanZeile = {
		zeile: number;
		status: string;
		artikel_id: number | null;
		artikel_nr: string;
		artikel_name: string;
		lieferant: string;
		lieferant_id: number | null;
		produktgruppen_id: number | null;
		gruppe: string;
		aenderungen: Aenderung[];
		hinweise: string[];
		webshop_url: string | null;
	};
	type Vorschau = {
		hash: string;
		zeilen: PlanZeile[];
		verschwunden: PlanZeile[];
		zusammenfassung: Record<string, number>;
	};

	const STATUS: Record<string, string> = {
		unveraendert: 'unverändert',
		geaendert: 'Änderung',
		neu: 'neu',
		konflikt: 'Konflikt',
		auslisten: 'auslisten',
		ignoriert: 'ignoriert'
	};

	/** Status filters of the preview table; no active filter shows every row. */
	const FILTER = [
		{ status: 'geaendert', label: 'nur Änderungen zeigen' },
		{ status: 'konflikt', label: 'nur Konflikte zeigen' },
		{ status: 'neu', label: 'nur Neue zeigen' },
		{ status: 'auslisten', label: 'nur Auslisten zeigen' },
		{ status: 'ignoriert', label: 'nur Ignorierte zeigen' }
	] as const;

	let datei = $state<File | null>(null);
	let vorschau = $state<Vorschau | null>(null);
	let gruppen = $state<Produktgruppe[]>([]);
	let lieferanten = $state<{ lieferant_id: number; lieferant_name: string }[]>([]);
	let gewaehlt = $state<Record<number, boolean>>({});
	let auslisten = $state<Record<number, boolean>>({});
	let gruppenWahl = $state<Record<number, number | null>>({});
	let lieferantWahl = $state<Record<number, number | null>>({});
	let busy = $state(false);
	let filter = $state<Record<string, boolean>>({ geaendert: true });
	let fehler = $state<string | null>(null);
	let hinweis = $state<string | null>(null);

	onMount(async () => {
		gruppen = await api<Produktgruppe[]>('produktgruppe/');
		lieferanten = await api<{ lieferant_id: number; lieferant_name: string }[]>('lieferant/');
	});

	const anzahl = $derived(
		Object.values(gewaehlt).filter(Boolean).length + Object.values(auslisten).filter(Boolean).length
	);

	const sichtbar = $derived.by(() => {
		const zeilen = vorschau?.zeilen ?? [];
		const aktiv: string[] = FILTER.filter((eintrag) => filter[eintrag.status]).map(
			(eintrag) => eintrag.status
		);
		return aktiv.length ? zeilen.filter((zeile) => aktiv.includes(zeile.status)) : zeilen;
	});

	function wert(value: unknown) {
		if (value === null || value === undefined) return '–';
		return typeof value === 'number'
			? value.toLocaleString('de-DE', { maximumFractionDigits: 5 })
			: String(value);
	}

	/** Supplier name of the shop DB, falling back to the label of the template. */
	function lieferantName(zeile: PlanZeile) {
		const bekannt = lieferanten.find((lieferant) => lieferant.lieferant_id === zeile.lieferant_id);
		return bekannt?.lieferant_name ?? (zeile.lieferant || '–');
	}

	function details(zeile: PlanZeile) {
		const aenderungen = zeile.aenderungen.map(
			(aenderung) => `${aenderung.feld}: ${wert(aenderung.alt)} → ${wert(aenderung.neu)}`
		);
		return [...aenderungen, ...zeile.hinweise].join(' · ');
	}

	async function laden() {
		if (!datei) return;
		busy = true;
		fehler = null;
		hinweis = null;
		try {
			const formular = new FormData();
			formular.set('file', datei);
			const plan = await api<Vorschau>('import/fhz/vorschau', { method: 'POST', body: formular });
			vorschau = plan;
			gewaehlt = Object.fromEntries(
				plan.zeilen.map((zeile) => [
					zeile.zeile,
					zeile.status === 'geaendert' || zeile.status === 'auslisten'
				])
			);
			auslisten = Object.fromEntries(plan.verschwunden.map((zeile) => [zeile.artikel_id, true]));
			gruppenWahl = Object.fromEntries(
				plan.zeilen
					.filter((zeile) => zeile.status === 'neu')
					.map((zeile) => [zeile.zeile, zeile.produktgruppen_id])
			);
			lieferantWahl = Object.fromEntries(
				plan.zeilen
					.filter((zeile) => zeile.status === 'neu')
					.map((zeile) => [zeile.zeile, zeile.lieferant_id])
			);
		} catch (caught) {
			fehler =
				caught instanceof ApiError || caught instanceof Error ? caught.message : String(caught);
			vorschau = null;
		} finally {
			busy = false;
		}
	}

	async function uebernehmen() {
		if (!datei || !vorschau) return;
		const freigaben: Record<string, { produktgruppen_id?: number; lieferant_id?: number }> = {};
		for (const zeile of vorschau.zeilen) {
			if (!gewaehlt[zeile.zeile]) continue;
			if (zeile.status === 'neu') {
				freigaben[String(zeile.zeile)] = {
					produktgruppen_id: gruppenWahl[zeile.zeile] ?? undefined,
					lieferant_id: lieferantWahl[zeile.zeile] ?? undefined
				};
			} else {
				freigaben[String(zeile.zeile)] = {};
			}
		}
		const auszulisten = Object.entries(auslisten)
			.filter(([, aktiv]) => aktiv)
			.map(([artikelId]) => Number(artikelId));

		busy = true;
		fehler = null;
		try {
			const formular = new FormData();
			formular.set('file', datei);
			formular.set('hash', vorschau.hash);
			formular.set('freigaben', JSON.stringify(freigaben));
			formular.set('auslisten', JSON.stringify(auszulisten));
			const ergebnis = await api<{
				ergebnisse: { status: string; artikel_nr: string; fehler?: string }[];
			}>('import/fhz/anwenden', { method: 'POST', body: formular });
			const zaehler: Record<string, number> = {};
			for (const eintrag of ergebnis.ergebnisse) {
				zaehler[eintrag.status] = (zaehler[eintrag.status] ?? 0) + 1;
			}
			hinweis =
				'Übernommen: ' +
				(Object.entries(zaehler)
					.map(([status, anzahl]) => `${anzahl} ${status}`)
					.join(', ') || 'nichts');
			vorschau = null;
			datei = null;
		} catch (caught) {
			fehler =
				caught instanceof ApiError || caught instanceof Error ? caught.message : String(caught);
		} finally {
			busy = false;
		}
	}
</script>

{#if page.data.user?.role !== 'admin'}
	<Alert severity="warn"
		>Nur Administratorinnen und Administratoren dürfen die Preisliste einlesen.</Alert
	>
{:else}
	<main>
		<h1><FileUp size={22} /> Preisänderung einlesen (FHZ)</h1>

		<section class="hochladen">
			<input
				type="file"
				accept=".ods"
				onchange={(event) => {
					datei = event.currentTarget.files?.[0] ?? null;
					vorschau = null;
				}}
			/>
			<button type="button" class="primary" disabled={!datei || busy} onclick={laden}>
				Vorschau
			</button>
			{#if busy}<span class="hinweis">rechnet …</span>{/if}
		</section>

		{#if fehler}
			<Alert severity="error" onclose={() => (fehler = null)}>{fehler}</Alert>
		{/if}

		{#if vorschau}
			<p class="zusammenfassung">
				{Object.entries(vorschau.zusammenfassung)
					.map(([status, anzahl]) => `${anzahl} ${STATUS[status] ?? status}`)
					.join(' · ')}
				– {anzahl} Zeilen ausgewählt
			</p>

			<div class="filter">
				{#each FILTER as eintrag (eintrag.status)}
					<label>
						<input type="checkbox" bind:checked={filter[eintrag.status]} />
						{eintrag.label}
						{#if vorschau.zusammenfassung[eintrag.status]}
							({vorschau.zusammenfassung[eintrag.status]})
						{/if}
					</label>
				{/each}
			</div>

			<div class="tabelle">
				<table>
					<thead>
						<tr>
							<th>Übernehmen</th>
							<th>Zeile</th>
							<th>Lieferant</th>
							<th>Artikel-Nr.</th>
							<th>Name</th>
							<th>Status</th>
							<th>Änderung / Hinweis</th>
						</tr>
					</thead>
					<tbody>
						{#each sichtbar as zeile (zeile.zeile)}
							<tr class={zeile.status}>
								<td>
									{#if ['geaendert', 'auslisten', 'neu'].includes(zeile.status)}
										<input type="checkbox" bind:checked={gewaehlt[zeile.zeile]} />
									{/if}
								</td>
								<td>{zeile.zeile}</td>
								<td>{lieferantName(zeile)}</td>
								<td>{zeile.artikel_nr}</td>
								<td>{zeile.artikel_name}</td>
								<td>{STATUS[zeile.status] ?? zeile.status}</td>
								<td>
									{details(zeile)}
									{#if zeile.status === 'konflikt' && zeile.webshop_url}
										<div>
											<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
											<a href={zeile.webshop_url} target="_blank" rel="noopener noreferrer">
												Link zum Webshop
											</a>
										</div>
									{/if}
									{#if zeile.status === 'neu'}
										<div class="neu-auswahl">
											<label>
												Lieferant
												<select bind:value={lieferantWahl[zeile.zeile]}>
													<option value={null}>–</option>
													{#each lieferanten as lieferant (lieferant.lieferant_id)}
														<option value={lieferant.lieferant_id}
															>{lieferant.lieferant_name}</option
														>
													{/each}
												</select>
											</label>
											<label>
												Produktgruppe
												<select bind:value={gruppenWahl[zeile.zeile]}>
													<option value={null}>–</option>
													{#each gruppen as gruppe (gruppe.produktgruppen_id)}
														<option value={gruppe.produktgruppen_id}
															>{gruppe.produktgruppen_name}</option
														>
													{/each}
												</select>
											</label>
										</div>
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			{#if vorschau.verschwunden.length}
				<h2>Nicht mehr in der Vorlage</h2>
				<table>
					<thead>
						<tr><th>Auslisten</th><th>Artikel-Nr.</th><th>Name</th><th>Status</th></tr>
					</thead>
					<tbody>
						{#each vorschau.verschwunden as zeile (zeile.artikel_id)}
							<tr>
								<td><input type="checkbox" bind:checked={auslisten[zeile.artikel_id ?? 0]} /></td>
								<td>{zeile.artikel_nr}</td>
								<td>{zeile.artikel_name}</td>
								<td>wird ausgelistet (bleibt kassierbar)</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}

			<div class="aktionen">
				<button type="button" class="primary" disabled={busy || anzahl === 0} onclick={uebernehmen}>
					{anzahl} Zeilen übernehmen
				</button>
			</div>
		{/if}
	</main>
{/if}

{#if hinweis}
	<Toast severity="success" onclose={() => (hinweis = null)}>{hinweis}</Toast>
{/if}

<style>
	main {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		padding: 1rem;
	}

	h1 {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin: 0;
		font-size: 1.4rem;
	}

	.hochladen {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.zusammenfassung {
		margin: 0;
		font-weight: bold;
	}

	.filter {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 1.2rem;
		font-size: 0.9rem;
	}

	.filter label {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.tabelle {
		max-height: 60vh;
		overflow: auto;
		border: 1px solid var(--border, #ccc);
	}

	table {
		width: 100%;
		border-collapse: collapse;
	}

	th,
	td {
		padding: 0.35rem 0.5rem;
		text-align: left;
		vertical-align: top;
		border-bottom: 1px solid var(--border, #ddd);
	}

	tr.konflikt td {
		background: rgba(200, 0, 0, 0.12);
	}

	tr.auslisten td,
	tr.verschwunden td {
		background: rgba(200, 120, 0, 0.12);
	}

	tr.neu td {
		background: rgba(0, 140, 0, 0.12);
	}

	.neu-auswahl {
		display: flex;
		gap: 1rem;
		margin-top: 0.4rem;
	}

	.neu-auswahl label {
		display: flex;
		flex-direction: column;
		font-size: 0.85rem;
	}

	.aktionen {
		display: flex;
		justify-content: flex-end;
	}

	button.primary {
		padding: 0.5rem 1rem;
		cursor: pointer;
	}

	.hinweis {
		font-style: italic;
	}
</style>
