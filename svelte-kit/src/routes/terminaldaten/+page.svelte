<script lang="ts">
	import Alert from '#lib/Alert.svelte';
	import Toast from '#lib/Toast.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let meldungWeg = $state<unknown>(null);

	const message = $derived(form && 'message' in form && form.message ? form.message : null);
	const error = $derived(form && 'error' in form && form.error ? form.error : null);

	// Software brand/version are server-wide (DSFINVK_TERMINAL_SW_*), not per device.
	const software = $derived(data.terminal ?? data.terminals[0] ?? null);

	const felder = [
		['name', 'Bezeichnung', 'z.B. Kasse links'],
		['dsfinvk_terminal_id', 'TERMINAL_ID', 'ID des Terminals (DSFinV-K)'],
		['brand', 'TERMINAL_BRAND', 'Hersteller'],
		['modell', 'TERMINAL_MODELL', 'Modell'],
		['seriennr', 'TERMINAL_SERIENNR', 'Seriennummer']
	] as const;
</script>

<main>
	<header>
		<h1>Terminaldaten</h1>
		<p>
			Diese Werte gelten nur für dieses Gerät. Sie werden beim Anmelden über den Server geladen und
			in Verkäufen der Kasse zugeordnet.
		</p>
		<p class="hint">
			Ein Gerät ohne Terminaldaten wird mit <strong>eingeschränktem Zugriff</strong> freigegeben:
			Bestand, Bestellungen und Artikel funktionieren, Kassieren, Storno und Tagesabschluss nicht.
			Sobald eine <code>TERMINAL_ID</code> eingetragen ist, hat das Gerät Vollzugriff. Werden die Terminaldaten
			wieder entfernt, verliert es den Vollzugriff. Die Freischaltung durch einen Administrator bleibt
			in jedem Fall erforderlich.
		</p>
	</header>

	{#if error}
		<Alert severity="error">{error}</Alert>
	{/if}
	{#if message && form !== meldungWeg}
		<Toast onclose={() => (meldungWeg = form)}>{message}</Toast>
	{/if}

	<section>
		<h2>Dieses Gerät</h2>
		{#if data.terminal}
			<p class="hint">
				Freigeschaltet als <strong>{data.terminal.name}</strong>
				({data.terminal.restricted ? 'eingeschränkter Zugriff' : 'Vollzugriff'}).
			</p>
		{:else}
			<Alert severity="warn">
				Dieses Gerät ist noch nicht freigeschaltet. Erst nach dem Speichern können sich hier weitere
				Benutzer anmelden. Für die Freischaltung genügt die Bezeichnung; ohne Terminaldaten gilt der
				eingeschränkte Zugriff.
			</Alert>
		{/if}

		<form method="POST" action="?/save" class="daten">
			{#each felder as [name, label, placeholder] (name)}
				<label>
					<span>{label}</span>
					<input
						{name}
						value={data.terminal?.[name] ?? ''}
						{placeholder}
						maxlength="50"
						required={name === 'name'}
					/>
				</label>
			{/each}
			<button type="submit">{data.terminal ? 'Speichern' : 'Gerät freischalten'}</button>
		</form>

		{#if software}
			<dl class="software">
				<dt>TERMINAL_SW_BRAND</dt>
				<dd>{software.sw_brand || '–'}</dd>
				<dt>TERMINAL_SW_VERSION</dt>
				<dd>{software.sw_version || '–'}</dd>
			</dl>
			<p class="hint">
				Server-Vorgabe für alle Terminals (<code>DSFINVK_TERMINAL_SW_BRAND</code>,
				<code>DSFINVK_TERMINAL_SW_VERSION</code>), nicht pro Gerät änderbar.
			</p>
		{/if}
	</section>

	<section>
		<h2>Alle Terminals</h2>
		<p class="hint">
			Nach einem Browser-Reset oder bei einem Gerätetausch die Daten des alten Terminals
			„übernehmen“, statt ein neues Terminal anzulegen.
		</p>
		<table>
			<thead>
				<tr>
					<th>Bezeichnung</th>
					<th>TERMINAL_ID</th>
					<th>TERMINAL_BRAND</th>
					<th>TERMINAL_MODELL</th>
					<th>TERMINAL_SERIENNR</th>
					<th>Zugriff</th>
					<th>Dieses Gerät</th>
					<th></th>
				</tr>
			</thead>
			<tbody>
				{#each data.terminals as terminal (terminal.terminal_id)}
					<tr>
						<td>{terminal.name}</td>
						<td>{terminal.dsfinvk_terminal_id ?? '–'}</td>
						<td>{terminal.brand ?? '–'}</td>
						<td>{terminal.modell ?? '–'}</td>
						<td>{terminal.seriennr ?? '–'}</td>
						<td>{terminal.restricted ? 'eingeschränkt' : 'voll'}</td>
						<td>{terminal.terminal_id === data.terminal?.terminal_id ? 'ja' : '–'}</td>
						<td class="actions">
							{#if terminal.terminal_id !== data.terminal?.terminal_id}
								<form method="POST" action="?/bind">
									<input type="hidden" name="terminal_id" value={terminal.terminal_id} />
									<button type="submit">Übernehmen</button>
								</form>
							{/if}
							<form method="POST" action="?/reset">
								<input type="hidden" name="terminal_id" value={terminal.terminal_id} />
								<button type="submit">Zuordnung lösen</button>
							</form>
							<form
								method="POST"
								action="?/delete"
								onsubmit={(event) => {
									if (!confirm(`Terminal „${terminal.name}“ wirklich löschen?`)) {
										event.preventDefault();
									}
								}}
							>
								<input type="hidden" name="terminal_id" value={terminal.terminal_id} />
								<button type="submit" class="danger">Löschen</button>
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</section>
</main>

<style>
	main {
		padding: 1rem;
	}

	h1 {
		margin: 0;
	}

	header p {
		margin: 0.25rem 0 1rem;
	}

	h2 {
		margin-top: 2rem;
	}

	.hint {
		margin-top: 0;
	}

	.daten {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
		gap: 0.75rem 1rem;
		align-items: end;
		max-width: 60rem;
	}

	label {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	label span {
		font-size: 0.85rem;
	}

	input {
		padding: 0.4rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		font: inherit;
	}

	.software {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.25rem 1rem;
		margin-top: 1rem;
	}

	.software dt {
		font-size: 0.85rem;
	}

	.software dd {
		margin: 0;
	}

	button {
		padding: 0.45rem 0.9rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--surface);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	button:hover {
		background-color: var(--primary);
		color: #000;
	}

	button.danger {
		border: none;
		background-color: var(--alert-error);
		color: #fff;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		background-color: var(--surface);
	}

	th,
	td {
		padding: 0.5rem;
		border-bottom: 1px solid var(--border);
		text-align: left;
	}

	.actions {
		display: flex;
		gap: 0.4rem;
	}

	form {
		margin: 0;
	}
</style>
