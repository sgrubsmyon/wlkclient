<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import Alert from '#lib/Alert.svelte';
	import type { PageProps, SubmitFunction } from './$types';

	let { data, form }: PageProps = $props();

	const error = $derived(form && 'error' in form ? form.error : null);
	const preflightResult = $derived(form && 'preflight' in form ? form.preflight : null);
	const commissionResult = $derived(form && 'result' in form ? form.result : null);
	const ok = $derived(form && 'ok' in form ? form.ok : null);

	// The API answers 200 with a "failed: ..." status for a rejected commissioning,
	// so the HTTP code alone does not tell success.
	function hasStatus(value: unknown): value is { status: string; can_commission?: unknown } {
		return typeof value === 'object' && value !== null && 'status' in value;
	}
	const commissionOk = $derived(
		hasStatus(commissionResult) && commissionResult.status === 'initialized'
	);
	// A 400 from the value preflight carries only `detail`; keep the last real state.
	const state = $derived(
		hasStatus(commissionResult)
			? { ...data.preflight, ...commissionResult }
			: hasStatus(preflightResult)
				? preflightResult
				: data.preflight
	);
	const canCommission = $derived(Boolean(state?.can_commission) && !commissionOk);
	const stateSeverity = $derived(
		!state
			? 'error'
			: state.can_commission || String(state.status).startsWith('already commissioned')
				? 'info'
				: 'warn'
	);

	// Unmasked on purpose: the four values are compared character by character
	// with the paper note, so masking would make the one-shot check harder.
	const FIELDS = [
		{ key: 'admin_pin', label: 'Admin-PIN', length: 8 },
		{ key: 'admin_puk', label: 'Admin-PUK', length: 10 },
		{ key: 'time_admin_pin', label: 'TimeAdmin-PIN', length: 8 },
		{ key: 'time_admin_puk', label: 'TimeAdmin-PUK', length: 10 }
	] as const;
	type Credential = (typeof FIELDS)[number]['key'];
	let values: Record<Credential, string> = $state({
		admin_pin: '',
		admin_puk: '',
		time_admin_pin: '',
		time_admin_puk: ''
	});
	let repeats: Record<Credential, string> = $state({
		admin_pin: '',
		admin_puk: '',
		time_admin_pin: '',
		time_admin_puk: ''
	});
	let writtenDown = $state(false);
	let storedPuks = $state(false);
	let preflightPassed = $state(false);
	let submitting = $state(false);
	let dialog: HTMLDialogElement | undefined = $state();

	function markEdited() {
		preflightPassed = false;
	}

	function openConfirm() {
		if (preflightPassed) dialog?.showModal();
	}

	function cancelConfirm(event: Event) {
		if (submitting) event.preventDefault();
	}

	const submit: SubmitFunction = ({ formData }) => {
		const submitted: Record<Credential, string> = {
			admin_pin: String(formData.get('admin_pin') ?? ''),
			admin_puk: String(formData.get('admin_puk') ?? ''),
			time_admin_pin: String(formData.get('time_admin_pin') ?? ''),
			time_admin_puk: String(formData.get('time_admin_puk') ?? '')
		};
		submitting = true;
		preflightPassed = false;
		return async ({ result, update }) => {
			try {
				await update({ reset: false });
				const preflight =
					result.type === 'success' && result.data && 'preflight' in result.data
						? result.data.preflight
						: undefined;
				// Only unlock init for exactly the values this preflight validated.
				if (
					hasStatus(preflight) &&
					preflight.can_commission === true &&
					FIELDS.every(({ key }) => submitted[key] === values[key])
				) {
					preflightPassed = true;
				}
			} finally {
				submitting = false;
				dialog?.close();
			}
		};
	};
</script>

