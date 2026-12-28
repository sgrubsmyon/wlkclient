<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Search from '@lucide/svelte/icons/search';
	import Alert from '#lib/Alert.svelte';
	import TextInput from '#lib/TextInput.svelte';
	import { api } from '#lib/api.js';
	import type { Produktgruppe } from '#lib/types.js';

	let { q = '' }: { q?: string } = $props();

	let eingabe = $state<string | null>(null);
	const begriff = $derived(eingabe ?? q);
	let gruppen = $state<Produktgruppe[]>([]);
	let offen = $state<number[]>([]);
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

	function suchen(event: SubmitEvent) {
		event.preventDefault();
		goto(resolve(`/artikel/suche?q=${encodeURIComponent(begriff.trim())}`));
	}

	function anzeigen(id: number) {
		goto(resolve('/artikel/produktgruppe/[id]', { id: String(id) }));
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
	<TextInput
		value={begriff}
		onchange={(wert) => (eingabe = wert)}
		placeholder="Artikel durchsuchen…"
	/>
	<button type="submit" class="suchen">
		<Search size={18} />
		Suchen
	</button>
</form>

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
				<button type="button" class="name" onclick={() => anzeigen(wurzel.produktgruppen_id)}>
					{wurzel.produktgruppen_name}
				</button>
				<span class="badge">{wurzel.n_artikel ?? 0}</span>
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
								<button
									type="button"
									class="name"
									onclick={() => anzeigen(gruppe.produktgruppen_id)}
								>
									{gruppe.produktgruppen_name}
								</button>
								<span class="badge">{gruppe.n_artikel ?? 0}</span>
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
												<button
													type="button"
													class="name"
													onclick={() => anzeigen(untergruppe.produktgruppen_id)}
												>
													{untergruppe.produktgruppen_name}
												</button>
												<span class="badge">{untergruppe.n_artikel ?? 0}</span>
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

<style>
	.suche {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 1rem;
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
		flex: 1;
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
		min-width: 2rem;
		margin-right: 0.25rem;
		padding: 0.05rem 0.4rem;
		border-radius: 0.75rem;
		background-color: var(--sidebar-button);
		color: #fff;
		font-size: 0.8rem;
		text-align: center;
	}
</style>
