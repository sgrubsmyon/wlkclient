<script lang="ts">
	let {
		artikelId,
		size = 40,
		vorschau = false,
		version = Date.now(),
		src: eigeneSrc = null
	}: {
		artikelId: number | null | undefined;
		size?: number;
		vorschau?: boolean;
		version?: number;
		/** Overrides the API picture, e.g. a local preview of an unsaved article. */
		src?: string | null;
	} = $props();

	let failed = $state(false);
	let gross = $state<{ left: string; top: string; transform: string } | null>(null);
	const src = $derived(
		eigeneSrc ?? (artikelId == null ? null : `/api/artikel/${artikelId}/bild?v=${version}`)
	);

	$effect(() => {
		void src;
		failed = false;
	});

	// Fixed-position preview at the cursor, flipped near the viewport edges.
	function zeigeVorschau(event: MouseEvent) {
		if (!vorschau) return;
		const { clientX: x, clientY: y } = event;
		const xFlip = x > window.innerWidth / 2;
		const yFlip = y > window.innerHeight / 2;
		gross = {
			left: `${x}px`,
			top: `${y}px`,
			transform: `translate(${xFlip ? 'calc(-100% - 1rem)' : '1rem'}, ${yFlip ? 'calc(-100% - 1rem)' : '1rem'})`
		};
	}
</script>

{#if src && !failed}
	<img
		{src}
		alt=""
		width={size}
		height={size}
		style:width="{size}px"
		style:height="{size}px"
		onerror={() => (failed = true)}
		onmouseenter={zeigeVorschau}
		onmouseleave={() => (gross = null)}
	/>
{:else}
	<div class="placeholder" style:width="{size}px" style:height="{size}px">N/A</div>
{/if}

{#if gross}
	<img
		class="vorschau"
		{src}
		alt=""
		style:left={gross.left}
		style:top={gross.top}
		style:transform={gross.transform}
	/>
{/if}

<style>
	img,
	.placeholder {
		flex-shrink: 0;
		border-radius: 0.25rem;
		object-fit: cover;
	}

	.placeholder {
		display: grid;
		place-items: center;
		background-color: #bdbdbd;
		color: #555;
		font-size: 0.65rem;
	}

	.vorschau {
		position: fixed;
		z-index: 100;
		max-width: 40vw;
		max-height: 70vh;
		object-fit: contain;
		pointer-events: none;
		box-shadow: 0 0.25rem 1rem rgba(0, 0, 0, 0.4);
	}
</style>
