<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Barcode from '@lucide/svelte/icons/barcode';
	import Hash from '@lucide/svelte/icons/hash';
	import Package from '@lucide/svelte/icons/package';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Save from '@lucide/svelte/icons/save';
	import Type from '@lucide/svelte/icons/type';
	import Alert from '#lib/Alert.svelte';
	import BarcodeScanner from '#lib/BarcodeScanner.svelte';
	import BestellArtikel from '#lib/BestellArtikel.svelte';
	import BestellTabelle from '#lib/BestellTabelle.svelte';
	import Modal from '#lib/Modal.svelte';
	import PillGroup from '#lib/PillGroup.svelte';
	import Suchfeld from '#lib/Suchfeld.svelte';
	import Thumbnail from '#lib/Thumbnail.svelte';
	import Toast from '#lib/Toast.svelte';
	import {
		BESTELL_TYPEN,
		BestellungStore,
		backupFuer,
		beliebtheitInfo,
		typName,
		type BestellTyp
	} from '#lib/bestellung.svelte.js';
	import { api } from '#lib/api.js';
	import { matchesShortcut } from '#lib/shortcut.js';
	import { euro } from '#lib/format.js';
	import { thumbnailSize } from '#lib/theme.js';
	import config from '#lib/config.json';
	import type { Artikel } from '#lib/types.js';

	const store = new BestellungStore();
	let restored = $state(false);
	const ansichten = [
		{ value: 'liste', label: 'Liste' },
		{ value: 'tabelle', label: 'Tabelle' }
	];
	let ansicht = $state('liste');

	onMount(() => {
		store.restore();
		restored = true;
	});

	// Same backup behaviour as the Java POS: every change is written locally.
	$effect(() => {
		if (restored) store.persist();
	});

	let error = $state<string | null>(null);
	let info = $state<string | null>(null);
	let infoTimer: ReturnType<typeof setTimeout> | undefined;
	let barcodeFeld: Suchfeld | undefined = $state();
	let nummerFeld: Suchfeld | undefined = $state();
	let nameFeld: Suchfeld | undefined = $state();
	let positionenEl = $state<HTMLDivElement>();
	let infoArtikel = $state<Artikel | null>(null);
	let selectedRef = $state<string | null>(null);
	let hoverRef = $state<string | null>(null);
	let selektierterInfo = $state<Artikel | null>(null);
	let typModal = $state(false);
	let neuerTyp = $state<BestellTyp>('LM');

	onDestroy(() => clearTimeout(infoTimer));

	function zeigeInfo(text: string) {
		info = text;
		clearTimeout(infoTimer);
		infoTimer = setTimeout(() => (info = null), config.hinweisDauerMs);
	}

	const beliebt = $derived(infoArtikel ? beliebtheitInfo(infoArtikel.beliebtheit) : null);
	const zielBackup = $derived(typModal && neuerTyp !== store.typ ? backupFuer(neuerTyp) : null);

	async function run(action: () => Promise<void>) {
		error = null;
		try {
			await action();
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		}
	}

	async function searchBarcode(term: string) {
		return api<Artikel[]>(`artikel/?search_string=${encodeURIComponent(term)}&limit=20`);
	}

	/** Camera scan: add the matching article as one VPE, keep scanning on success. */
	async function scanBarcode(barcode: string) {
		const [artikel] = await api<Artikel[]>(`artikel/?barcode=${encodeURIComponent(barcode)}`);
		if (!artikel) return false;
		addArtikel(artikel);
		return true;
	}

	async function searchNummer(term: string) {
		return api<Artikel[]>(`artikel/?artikel_nr=${encodeURIComponent(term)}&limit=20`);
	}

	async function searchName(term: string) {
		return api<Artikel[]>(`artikel/?artikel_name=${encodeURIComponent(term)}&limit=20`);
	}

	function addArtikel(artikel: Artikel) {
		store.add(artikel);
		// Scanner use has no mouse: the new row stays selected so its info is visible.
		selectedRef = store.positionen.at(-1)?.ref ?? null;
		hoverRef = null;
		selektierterInfo = artikel;
		infoArtikel = artikel;
		barcodeFeld?.focus();
	}

	/** Dropdown preview wins while hovering; closing it returns to the selected row. */
	function setDropdownInfo(artikel: Artikel | null) {
		infoArtikel = artikel ?? selektierterInfo;
	}

	/** Article of a row for the info box; `null` shows nothing. */
	async function zeigeZeile(ref: string | null) {
		if (ref == null) {
			infoArtikel = null;
			return;
		}
		if (ref === selectedRef && selektierterInfo) {
			infoArtikel = selektierterInfo;
			return;
		}
		const row = store.positionen.find((position) => position.ref === ref);
		if (!row) return;
		try {
			const artikel = await api<Artikel>(`artikel/${row.artikel_id}`);
			if (ref !== (hoverRef ?? selectedRef)) return;
			infoArtikel = artikel;
		} catch {
			if (ref !== (hoverRef ?? selectedRef)) return;
			infoArtikel = null;
		}
	}

	/** Hovering previews a row; the clicked row stays when the mouse leaves. */
	function hoverZeile(ref: string | null) {
		hoverRef = ref;
		void zeigeZeile(ref ?? selectedRef);
	}

	async function waehleZeile(ref: string) {
		if (selectedRef === ref) {
			selectedRef = null;
			selektierterInfo = null;
			infoArtikel = null;
			void zeigeZeile(hoverRef);
			return;
		}
		selectedRef = ref;
		const row = store.positionen.find((position) => position.ref === ref);
		if (!row) return;
		try {
			const artikel = await api<Artikel>(`artikel/${row.artikel_id}`);
			if (selectedRef !== ref) return;
			selektierterInfo = artikel;
			infoArtikel = artikel;
		} catch {
			if (selectedRef !== ref) return;
			selektierterInfo = null;
			infoArtikel = null;
		}
	}

	function bearbeiten(artikelId: number, fokus?: string) {
		const ziel = resolve('/artikel/bearbeiten/[...ids]', { ids: String(artikelId) });
		const zurueck = encodeURIComponent(resolve('/bestellen/neu'));
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(`${ziel}?zurueck=${zurueck}${fokus ? `&fokus=${fokus}` : ''}`);
	}

	function entfernen(ref: string) {
		if (hoverRef === ref) {
			hoverRef = null;
			infoArtikel = selektierterInfo;
		}
		if (selectedRef === ref) {
			selectedRef = null;
			selektierterInfo = null;
			infoArtikel = null;
		}
		store.remove(ref);
	}

	function typWechseln(typ: string) {
		store.wechselTyp(typ as BestellTyp);
		hoverRef = null;
		selectedRef = null;
		selektierterInfo = null;
		infoArtikel = null;
	}

	function openTypModal() {
		neuerTyp = store.typ;
		typModal = true;
	}

	function typAendern() {
		store.typAendern(neuerTyp);
		typModal = false;
		zeigeInfo(`Bestellung wird jetzt als Typ ${neuerTyp} geführt.`);
	}

	function onShortcut(event: KeyboardEvent) {
		if (typModal) return;
		if (!config.shortcuts.barcode.some((kuerzel) => matchesShortcut(event, kuerzel))) return;
		event.preventDefault();
		barcodeFeld?.focus();
	}

	async function speichern() {
		error = null;
		if (!store.positionen.length) {
			error = 'Die Bestellung ist leer.';
			return;
		}
		await run(async () => {
			const nr = await store.speichern();
			zeigeInfo(`Bestellung Nr. ${nr} gespeichert.`);
		});
	}

	// New lines appear at the bottom, so keep the newest one in view.
	let letzteAnzahl = 0;
	$effect(() => {
		const anzahl = store.positionen.length;
		if (anzahl > letzteAnzahl && positionenEl) positionenEl.scrollTop = positionenEl.scrollHeight;
		letzteAnzahl = anzahl;
	});
