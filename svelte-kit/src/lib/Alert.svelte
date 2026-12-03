<script lang="ts">
	import type { Snippet } from 'svelte';
	import X from '@lucide/svelte/icons/x';

	type Severity = 'success' | 'info' | 'warn' | 'error' | 'fatal';

	let {
		severity,
		onclose,
		children
	}: { severity: Severity; onclose?: () => void; children: Snippet } = $props();
</script>

<div class="alert {severity}" role="alert">
	<div>{@render children()}</div>
	{#if onclose}
		<button type="button" class="schliessen" aria-label="Schließen" onclick={onclose}>
			<X size={16} />
		</button>
	{/if}
</div>

<style>
	.alert {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
		margin: 1rem;
		padding: 0.75rem 1rem;
		border: 1px solid currentColor;
		border-radius: 0.5rem;
	}

	.schliessen {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		cursor: pointer;
	}

	.success {
		background-color: color-mix(in srgb, var(--alert-success) 14%, var(--surface));
		color: var(--alert-success);
	}

	.info {
		background-color: color-mix(in srgb, var(--alert-info) 14%, var(--surface));
		color: var(--alert-info);
	}

	.warn {
		background-color: color-mix(in srgb, var(--alert-warn) 14%, var(--surface));
		color: var(--alert-warn);
	}

	.error {
		background-color: color-mix(in srgb, var(--alert-error) 14%, var(--surface));
		color: var(--alert-error);
	}

	.fatal {
		background-color: color-mix(in srgb, var(--alert-fatal) 14%, var(--surface));
		color: var(--alert-fatal);
	}

	:global(body[data-theme='dark']) .success {
		color: color-mix(in srgb, var(--alert-success) 40%, white);
	}

	:global(body[data-theme='dark']) .info {
		color: color-mix(in srgb, var(--alert-info) 40%, white);
	}

	:global(body[data-theme='dark']) .warn {
		color: color-mix(in srgb, var(--alert-warn) 40%, white);
	}

	:global(body[data-theme='dark']) .error {
		color: color-mix(in srgb, var(--alert-error) 40%, white);
	}

	:global(body[data-theme='dark']) .fatal {
		color: color-mix(in srgb, var(--alert-fatal) 40%, white);
	}
</style>
