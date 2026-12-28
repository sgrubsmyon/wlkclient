<script lang="ts">
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
	let sichtbar = $state(false);
</script>

<main>
	<form method="POST">
		<div class="grid">
			<label for="username">Benutzername:</label>
			<input id="username" name="username" type="text" value={form?.username ?? ''} required />
			<label for="password">Passwort:</label>
			<div class="passwort">
				<input
					id="password"
					name="password"
					type={sichtbar ? 'text' : 'password'}
					autocomplete="current-password"
					required
				/>
				<button
					type="button"
					class="anzeigen"
					title={sichtbar ? 'Passwort verbergen' : 'Passwort anzeigen'}
					onclick={() => (sichtbar = !sichtbar)}
				>
					{#if sichtbar}<EyeOff size={20} />{:else}<Eye size={20} />{/if}
				</button>
			</div>
		</div>
		{#if form?.error}
			<p class="error">{form.error}</p>
		{/if}
		<button type="submit">Login</button>
	</form>
</main>

<style>
	main {
		display: flex;
		justify-content: center;
		align-items: center;
		min-height: 100vh;
		font-size: 1.2rem;
	}

	form > div.grid {
		display: grid;
		grid-template-columns: 1fr 2fr;
		gap: 1rem;
	}

	input {
		padding: 0.35rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		font: inherit;
	}

	.passwort {
		display: flex;
		gap: 0.25rem;
	}

	.passwort input {
		flex: 1;
		min-width: 0;
	}

	.anzeigen {
		display: grid;
		flex-shrink: 0;
		place-items: center;
		width: auto;
		margin: 0;
		padding: 0 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: transparent;
		color: var(--text);
	}

	button {
		margin-top: 1rem;
		width: 100%;
		padding: 0.5rem;
		border-radius: 0.5rem;
		border: none;
		background-color: var(--primary);
		color: #000;
		cursor: pointer;
		font-size: 1.2rem;
		transition: filter 0.15s;
	}

	button:hover {
		filter: brightness(0.92);
	}

	.error {
		color: var(--alert-error);
	}
</style>
