<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Search from '@lucide/svelte/icons/search';
	import TagPlus from '@lucide/svelte/icons/tag-plus';
	import Alert from '#lib/Alert.svelte';
	import TextInput from '#lib/TextInput.svelte';
	import { api } from '#lib/api.js';
	import type { Produktgruppe } from '#lib/types.js';

	const start = page.url.searchParams;
	let begriff = $state(start.get('q') ?? '');
	let offen = $state(
		(start.get('offen') ?? '')
			.split(',')
			.map(Number)
			.filter((id) => Number.isInteger(id) && id > 0)
	);
	let gruppen = $state<Produktgruppe[]>([]);
	let error = $state<string | null>(null);

	const wurzeln = $derived(
		gruppen.filter((g) => g.toplevel_id !== null && g.sub_id === null && g.subsub_id === null)
	);

	function kinder(gruppe: Produktgruppe) {
		return gruppen.filter(
			(g) => g.toplevel_id === gruppe.toplevel_id && g.sub_id !== null && g.subsub_id === null
		);
	}

	function enkel(gruppe: Produktgruppe) {
		return gruppen.filter(
			(g) =>
				g.toplevel_id === gruppe.toplevel_id && g.sub_id === gruppe.sub_id && g.subsub_id !== null
		);
	}

	function umschalten(id: number) {
		offen = offen.includes(id) ? offen.filter((other) => other !== id) : [...offen, id];
	}

	/** Expanded groups count their own articles, collapsed ones include the subgroups. */
	function anzahl(gruppe: Produktgruppe) {
		return (
			(offen.includes(gruppe.produktgruppen_id) ? gruppe.n_artikel : gruppe.n_artikel_rekursiv) ?? 0
		);
	}

	/** The /artikel state to return to: search term and expanded groups. */
	function zustandsUrl() {
		const params = new SvelteURLSearchParams();
		if (begriff.trim()) params.set('q', begriff.trim());
		if (offen.length) params.set('offen', offen.join(','));
		const query = params.toString();
		return query ? `${resolve('/artikel')}?${query}` : resolve('/artikel');
	}

	function suchen(event: SubmitEvent) {
		event.preventDefault();
		const params = new SvelteURLSearchParams();
		params.set('q', begriff.trim());
		params.set('zurueck', zustandsUrl());
		goto(resolve(`/artikel/suche?${params.toString()}`));
	}

	function anzeigen(gruppe: Produktgruppe) {
		const params = new SvelteURLSearchParams();
		if (!offen.includes(gruppe.produktgruppen_id)) params.set('rekursiv', 'true');
		params.set('zurueck', zustandsUrl());
		const ziel = resolve('/artikel/produktgruppe/[id]', { id: String(gruppe.produktgruppen_id) });
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(`${ziel}?${params.toString()}`);
	}

	/** Open the empty article form; back returns to this tree state. */
	function neuerArtikel() {
		const params = new SvelteURLSearchParams();
		params.set('zurueck', zustandsUrl());
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(`${resolve('/artikel/neu')}?${params.toString()}`);
	}

	onMount(async () => {
		try {
			gruppen = await api<Produktgruppe[]>('produktgruppe/?limit=500');
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		}
	});
</script>

