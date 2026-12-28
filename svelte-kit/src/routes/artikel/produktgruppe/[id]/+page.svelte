<script lang="ts">
	import { page } from '$app/state';
	import ArtikelSuche from '#lib/ArtikelSuche.svelte';
	import ArtikelTabelle from '#lib/ArtikelTabelle.svelte';

	const id = $derived(Number(page.params.id) || 0);
</script>

<main>
	<h1>Artikel</h1>
	<ArtikelSuche />
	<ArtikelTabelle produktgruppe={id} />
</main>

<style>
	main {
		padding: 1rem;
	}

	h1 {
		margin: 0 0 0.75rem;
	}
</style>
