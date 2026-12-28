<script lang="ts">
	import { page } from '$app/state';
	import ArtikelSuche from '#lib/ArtikelSuche.svelte';
	import ArtikelTabelle from '#lib/ArtikelTabelle.svelte';

	const q = $derived(page.url.searchParams.get('q') ?? '');
</script>

<main>
	<h1>Artikel</h1>
	<ArtikelSuche {q} />
	{#key q}<ArtikelTabelle search={q} />{/key}
</main>

<style>
	main {
		padding: 1rem;
	}

	h1 {
		margin: 0 0 0.75rem;
	}
</style>
