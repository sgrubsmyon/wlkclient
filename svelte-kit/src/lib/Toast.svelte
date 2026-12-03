<script lang="ts">
	import type { Snippet } from 'svelte';
	import Alert from './Alert.svelte';

	let { onclose, children }: { onclose: () => void; children: Snippet } = $props();
</script>

<div class="toast">
	<Alert severity="success" {onclose}>{@render children()}</Alert>
</div>

<style>
	.toast {
		position: fixed;
		top: 1rem;
		right: 1rem;
		z-index: 60;
		max-width: 24rem;
	}

	.toast :global(.alert) {
		margin: 0;
	}
</style>