{#if error}
	<Alert severity="error">{error}</Alert>
{/if}

<form class="suche" onsubmit={suchen}>
	<TextInput bind:value={begriff} placeholder="Artikel durchsuchen…" />
	<button type="submit" class="suchen">
		<Search size={18} />
		Suchen
	</button>
</form>

<p>Alle Artikel einer Produktgruppe durch Klick auf die Produktgruppe anzeigen.</p>
<h3>Produktgruppen</h3>

<div class="baum-box">
	<ul class="baum">
		{#each wurzeln as wurzel (wurzel.produktgruppen_id)}
			{@const untergruppen = kinder(wurzel)}
			<li>
				<div
					class="zeile"
					class:aktiv={page.url.pathname === `/artikel/produktgruppe/${wurzel.produktgruppen_id}`}
				>
					{#if untergruppen.length}
						<button
							type="button"
							class="klappen"
							title={offen.includes(wurzel.produktgruppen_id) ? 'Einklappen' : 'Ausklappen'}
							onclick={() => umschalten(wurzel.produktgruppen_id)}
						>
							{#if offen.includes(wurzel.produktgruppen_id)}
								<ChevronDown size={16} />
							{:else}
								<ChevronRight size={16} />
							{/if}
						</button>
					{:else}
						<span class="platz"></span>
					{/if}
					<button type="button" class="name" onclick={() => anzeigen(wurzel)}>
						{wurzel.produktgruppen_name}
					</button>
					<span class="badge">{anzahl(wurzel)}</span>
				</div>
				{#if offen.includes(wurzel.produktgruppen_id)}
					<ul>
						{#each untergruppen as gruppe (gruppe.produktgruppen_id)}
							{@const unteruntergruppen = enkel(gruppe)}
							<li>
								<div
									class="zeile"
									class:aktiv={page.url.pathname ===
										`/artikel/produktgruppe/${gruppe.produktgruppen_id}`}
									style:padding-left="1.5rem"
								>
									{#if unteruntergruppen.length}
										<button
											type="button"
											class="klappen"
											title={offen.includes(gruppe.produktgruppen_id) ? 'Einklappen' : 'Ausklappen'}
											onclick={() => umschalten(gruppe.produktgruppen_id)}
										>
											{#if offen.includes(gruppe.produktgruppen_id)}
												<ChevronDown size={16} />
											{:else}
												<ChevronRight size={16} />
											{/if}
										</button>
									{:else}
										<span class="platz"></span>
									{/if}
									<button type="button" class="name" onclick={() => anzeigen(gruppe)}>
										{gruppe.produktgruppen_name}
									</button>
									<span class="badge">{anzahl(gruppe)}</span>
								</div>
								{#if offen.includes(gruppe.produktgruppen_id)}
									<ul>
										{#each unteruntergruppen as untergruppe (untergruppe.produktgruppen_id)}
											<li>
												<div
													class="zeile"
													class:aktiv={page.url.pathname ===
														`/artikel/produktgruppe/${untergruppe.produktgruppen_id}`}
													style:padding-left="3rem"
												>
													<span class="platz"></span>
													<button type="button" class="name" onclick={() => anzeigen(untergruppe)}>
														{untergruppe.produktgruppen_name}
													</button>
													<span class="badge">{anzahl(untergruppe)}</span>
												</div>
											</li>
										{/each}
									</ul>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</li>
		{/each}
	</ul>
</div>

<div class="fuss">
	<button type="button" class="neu" onclick={neuerArtikel}>
		<TagPlus size={18} />
		Neuer Artikel
	</button>
</div>

<style>
	.suche {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
	}

	.suchen {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.4rem 1rem;
		border: none;
		border-radius: 0.375rem;
		background-color: var(--green);
		color: #000;
		font: inherit;
		font-weight: 700;
		white-space: nowrap;
		cursor: pointer;
	}

	.suchen:hover {
		filter: brightness(0.92);
	}

	p {
		margin: 0 0 0.75rem;
	}

	h3 {
		margin: 0 0 0.5rem;
	}

	.fuss {
		display: flex;
		flex-shrink: 0;
		justify-content: flex-end;
		margin-top: 0.75rem;
	}

	.neu {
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

	.neu:hover {
		background-color: var(--border);
	}

	.baum-box {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 0.5rem;
		border-radius: 0.5rem;
		background-color: var(--gruppe-bg);
	}

	.baum,
	.baum ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.zeile {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		border-radius: 0.25rem;
	}

	.zeile:hover {
		background-color: var(--border);
	}

	.zeile.aktiv {
		background-color: var(--primary);
		color: #000;
	}

	.klappen,
	.platz {
		display: grid;
		flex-shrink: 0;
		place-items: center;
		width: 1.5rem;
		height: 1.5rem;
	}

	.klappen {
		padding: 0;
		border: none;
		background: transparent;
		color: inherit;
		cursor: pointer;
	}

	.name {
		flex: 0 1 auto;
		min-width: 0;
		padding: 0.2rem 0;
		border: none;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.badge {
		flex-shrink: 0;
		min-width: 1rem;
		margin-left: 0.5rem;
		padding: 0.05rem 0.4rem;
		border-radius: 0.75rem;
		/* background-color: var(--sidebar-button);
		   color: #fff; */
		background-color: #98cfd3;
		color: #3354af;
		font-size: 0.8rem;
		text-align: center;
	}
</style>
