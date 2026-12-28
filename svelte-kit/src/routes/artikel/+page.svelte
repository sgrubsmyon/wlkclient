<script lang="ts">
	import ArtikelSuche from '#lib/ArtikelSuche.svelte';
</script>

<main>
	<h1>Artikel</h1>
	<ArtikelSuche />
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
