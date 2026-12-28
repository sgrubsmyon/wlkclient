<script lang="ts">
	import type { Snippet } from 'svelte';
	import Alert from './Alert.svelte';

	let {
		severity = 'success',
		onclose,
		children
	}: {
		severity?: 'success' | 'info' | 'warn' | 'error' | 'fatal';
		onclose: () => void;
		children: Snippet;
	} = $props();
</script>

<div class="toast">
	<Alert {severity} {onclose}>{@render children()}</Alert>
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
