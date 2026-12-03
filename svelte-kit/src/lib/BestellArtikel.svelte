<script lang="ts">
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import TriangleExclamationPoint from '@lucide/svelte/icons/triangle-exclamation-point';
	import Thumbnail from '#lib/Thumbnail.svelte';
	import { euro } from '#lib/format.js';
	import { cartThumbnailSize } from '#lib/theme.js';
	import { gesPreis, istVolleVpe, vpeAnzahl } from '#lib/bestellung.svelte.js';
	import type { BestellPosition } from '#lib/bestellung.svelte.js';

	let {
		position,
		readonly = false,
		selected = false,
		onselect,
		onstueckzahl,
		onvpe,
		onremove
	}: {
		position: BestellPosition;
		readonly?: boolean;
		selected?: boolean;
		onselect?: () => void;
		onstueckzahl?: (ref: string, stueckzahl: number) => void;
		onvpe?: (ref: string, anzahl: number) => void;
		onremove?: (ref: string) => void;
	} = $props();

	const vpe = $derived(vpeAnzahl(position));
	const volleVpe = $derived(istVolleVpe(position));
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	class="row"
	class:selected
	role={onselect ? 'button' : undefined}
	tabindex={onselect ? 0 : undefined}
	onclick={() => onselect?.()}
	onkeydown={(event) => {
		if (onselect && (event.key === 'Enter' || event.key === ' ')) {
			event.preventDefault();
			onselect();
		}
	}}
>
	<Thumbnail artikelId={position.artikel_id} size={cartThumbnailSize} />

	<div class="main">
		<div class="top">
			<span class="name" title={position.artikel_name}>{position.artikel_name}</span>
			<span class="gesamt">{euro(gesPreis(position))}</span>
		</div>

		<div class="bottom">
			<span class="lieferant">{position.lieferant_kurzname ?? ''}</span>
			<span class="nr">{position.artikel_nr}</span>
			<span class="preis">{euro(position.vk_preis)} / Stück</span>

			{#if readonly}
				<span class="anzahl" class:ungerade={!volleVpe}>Stückzahl: {position.stueckzahl}</span>
				{#if vpe != null}
					<span class="anzahl" class:ungerade={!volleVpe}>VPE: {vpe}</span>
				{/if}
			{:else}
				<div
					class="qty"
					role="presentation"
					onclick={(event) => event.stopPropagation()}
					onkeydown={(event) => event.stopPropagation()}
				>
					<button
						type="button"
						title="Stückzahl verringern"
						disabled={position.stueckzahl <= 1}
						onclick={() => onstueckzahl?.(position.ref, position.stueckzahl - 1)}
					>
						<Minus size={16} />
					</button>
					<input
						class="qty-input"
						class:ungerade={!volleVpe}
						value={position.stueckzahl}
						inputmode="numeric"
						onchange={(event) => {
							const value = Number.parseInt(event.currentTarget.value, 10);
							if (Number.isFinite(value) && value >= 1) {
								onstueckzahl?.(position.ref, value);
							} else {
								event.currentTarget.value = String(position.stueckzahl);
							}
						}}
					/>
					<button
						type="button"
						title="Stückzahl erhöhen"
						onclick={() => onstueckzahl?.(position.ref, position.stueckzahl + 1)}
					>
						<Plus size={16} />
					</button>
				</div>

				{#if vpe != null}
					<div
						class="qty"
						role="presentation"
						onclick={(event) => event.stopPropagation()}
						onkeydown={(event) => event.stopPropagation()}
					>
						<button
							type="button"
							title="Anzahl VPE verringern"
							disabled={vpe <= 1}
							onclick={() => onvpe?.(position.ref, vpe - 1)}
						>
							<Minus size={16} />
						</button>
						<input
							class="qty-input"
							class:ungerade={!volleVpe}
							value={vpe}
							inputmode="numeric"
							onchange={(event) => {
								const value = Number.parseInt(event.currentTarget.value, 10);
								if (Number.isFinite(value) && value >= 1) onvpe?.(position.ref, value);
								else event.currentTarget.value = String(vpe);
							}}
						/>
						<button
							type="button"
							title="Anzahl VPE erhöhen"
							onclick={() => onvpe?.(position.ref, vpe + 1)}
						>
							<Plus size={16} />
						</button>
						<span class="vpe-label">VPE</span>
					</div>

					{#if !volleVpe}
						<span class="warnung" title="Warnung: keine volle VPE!">
							<TriangleExclamationPoint size={18} />
						</span>
					{/if}
				{/if}

				{#if onremove}
					<button
						type="button"
						class="remove"
						title="Artikel entfernen"
						onclick={(event) => {
							event.stopPropagation();
							onremove(position.ref);
						}}
					>
						<Trash2 size={16} />
					</button>
				{/if}
			{/if}
		</div>
	</div>
</div>

<style>
	.row {
		display: flex;
		gap: 0.75rem;
		padding: 0.5rem;
		border-bottom: 1px solid var(--border);
	}

	.row[role='button'] {
		cursor: pointer;
	}

	.row.selected {
		background-color: var(--selection);
		color: #fff;
	}

	.main {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 0.35rem;
		min-width: 0;
	}

	.top {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.name {
		display: -webkit-box;
		flex: 1;
		min-width: 0;
		overflow: hidden;
		overflow-wrap: anywhere;
		font-size: 1.05rem;
		font-weight: 700;
		line-height: 1.2;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.gesamt {
		flex-shrink: 0;
		font-size: 1.1rem;
		font-weight: 700;
	}

	.bottom {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.75rem;
		font-size: 0.8rem;
	}

	.lieferant {
		font-weight: 600;
	}

	.nr {
		font-style: italic;
		opacity: 0.8;
	}

	.preis,
	.anzahl,
	.vpe-label {
		white-space: nowrap;
	}

	.qty {
		display: flex;
		align-items: center;
		gap: 0.15rem;
	}

	.qty button {
		display: grid;
		place-items: center;
		width: 1.6rem;
		height: 1.6rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background-color: var(--surface);
		color: var(--text);
		cursor: pointer;
	}

	.qty button:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.qty-input {
		width: 3.2rem;
		padding: 0.1rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		font: inherit;
		text-align: center;
	}

	.ungerade {
		color: var(--alert-error);
		font-weight: 700;
	}

	.warnung {
		display: grid;
		place-items: center;
		color: var(--alert-error);
	}

	.remove {
		display: grid;
		place-items: center;
		width: 1.6rem;
		height: 1.6rem;
		margin-left: auto;
		border: none;
		border-radius: 0.25rem;
		background-color: var(--alert-error);
		color: #fff;
		cursor: pointer;
	}

	@media (max-width: 800px) {
		.bottom {
			gap: 0.4rem;
		}

		.nr {
			display: none;
		}
	}
</style>
