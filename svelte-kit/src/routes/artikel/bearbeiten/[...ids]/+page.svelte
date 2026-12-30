<script lang="ts">
	import { page } from '$app/state';
	import ArtikelFormular from '#lib/ArtikelFormular.svelte';

	const ids = $derived(
		(page.params.ids ?? '')
			.split(',')
			.map(Number)
			.filter((id) => Number.isInteger(id) && id > 0)
	);
</script>

<ArtikelFormular {ids} />
