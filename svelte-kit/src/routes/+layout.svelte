<script lang="ts">
	import Alert from '#lib/Alert.svelte';
	import Sidebar from '#lib/Sidebar.svelte';
	import Toast from '#lib/Toast.svelte';
	import { onDestroy } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { api } from '#lib/api.js';
	import { willkommen } from '#lib/display.js';
	import { printReceipt } from '#lib/print.js';
	import { FONTSCALE_MAX, FONTSCALE_MIN, fontScaleCss, themeCss } from '#lib/theme.js';
	import favicon from '#lib/assets/Weltladen-Bonn_Favicon-300x300.gif';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	// Accessibility settings of the logged-in user; a click overrides the stored
	// value until the server answers with the next load.
	let fontscaleOverride = $state<number | null>(null);
	let collapsedOverride = $state<boolean | null>(null);
	const fontscale = $derived(fontscaleOverride ?? data.user?.fontscale ?? 1);
	const collapsed = $derived(collapsedOverride ?? data.user?.sidebar_collapsed ?? false);

	/** Preferences live on the user row, so they survive a logout. */
	function savePrefs(patch: { fontscale?: number; sidebar_collapsed?: boolean }) {
		void api('auth/me', { method: 'PATCH', body: JSON.stringify(patch) }).catch(() => {});
	}

	let fontInfo = $state<string | null>(null);
	let fontInfoTimer: ReturnType<typeof setTimeout> | undefined;

	// A device without terminal data only gets a restricted-access reminder once.
	let restrictedInfo = $state(false);
	let restrictedTimer: ReturnType<typeof setTimeout> | undefined;
	let restrictedShown = false;
	$effect(() => {
		if (!data.user) {
			restrictedShown = false;
			restrictedInfo = false;
			return;
		}
		if (!restrictedShown && data.terminal?.restricted) {
			restrictedShown = true;
			restrictedInfo = true;
			restrictedTimer = setTimeout(() => (restrictedInfo = false), 10000);
		}
	});

	function setFontscale(value: number) {
		fontscaleOverride =
			Math.round(Math.min(FONTSCALE_MAX, Math.max(FONTSCALE_MIN, value)) * 10) / 10;
		savePrefs({ fontscale: fontscaleOverride });
		fontInfo = `Schriftgröße: ${Math.round(fontscaleOverride * 100)} %`;
		clearTimeout(fontInfoTimer);
		fontInfoTimer = setTimeout(() => (fontInfo = null), 10000);
	}

	onDestroy(() => {
		clearTimeout(fontInfoTimer);
		clearTimeout(restrictedTimer);
	});

	function setCollapsed(value: boolean) {
		collapsedOverride = value;
		savePrefs({ sidebar_collapsed: value });
	}

	const LCS_NAMES: Record<number, string> = {
		0: 'unbekannt',
		4: 'deaktiviert',
		5: 'gesperrt',
		6: 'Secure-Element-Fehler',
		7: 'Ruhezustand',
		8: 'geschlossen'
	};

	function lcsName(state: number | null) {
		return state === null ? 'unbekannt' : (LCS_NAMES[state] ?? `unbekannt (${state})`);
	}

	// The customer display greets after login and on every full page load.
	$effect(() => {
		if (data.user) void willkommen();
	});

	// The phone's "Stattdessen Beleg drucken" button queues a request; this POS
	// client claims it and prints through its local agent.
	$effect(() => {
		if (!data.user) return;
		let busy = false;
		async function poll() {
			if (busy) return;
			busy = true;
			try {
				const request = await api<{ beleg_nr: number } | null>('print-requests/next');
				if (request) {
					try {
						await printReceipt(request.beleg_nr);
						await api(`print-requests/${request.beleg_nr}/done`, { method: 'POST' });
					} catch {
						await api(`print-requests/${request.beleg_nr}/failed`, {
							method: 'POST'
						}).catch(() => {});
					}
				}
			} catch {
				// offline or session expired; the next poll retries
			} finally {
				busy = false;
			}
		}
		void poll();
		const timer = setInterval(poll, 5000);
		return () => clearInterval(timer);
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<svelte:element this={"style"}>{themeCss()}</svelte:element>
	<svelte:element this={"style"}>{fontScaleCss(fontscale)}</svelte:element>
</svelte:head>

{#if data.user && !data.terminal && data.user.role !== 'admin'}
	<!-- An unapproved device stays locked until an admin enters its terminal data. -->
	<div class="locked">
		<h1>Gerät nicht freigeschaltet</h1>
		<p>
			Dieses Gerät ist noch nicht für die Kasse eingerichtet. Bitte wenden Sie sich an eine
			Administratorin oder einen Administrator, der das Gerät einmalig freischaltet.
		</p>
		<form method="POST" action="/logout">
			<button type="submit">Abmelden</button>
		</form>
	</div>
{:else}
	<div class="shell">
		{#if data.user}
			<Sidebar
				user={data.user}
				{collapsed}
				{fontscale}
				restricted={data.terminal?.restricted ?? false}
				oncollapse={setCollapsed}
				onfontscale={setFontscale}
			/>
		{/if}

		<div
			class="content"
			class:with-sidebar={data.user}
			class:fit-height={page.url.pathname === '/kassieren' ||
				page.url.pathname === '/artikel' ||
				page.url.pathname.startsWith('/artikel/suche') ||
				page.url.pathname.startsWith('/artikel/produktgruppe') ||
				page.url.pathname.startsWith('/verkaeufe') ||
				page.url.pathname.startsWith('/bestellen') ||
				page.url.pathname.startsWith('/kassenstand')}
		>
			{#if data.user && data.tse}
				{#if !data.tse.accessible}
					<Alert severity="warn">
						<strong>Die TSE ist nicht erreichbar.</strong>
						{#if data.tse.deviceError}
							{data.tse.deviceError}.
						{:else}
							Bitte stellen Sie sicher, dass die TSE korrekt im Server eingesteckt ist.
						{/if}
						Verkäufe sind weiterhin möglich, aber es kann keine Signatur erzeugt werden; der Fehler wird
						in der TSE-Tabelle der Datenbank vermerkt.
					</Alert>
				{:else if data.tse.blockedPins.length}
					<Alert severity="warn">
						<strong>PIN gesperrt: {data.tse.blockedPins.join(', ')}.</strong>
						Die TSE kann sich mit dieser PIN nicht mehr anmelden. Verkäufe sind weiterhin möglich, aber
						es kann keine Signatur erzeugt werden; der Fehler wird in der TSE-Tabelle der Datenbank vermerkt.
						<a class="alert-action" href={resolve('/tse/unblock')}>PIN entsperren</a>
					</Alert>
				{:else if data.tse.lifeCycleState === 2}
					<Alert severity="warn">
						<strong>Die TSE ist initialisiert, aber ihre Uhrzeit ist nicht gesetzt.</strong>
						Meist stimmt die in der Server-Konfiguration gespeicherte TimeAdmin-PIN nicht mit der TSE
						überein. Verkäufe sind weiterhin möglich, aber es kann keine Signatur erzeugt werden; der
						Fehler wird in der TSE-Tabelle der Datenbank vermerkt.
						{#if data.user.role === 'admin'}
							<form class="inline" method="POST" action="/tse/time">
								<input
									type="hidden"
									name="redirectTo"
									value={page.url.pathname + page.url.search}
								/>
								<button class="alert-action" type="submit">Jetzt Zeit setzen</button>
							</form>
							<a class="alert-action" href={resolve('/tse/unblock')}>PIN entsperren</a>
						{:else}
							Bitte wenden Sie sich an eine Administratorin oder einen Administrator.
						{/if}
					</Alert>
				{:else if data.tse.lifeCycleState === 3}
					{#if data.tse.timeError}
						<Alert severity="warn">
							<strong>Die TSE-Zeit konnte nicht gesetzt werden.</strong>
							{data.tse.timeError}
							{#if data.user.role === 'admin'}
								<form class="inline" method="POST" action="/tse/time">
									<input
										type="hidden"
										name="redirectTo"
										value={page.url.pathname + page.url.search}
									/>
									<button class="alert-action" type="submit">Jetzt Zeit setzen</button>
								</form>
								<a class="alert-action" href={resolve('/tse/unblock')}>PIN entsperren</a>
							{/if}
						</Alert>
					{/if}
				{:else if data.tse.lifeCycleState === 7}
				<Alert severity="warn">
					<strong>Die TSE ist im Ruhezustand (Sleep).</strong>
					Nach einer Pause schläft die Karte ein; Verkäufe sind weiterhin möglich, aber es kann
					keine Signatur erzeugt werden.
					{#if data.user.role === 'admin'}
						<form class="inline" method="POST" action="/tse/time">
							<input type="hidden" name="redirectTo" value={page.url.pathname + page.url.search} />
							<button class="alert-action" type="submit">TSE neu verbinden</button>
						</form>
					{:else}
						Bitte wenden Sie sich an eine Administratorin oder einen Administrator.
					{/if}
				</Alert>
			{:else if data.tse.lifeCycleState === 1 || data.tse.lifeCycleState === null}
					<Alert severity="warn">
						<strong>Die TSE ist noch nicht initialisiert.</strong>
						Verkäufe sind weiterhin möglich, aber es kann keine Signatur erzeugt werden; der Fehler wird
						in der TSE-Tabelle der Datenbank vermerkt.
						<a class="alert-action" href={resolve('/tse/init')}>Jetzt initialisieren</a>
					</Alert>
				{:else}
					<Alert severity="error">
						<strong>Die TSE ist in einem Fehlerzustand.</strong>
						Sie meldet den Life-Cycle-State {data.tse.lifeCycleState} ({lcsName(
							data.tse.lifeCycleState
						)}). Dieser Zustand lässt sich nicht über die Kasse beheben; Verkäufe sind weiterhin
						möglich, aber es kann keine Signatur erzeugt werden. Der Fehler wird in der TSE-Tabelle
						der Datenbank vermerkt.
						<a class="alert-action" href={resolve('/tse/unblock')}>PIN entsperren</a>
					</Alert>
				{/if}
			{/if}

			{@render children()}
		</div>
		{#if restrictedInfo}
			<Toast severity="info" onclose={() => (restrictedInfo = false)}>
				Nur eingeschränkter Zugriff: Dieses Gerät hat keine Terminaldaten. Kassieren, Storno und
				Tagesabschluss sind nicht möglich; Bestand, Bestellungen und Artikel funktionieren.
			</Toast>
		{/if}
		{#if fontInfo}
			<Toast onclose={() => (fontInfo = null)}>{fontInfo}</Toast>
		{/if}
	</div>
{/if}

<style>
	.locked {
		max-width: 32rem;
		margin: 15vh auto;
		padding: 2rem;
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		background-color: var(--surface);
		text-align: center;
	}

	.locked button {
		padding: 0.5rem 1.5rem;
		border: 1px solid currentColor;
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	:global(body) {
		margin: 0;
		background-color: var(--bg);
		color: var(--text);
		font-family: system-ui, sans-serif;
	}

	:global(input),
	:global(select),
	:global(textarea) {
		background-color: var(--input-bg);
		color: var(--text);
	}

	/* Theme-aware link colour: the browser default is unreadable on the dark background. */
	:global(a),
	:global(a:visited) {
		color: var(--link);
	}

	.shell {
		display: flex;
		align-items: flex-start;
		min-height: 100vh;
	}

	.content {
		flex: 1;
		min-width: 0;
	}

	.with-sidebar {
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
		min-height: 100vh;
	}

	/* Small screens: scroll inside the content, so the fixed bottom bar cannot drift. */
	@media (max-width: 800px) {
		.shell {
			display: block;
		}
		:global(html),
		:global(body) {
			height: 100%;
			overflow: hidden;
		}

		.with-sidebar {
			height: 100dvh;
			min-height: 0;
			overflow-y: auto;
			overscroll-behavior-y: contain;
			padding-bottom: 70px;
			padding-left: 0;
		}

		/* Let pages flow at their natural height instead of shrinking into the
		   viewport, so the bottom padding stays below the content. */
		.with-sidebar > :global(*) {
			flex: none;
		}
	}

	/* Pages with an internal scroll area must not grow beyond the viewport. */
	@media (min-width: 801px) {
		.with-sidebar.fit-height {
			height: 100vh;
			min-height: 0;
			overflow: hidden;
		}
	}

	.inline {
		display: inline;
	}

	.alert-action {
		display: inline-block;
		margin-left: 0.75rem;
		padding: 0.25rem 0.75rem;
		border: 1px solid currentColor;
		border-radius: 0.375rem;
		background: transparent;
		color: inherit;
		font: inherit;
		font-weight: 600;
		text-decoration: none;
		cursor: pointer;
	}

	/* Wide, light scrollbars everywhere (Firefox uses auto + colours, WebKit the pseudo elements). */
	:global(*) {
		scrollbar-width: auto;
		scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track);
	}

	:global(::-webkit-scrollbar) {
		width: 14px;
		height: 14px;
	}

	:global(::-webkit-scrollbar-track) {
		background-color: var(--scrollbar-track);
	}

	:global(::-webkit-scrollbar-thumb) {
		border-radius: 7px;
		background-color: var(--scrollbar-thumb);
	}
</style>