<main>
	<h1>TSE initialisieren</h1>

	{#if data.forbidden}
		<Alert severity="info">
			Nur Administratoren können die TSE initialisieren. Bitte wenden Sie sich an eine
			Administratorin oder einen Administrator.
		</Alert>
	{:else}
		{#if state}
			<Alert severity={stateSeverity}>
				<strong>TSE-Status:</strong>
				{state.status}
				{#if state.life_cycle_state !== null && state.life_cycle_state !== undefined}
					(Life-Cycle-State {state.life_cycle_state}, PIN-State {state.pin_state})
				{/if}
			</Alert>
			{#if state.unique_id}
				<p>
					<strong>TSE Unique ID</strong>:
					<code>{state.unique_id}</code>
				</p>
			{/if}
			{#if state.client_id}
				<p>
					<strong>TSE-Client-ID</strong> (<code>DSFINVK_Z_KASSE_ID</code>):
					<code>{state.client_id}</code>
					{#if state.client_id_length !== null && state.client_id_length !== undefined}
						({state.client_id_length} Bytes)
					{/if}
				</p>
			{/if}
		{:else}
			<Alert severity="error">Der TSE-Status konnte nicht geladen werden.</Alert>
		{/if}

		<Alert severity="info">
			<strong>Vor der Initialisierung:</strong>
			Die PUKs sind dauerhaft und können später nicht mehr geändert werden. Notieren Sie alle vier Werte
			zuerst und prüfen Sie sie Zeichen für Zeichen. Die TimeAdmin-PIN muss mit
			<code>TSE_TIME_ADMIN_PIN</code> in der Server-Konfiguration übereinstimmen. Führen Sie die
			Initialisierung auf dem Server-Rechner oder über eine verschlüsselte Verbindung aus. Eine
			blockierte PIN lässt sich mit dem PUK unter
			<a href={resolve('/tse/unblock')}>PIN entsperren</a> reparieren.
		</Alert>

		{#if error}
			<Alert severity="error">{error}</Alert>
		{/if}

		{#if commissionResult}
			<Alert severity={commissionOk ? 'success' : 'error'}>
				<strong>{commissionOk ? 'Initialisierung ausgeführt.' : 'Initialisierung fehlgeschlagen.'}</strong>
				<pre>{JSON.stringify(commissionResult, null, 2)}</pre>
			</Alert>
		{:else if preflightResult}
			<Alert severity={ok ? 'success' : 'error'}>
				<strong>{ok ? 'Vorprüfung erfolgreich.' : 'Vorprüfung fehlgeschlagen.'}</strong>
				<pre>{JSON.stringify(preflightResult, null, 2)}</pre>
			</Alert>
		{/if}

		<form method="POST" use:enhance={submit}>
			<fieldset disabled={!canCommission || submitting}>
				<div class="grid">
					{#each FIELDS as { key, label, length } (key)}
						<label for={key}>{label} ({length} Zeichen)</label>
						<input
							id={key}
							name={key}
							type="text"
							class="credential"
							autocomplete="off"
							autocapitalize="off"
							spellcheck="false"
							bind:value={values[key]}
							oninput={markEdited}
						/>
						<label for={`${key}_confirm`}>{label} wiederholen</label>
						<input
							id={`${key}_confirm`}
							name={`${key}_confirm`}
							type="text"
							class="credential"
							autocomplete="off"
							autocapitalize="off"
							spellcheck="false"
							bind:value={repeats[key]}
							oninput={markEdited}
						/>
					{/each}
				</div>

				<label class="check">
					<input
						name="written_down"
						type="checkbox"
						bind:checked={writtenDown}
						onchange={markEdited}
					/>
					Ich habe alle vier Werte notiert und geprüft. Die PUKs sind dauerhaft.
				</label>
				<label class="check">
					<input
						name="confirm_stored_puks"
						type="checkbox"
						bind:checked={storedPuks}
						onchange={markEdited}
					/>
					Die eingegebenen PUKs sind bereits auf der TSE gespeichert (nur bei teilweise initialisierter
					TSE).
				</label>

				<div class="actions">
					<button type="submit" formaction="?/preflight" disabled={submitting}>Vorprüfung</button>
					<button
						type="button"
						class="primary"
						disabled={!preflightPassed || submitting}
						onclick={openConfirm}
					>
						Jetzt initialisieren
					</button>
				</div>
			</fieldset>

			{#if canCommission && !preflightPassed}
				<p class="hint">
					Bitte zuerst die Vorprüfung ausführen; erst danach wird die Initialisierung freigeschaltet.
				</p>
			{/if}

			<dialog bind:this={dialog} class="confirm" oncancel={cancelConfirm}>
				<h2>TSE endgültig initialisieren?</h2>
				<p>
					Die PUKs werden dauerhaft auf der TSE gespeichert und können nicht mehr geändert werden.
					Es gibt keinen Factory-Reset. Prüfen Sie die vier Werte jetzt Zeichen für Zeichen gegen
					Ihre Notiz.
				</p>
				<dl>
					<dt>TSE Unique ID</dt>
					<dd>{state?.unique_id ?? 'unbekannt'}</dd>
					<dt>TSE-Seriennummer</dt>
					<dd>{state?.serial_number ?? 'wird bei der Initialisierung vergeben'}</dd>
					<dt>TSE-Client-ID</dt>
					<dd>
						{state?.client_id ?? 'unbekannt'}
						{#if state?.client_id_length !== null && state?.client_id_length !== undefined}
							({state.client_id_length} Bytes)
						{/if}
					</dd>
					{#each FIELDS as { key, label } (key)}
						<dt>{label}</dt>
						<dd><code>{values[key]}</code></dd>
					{/each}
				</dl>
				{#if storedPuks}
					<Alert severity="warn">
						Die PUKs sind bereits auf der TSE gespeichert. Nur fortsetzen, wenn das sicher die
						gespeicherten Werte sind.
					</Alert>
				{/if}
				<div class="actions">
					<button type="button" onclick={() => dialog?.close()} disabled={submitting}>
						Abbrechen
					</button>
					<button type="submit" formaction="?/commission" class="primary" disabled={submitting}>
						{submitting ? 'Initialisiere…' : 'Endgültig initialisieren'}
					</button>
				</div>
			</dialog>
		</form>
	{/if}
</main>

<style>
	main {
		padding: 1rem;
		max-width: 50rem;
	}

	.grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem 1rem;
		align-items: center;
	}

	fieldset {
		border: none;
		padding: 0;
		margin: 0;
	}

	fieldset:disabled {
		opacity: 0.45;
	}

	.check {
		display: block;
		margin-top: 1rem;
	}

	.actions {
		display: flex;
		gap: 1rem;
		margin-top: 1rem;
	}

	button {
		padding: 0.5rem 1rem;
		border-radius: 0.5rem;
		border: 1px solid currentColor;
		background: transparent;
		color: inherit;
		cursor: pointer;
	}

	.primary {
		background-color: #b45309;
		border-color: #b45309;
		color: #fff;
	}

	.credential,
	dialog.confirm code {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		letter-spacing: 0.08em;
	}

	.hint {
		margin-top: 0.5rem;
		font-size: 0.85rem;
		opacity: 0.75;
	}

	dialog.confirm {
		max-width: 42rem;
		padding: 1.5rem;
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		background: var(--surface);
		color: var(--text);
	}

	dialog.confirm::backdrop {
		background: rgb(0 0 0 / 50%);
	}

	dialog.confirm dl {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.25rem 1rem;
	}

	dialog.confirm dt {
		font-weight: 600;
	}

	dialog.confirm dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	pre {
		overflow-x: auto;
		font-size: 0.85rem;
	}
</style>
