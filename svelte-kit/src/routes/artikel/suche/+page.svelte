<script lang="ts">
	import { page } from '$app/state';
	import ArtikelTabelle from '#lib/ArtikelTabelle.svelte';

	const q = $derived(page.url.searchParams.get('q') ?? '');
</script>

<main>
	<h1>Artikel</h1>
	{#key q}<ArtikelTabelle search={q} />{/key}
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

	h1 {
		margin: 0 0 0.75rem;
	}
</style>
