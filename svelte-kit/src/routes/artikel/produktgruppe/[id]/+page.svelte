<script lang="ts">
	import { page } from '$app/state';
	import ArtikelTabelle from '#lib/ArtikelTabelle.svelte';

	const id = $derived(Number(page.params.id) || 0);
	const rekursiv = $derived(page.url.searchParams.get('rekursiv') === 'true');
</script>

<main>
	<h1>Artikel</h1>
	<ArtikelTabelle produktgruppe={id} {rekursiv} />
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