</script>

<svelte:window onkeydown={onShortcut} />

<main>
	{#if error}
		<Alert severity="error">{error}</Alert>
	{/if}
	{#if info}
		<Toast onclose={() => (info = null)}>{info}</Toast>
	{/if}

	<div class="layout">
		<div class="links">
			<section class="auswahl">
				<h3>Artikel hinzufügen</h3>

				<div class="feld">
					<Barcode size={20} />
					<span class="label">Barcode</span>
					<Suchfeld
						bind:this={barcodeFeld}
						placeholder="Barcode scannen und Enter"
						trigger="enter"
						dropdown="right"
						search={searchBarcode}
						onselect={addArtikel}
						onactivate={setDropdownInfo}
					>
						{#snippet children(artikel)}
							<Thumbnail artikelId={artikel.artikel_id} size={thumbnailSize} vorschau />
							<span>{artikel.barcode ?? artikel.artikel_nr}</span>
						{/snippet}
					</Suchfeld>
					<BarcodeScanner onbarcode={scanBarcode} />
				</div>

				<div class="feld">
					<Hash size={20} />
					<span class="label">Art.-Nr.</span>
					<Suchfeld
						bind:this={nummerFeld}
						placeholder="Artikelnummer"
						trigger="input"
						minChars={3}
						dropdown="right"
						search={searchNummer}
						onselect={addArtikel}
						onactivate={setDropdownInfo}
					>
						{#snippet children(artikel)}
							<Thumbnail artikelId={artikel.artikel_id} size={thumbnailSize} vorschau />
							<em>{artikel.lieferant_kurzname ?? artikel.lieferant_name}</em>
							<span>{artikel.artikel_nr}</span>
						{/snippet}
					</Suchfeld>
				</div>

				<div class="feld">
					<Type size={20} />
					<span class="label">Art.-Name</span>
					<Suchfeld
						bind:this={nameFeld}
						placeholder="Artikelname"
						trigger="input"
						minChars={3}
						dropdown="right"
						search={searchName}
						onselect={addArtikel}
						onactivate={setDropdownInfo}
					>
						{#snippet children(artikel)}
							<span class="treffer-inhalt" class:ausverkauft={!artikel.sortiment}>
								<Thumbnail artikelId={artikel.artikel_id} size={thumbnailSize} vorschau />
								<span class="artikel-name">{artikel.artikel_name}</span>
								<em class="kurzname">{artikel.lieferant_kurzname ?? artikel.lieferant_name}</em>
								<strong class="preis">{euro(artikel.vk_preis)}</strong>
							</span>
						{/snippet}
					</Suchfeld>
				</div>
			</section>

			<section class="info">
				{#if infoArtikel && beliebt}
					{@const gezeigt = infoArtikel}
					<div class="beliebt" title={beliebt.text}>
						<span class="kuller" style:background-color={beliebt.color}></span>
						<span>{beliebt.name}</span>
					</div>
					<div class="kommentar-kopf">
						<label class="info-label" for="artikel-kommentare">Kommentare</label>
						<button
							type="button"
							class="edit"
							title="Artikel bearbeiten"
							onclick={() => bearbeiten(gezeigt.artikel_id, 'kommentare')}
						>
							<Pencil size={16} />
						</button>
					</div>
					<textarea
						id="artikel-kommentare"
						class="kommentare"
						readonly
						value={infoArtikel.kommentare ?? ''}
						placeholder="Keine Kommentare"></textarea>
				{:else}
					<p class="hint">
						Artikel überfahren oder anklicken, um Beliebtheit und Kommentare zu sehen.
					</p>
				{/if}
			</section>
		</div>

		<section class="liste">
			<div class="kopf">
				<span class="titel"><Package size={20} /> Bestellung</span>
				<PillGroup options={ansichten} bind:value={ansicht} />
				<div class="typ">
					{#if store.bestellNr != null}
						<span class="bearbeiten">Nr. {store.bestellNr} bearbeiten</span>
					{/if}
					<label for="bestell-typ">Typ</label>
					<select
						id="bestell-typ"
						value={store.typ}
						onchange={(event) => typWechseln(event.currentTarget.value)}
					>
						{#each BESTELL_TYPEN as typ (typ)}
							<option value={typ}>{typName(typ)}</option>
						{/each}
					</select>
					<button type="button" onclick={openTypModal}>Typ ändern</button>
					<label for="bestell-jahr">Jahr</label>
					<input
						id="bestell-jahr"
						type="number"
						min="2000"
						max="2100"
						step="1"
						bind:value={store.jahr}
						onchange={() =>
							(store.jahr = Math.min(
								2100,
								Math.max(2000, Math.round(store.jahr) || new Date().getFullYear())
							))}
					/>
					<label for="bestell-kw">KW</label>
					<input
						id="bestell-kw"
						type="number"
						min="1"
						max="53"
						step="1"
						bind:value={store.kw}
						onchange={() => (store.kw = Math.min(53, Math.max(1, Math.round(store.kw) || 1)))}
					/>
				</div>
				<button
					type="button"
					class="speichern"
					disabled={!store.positionen.length || store.busy}
					onclick={speichern}
				>
					<Save size={18} /> Speichern
				</button>
			</div>

			{#if ansicht === 'tabelle'}
				<div class="tabelle">
					<BestellTabelle
						positionen={store.positionen}
						onstueckzahl={(ref, stueckzahl) => store.changeStueckzahl(ref, stueckzahl)}
						onvpe={(ref, anzahl) => store.changeVpe(ref, anzahl)}
						onremove={entfernen}
					/>
				</div>
			{:else}
				<div class="positionen" bind:this={positionenEl}>
					{#if !store.positionen.length}
						<p class="leer">Die Bestellung ist leer.</p>
					{/if}
					{#each store.positionen as position, index (position.ref)}
						<BestellArtikel
							{position}
							nummer={index + 1}
							selected={selectedRef === position.ref}
							onselect={() => waehleZeile(position.ref)}
							onhover={hoverZeile}
							onstueckzahl={(ref, stueckzahl) => store.changeStueckzahl(ref, stueckzahl)}
							onvpe={(ref, anzahl) => store.changeVpe(ref, anzahl)}
							onedit={bearbeiten}
							onremove={entfernen}
						/>
					{/each}
				</div>
			{/if}

			<div class="status">
				<strong>Summe: {euro(store.summe)}</strong>
				<span>Anzahl Positionen: {store.anzahlPositionen}</span>
				<span>Anzahl Einzelartikel: {store.anzahlEinzelartikel}</span>
			</div>
		</section>
	</div>
</main>

<Modal open={typModal} title="Typ ändern" onclose={() => (typModal = false)}>
	<div class="typ-form">
		<label for="neuer-typ">Neuer Typ:</label>
		<select id="neuer-typ" bind:value={neuerTyp}>
			{#each BESTELL_TYPEN as typ (typ)}
				<option value={typ}>{typName(typ)}</option>
			{/each}
		</select>
	</div>
	{#if zielBackup && zielBackup.positionen.length}
		<p class="warnung">
			Für den Typ {typName(neuerTyp)} gibt es bereits eine begonnene Bestellung mit
			{zielBackup.positionen.length} Positionen. Sie wird überschrieben.
		</p>
	{/if}
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={() => (typModal = false)}>Abbrechen</button>
		<button type="button" class="primary" disabled={neuerTyp === store.typ} onclick={typAendern}>
			Übernehmen
		</button>
	</div>
</Modal>

<style>
	main {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 1rem;
		box-sizing: border-box;
		min-height: 0;
		padding: 1rem;
		overflow: hidden;
	}

	h1 {
		margin: 0;
		font-size: 1.5rem;
	}

	h3 {
		margin: 0;
		font-size: 1.05rem;
	}

	.layout {
		display: flex;
		flex: 1;
		gap: 1rem;
		min-height: 0;
	}

	.links {
		display: flex;
		flex: 1 1 33%;
		flex-direction: column;
		gap: 1rem;
		min-width: 22rem;
		min-height: 0;
	}

	section {
		box-sizing: border-box;
		padding: 0.75rem;
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		background-color: var(--surface);
	}

	.auswahl {
		display: flex;
		flex: 0 0 auto;
		flex-direction: column;
		gap: 0.6rem;
		min-width: 0;
	}

	.feld {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.label {
		width: 5.5rem;
		font-size: 0.9rem;
		white-space: nowrap;
	}

	.info {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		gap: 0.4rem;
		min-width: 0;
		min-height: 0;
	}

	.beliebt {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-weight: 700;
	}

	.kuller {
		flex-shrink: 0;
		width: 1rem;
		height: 1rem;
		border-radius: 50%;
	}

	.info-label {
		font-size: 0.9rem;
	}

	.kommentar-kopf {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.edit {
		display: grid;
		place-items: center;
		width: 1.75rem;
		height: 1.75rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background-color: var(--surface);
		color: var(--text);
		cursor: pointer;
	}

	.edit:hover {
		background-color: var(--primary);
		color: #000;
	}

	.kommentare {
		box-sizing: border-box;
		flex: 1;
		width: 100%;
		min-height: 5rem;
		padding: 0.4rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
		resize: none;
	}

	.hint {
		margin: 0;
		font-size: 0.85rem;
		opacity: 0.8;
	}

	.liste {
		display: flex;
		flex: 1 1 66%;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		padding: 0;
		overflow: hidden;
	}

	.kopf {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		padding: 0.6rem 0.75rem;
		border-bottom: 1px solid var(--border);
	}

	.titel {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-weight: 700;
	}

	.typ {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	.typ select,
	.typ input,
	.typ button,
	.typ-form select {
		padding: 0.3rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	.typ button {
		background-color: var(--surface);
		cursor: pointer;
	}

	.typ button:hover {
		background-color: var(--primary);
		color: #000;
	}

	.bearbeiten {
		font-size: 0.85rem;
		font-style: italic;
	}

	.speichern {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.4rem 0.9rem;
		border: none;
		border-radius: 0.375rem;
		background-color: var(--green);
		color: #000;
		font: inherit;
		font-weight: 700;
		cursor: pointer;
	}

	.speichern:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.positionen {
		flex: 1;
		min-height: 0;
		overflow-y: scroll;
		padding-right: 0.5rem;
	}

	.tabelle {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		padding-right: 0.5rem;
	}

	.leer {
		padding: 1rem;
		opacity: 0.7;
	}

	.status {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.6rem 0.75rem;
		border-top: 1px solid var(--border);
	}

	.treffer-inhalt {
		display: contents;
	}

	.ausverkauft {
		color: #8a8a8a;
	}

	:global(button.active) .ausverkauft {
		color: #fff;
	}

	.artikel-name {
		display: -webkit-box;
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		overflow-wrap: anywhere;
		line-height: 1.2;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.kurzname,
	.preis {
		flex-shrink: 0;
		white-space: nowrap;
	}

	.preis {
		font-weight: 700;
	}

	.typ-form {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}

	.warnung {
		margin: 0.75rem 0 0;
		color: var(--alert-error);
		font-size: 0.9rem;
	}

	.modal-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-top: 1rem;
	}

	.modal-actions button {
		padding: 0.4rem 1rem;
		border: none;
		border-radius: 0.375rem;
		font: inherit;
		cursor: pointer;
	}

	.modal-actions .primary {
		background-color: var(--green);
		color: #000;
	}

	.modal-actions .primary:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.modal-actions .secondary {
		background-color: var(--border);
		color: var(--text);
	}

	/* Small screens: the page scrolls as a whole, nothing gets an inner scrollbar. */
	@media (max-width: 1100px) {
		main {
			flex: none;
			overflow: visible;
		}

		.layout {
			flex-direction: column;
		}

		.links {
			min-width: 0;
		}

		.info {
			flex: none;
			min-height: 6rem;
		}

		.liste,
		.positionen,
		.tabelle {
			flex: none;
			overflow: visible;
		}

		.kommentare {
			min-height: 4rem;
		}
	}
</style>
