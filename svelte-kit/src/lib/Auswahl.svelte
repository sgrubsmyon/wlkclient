<script lang="ts">
	import { tick } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';

	type AuswahlOption = { id: number; label: string; color?: string };

	let {
		options,
		value = $bindable(null),
		placeholder = ''
	}: {
		options: AuswahlOption[];
		value?: number | null;
		placeholder?: string;
	} = $props();

	let input: HTMLInputElement | undefined = $state();
	let offen = $state(false);
	let text = $state('');
	let aktiv = $state(-1);

	const gewaehlt = $derived(options.find((option) => option.id === value));
	const label = $derived(gewaehlt?.label ?? '');
	const gefiltert = $derived(
		text.trim()
			? options.filter((option) => option.label.toLowerCase().includes(text.trim().toLowerCase()))
			: options
	);

	async function oeffnen() {
		text = '';
		aktiv = -1;
		offen = true;
		await tick();
		input?.select();
	}

	function schliessen() {
		offen = false;
		text = '';
		aktiv = -1;
	}

	function waehlen(option: AuswahlOption) {
		value = option.id;
		schliessen();
	}

	function onKeydown(event: KeyboardEvent) {
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			if (!offen) void oeffnen();
			else if (gefiltert.length) aktiv = (aktiv + 1) % gefiltert.length;
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			if (gefiltert.length) aktiv = (aktiv - 1 + gefiltert.length) % gefiltert.length;
		} else if (event.key === 'Enter') {
			event.preventDefault();
			if (offen && gefiltert[aktiv]) waehlen(gefiltert[aktiv]);
			else if (offen) schliessen();
		} else if (event.key === 'Escape') {
			schliessen();
		}
	}
</script>

<div class="auswahl">
	{#if !offen && gewaehlt?.color}
		<span class="kuller-eingabe" style:background-color={gewaehlt.color}></span>
	{/if}
	<input
		bind:this={input}
		type="text"
		class:mit-kuller={Boolean(gewaehlt?.color)}
		value={offen ? text : label}
		placeholder={label ? '' : placeholder}
		onfocus={oeffnen}
		onclick={() => {
			if (!offen) void oeffnen();
		}}
		oninput={(event) => {
			text = event.currentTarget.value;
			aktiv = 0;
			offen = true;
		}}
		onkeydown={onKeydown}
		onblur={schliessen}
	/>
	<span class="chevron"><ChevronDown size={16} /></span>
	{#if offen}
		<ul>
			{#each gefiltert as option, index (option.id)}
				<li>
					<button
						type="button"
						class:aktiv={index === aktiv}
						onmousedown={(event) => {
							event.preventDefault();
							waehlen(option);
						}}
					>
						{#if option.color}
							<span class="kuller" style:background-color={option.color}></span>
						{/if}
						{option.label}
					</button>
				</li>
			{/each}
			{#if !gefiltert.length}
				<li class="leer">Keine Treffer</li>
			{/if}
		</ul>
	{/if}
</div>

<style>
	.auswahl {
		position: relative;
	}

	input {
		width: 100%;
		box-sizing: border-box;
		padding: 0.4rem 1.85rem 0.4rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	.chevron {
		position: absolute;
		top: 50%;
		right: 0.5rem;
		display: flex;
		transform: translateY(-50%);
		pointer-events: none;
	}

	input.mit-kuller {
		padding-left: 1.85rem;
	}

	.kuller-eingabe {
		position: absolute;
		top: 50%;
		left: 0.5rem;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 50%;
		transform: translateY(-50%);
		pointer-events: none;
	}

	ul {
		position: absolute;
		z-index: 200;
		top: 100%;
		right: 0;
		left: 0;
		max-height: 15rem;
		margin: 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--surface);
		box-shadow: 0 0.25rem 1rem rgba(0, 0, 0, 0.25);
	}

	button {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		width: 100%;
		padding: 0.35rem 0.5rem;
		border: none;
		background: transparent;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	button:hover,
	button.aktiv {
		background-color: var(--primary);
		color: #000;
	}

	.kuller {
		flex-shrink: 0;
		width: 0.9rem;
		height: 0.9rem;
		border-radius: 50%;
	}

	.leer {
		padding: 0.35rem 0.5rem;
		color: var(--text);
	}
</style>
