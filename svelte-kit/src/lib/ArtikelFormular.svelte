<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import Camera from '@lucide/svelte/icons/camera';
	import Globe from '@lucide/svelte/icons/globe';
	import ImageUp from '@lucide/svelte/icons/image-up';
	import Trash from '@lucide/svelte/icons/trash';
	import Alert from '#lib/Alert.svelte';
	import Auswahl from '#lib/Auswahl.svelte';
	import Modal from '#lib/Modal.svelte';
	import Thumbnail from '#lib/Thumbnail.svelte';
	import Toast from '#lib/Toast.svelte';
	import { ApiError, api, apiBlob } from '#lib/api.js';
	import { BELIEBTHEIT, artikelErsetzen } from '#lib/bestellung.svelte.js';
	import type { ArtikelDetail, Produktgruppe } from '#lib/types.js';

	/** Ids of the articles to edit; empty creates a new one. */
	let { ids = [] }: { ids?: number[] } = $props();
	const neu = $derived(ids.length === 0);

	type Werte = Record<string, string | boolean | null>;

	type Feld = {
		key: string;
		label: string;
		art: 'text' | 'zahl' | 'ganzzahl' | 'bool' | 'jaNein';
		/** Renders a dropdown with these values instead of a text input. */
		optionen?: string[];
		/** Maximum number of characters, matching the DB column. */
		maxzeichen?: number;
		/** Hint rendered right of the box. */
		suffix?: string;
	};

	/** One array per row of the form. */
	const basisZeile: Feld[] = [
		{ key: 'artikel_nr', label: 'Artikel-Nr.', art: 'text', maxzeichen: 30 },
		{ key: 'artikel_name', label: 'Artikelname', art: 'text', maxzeichen: 180 },
		{ key: 'kurzname', label: 'Kurzname', art: 'text', maxzeichen: 50 },
		{ key: 'barcode', label: 'Barcode', art: 'text', maxzeichen: 30 }
	];

	const herkunft: Feld = { key: 'herkunft', label: 'Herkunft', art: 'text', maxzeichen: 100 };

	const kontrollZeile: Feld[] = [
		{ key: 'variabler_preis', label: 'Variabler Preis', art: 'bool' },
		{ key: 'sortiment', label: 'Sortiment', art: 'bool' },
		{ key: 'lieferbar', label: 'Sofort lieferbar', art: 'bool' }
	];

	const masseZeile: Feld[] = [
		{ key: 'vpe', label: 'VPE (Verpackungseinheit)', art: 'ganzzahl', suffix: 'Sets pro Packung' },
		{ key: 'setgroesse', label: 'Setgröße', art: 'ganzzahl', suffix: 'Artikel pro Set' },
		{ key: 'menge', label: 'Menge (pro Artikel)', art: 'zahl', suffix: 'St./g/ml' },
		{ key: 'einheit', label: 'Einheit (St./g/ml)', art: 'text', optionen: ['St.', 'g', 'ml'] },
		{ key: 'bio', label: 'Bio', art: 'jaNein' },
		{ key: 'vegan', label: 'Vegan', art: 'jaNein' },
		{ key: 'bestand', label: 'Bestand', art: 'ganzzahl' }
	];

	const preisZeile: Feld[] = [
		{ key: 'vk_preis', label: 'VK-Preis (für Artikel)', art: 'zahl', suffix: '€' },
		{ key: 'empf_vk_preis', label: 'Empf. VK-Preis (für Set)', art: 'zahl', suffix: '€' },
		{ key: 'ek_preis', label: 'EK-Preis (für Set)', art: 'zahl', suffix: '€' },
		{ key: 'ek_rabatt', label: 'EK-Rabatt (0–1)', art: 'zahl' }
	];

	const felder: Feld[] = [...basisZeile, ...kontrollZeile, herkunft, ...masseZeile, ...preisZeile];

	let artikel = $state<ArtikelDetail[]>([]);
	let gruppen = $state<Produktgruppe[]>([]);
	let lieferanten = $state<{ lieferant_id: number; lieferant_name: string }[]>([]);
	let form = $state<Werte>({});
	let initial = $state<Werte>({});
	let produktgruppenId = $state<number | null>(null);
	let lieferantId = $state<number | null>(null);
	let beliebtheit = $state<number | null>(null);
	let initialGruppe = $state<number | null>(null);
	let initialLieferant = $state<number | null>(null);
	let initialBeliebtheit = $state<number | null>(null);

	const beliebtheitOptionen = Object.entries(BELIEBTHEIT).map(([wert, info]) => ({
		id: Number(wert),
		label: info.text,
		color: info.color
	}));
	let loading = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let meldung = $state<string | null>(null);
	let bildVersion = $state(Date.now());
	let bildGeloescht = $state(false);
	let bildBusy = $state(false);
	let verwerfenFrage = $state(false);
	let bildFehler = $state<string | null>(null);
	/** Picture of a new article: kept in memory until the article id is known. */
	let neuesBild = $state<Blob | null>(null);
	let bildVorschau = $state<string | null>(null);
	/** Id of the newly created article, so a failed picture upload can be retried. */
	let erstellt = $state<number | null>(null);
	let uploadInput: HTMLInputElement | undefined = $state();
	let kameraInput: HTMLInputElement | undefined = $state();
	let kommentarFeld = $state<HTMLTextAreaElement>();

	const zurueck = $derived(page.url.searchParams.get('zurueck'));
	/** Articles whose values prefill the new-article form ("ähnlichen Artikel"). */
	const vorlage = $derived(
		(page.url.searchParams.get('vorlage') ?? '')
			.split(',')
			.map(Number)
			.filter((id) => Number.isInteger(id) && id > 0)
	);
	const aenderungen = $derived(
		neu
			? produktgruppenId !== initialGruppe ||
					lieferantId !== initialLieferant ||
					beliebtheit !== initialBeliebtheit ||
					Object.keys(form).some((key) => form[key] !== initial[key]) ||
					neuesBild != null
			: Object.keys(geaenderteWerte()).length > 0
	);
	const vollstaendig = $derived(
		!neu ||
			(produktgruppenId != null &&
				lieferantId != null &&
				String(form.artikel_nr ?? '').trim() !== '' &&
				String(form.artikel_name ?? '').trim() !== '')
	);

	/** Back to the table page and pagination the edit was started from. */
	function zurueckGehen() {
		if (aenderungen) {
			verwerfenFrage = true;
			return;
		}
		verlassen();
	}

	function verlassen() {
		if (!zurueck) {
			goto(resolve('/artikel'));
			return;
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(zurueck);
	}

	/** Steps the number field the clicked arrow belongs to. */
	function schritt(event: MouseEvent, feld: Feld, richtung: number) {
		const ziel = event.currentTarget as HTMLElement;
		const input = ziel.closest('.zahlfeld')?.querySelector('input');
		if (!input) return;
		if (richtung > 0) input.stepUp();
		else input.stepDown();
		// stepUp/stepDown fire no input event, so sync the form value here.
		form[feld.key] = input.value;
	}

	function textOderNull(wert: string) {
		const text = wert.trim();
		return text === '' ? null : text;
	}

	/** Value common to all selected articles, or a neutral default. */
	function gemeinsam<T>(werte: T[], leer: T): T {
		return werte.every((wert) => wert === werte[0]) ? werte[0] : leer;
	}

	function startWerte(auswahl: ArtikelDetail[]): Werte {
		const werte: Werte = {
			kommentare: gemeinsam(
				auswahl.map((a) => a.kommentare ?? ''),
				''
			)
		};
		for (const feld of felder) {
			if (feld.art === 'bool') {
				werte[feld.key] = gemeinsam(
					auswahl.map((a) => Boolean(a[feld.key as keyof ArtikelDetail])),
					false
				);
			} else {
				werte[feld.key] = gemeinsam(
					auswahl.map((a) =>
						a[feld.key as keyof ArtikelDetail] == null
							? ''
							: String(a[feld.key as keyof ArtikelDetail])
					),
					''
				);
			}
		}
		return werte;
	}

	function geaenderteWerte(): Record<string, unknown> {
		const patch: Record<string, unknown> = {};
		if (produktgruppenId !== initialGruppe && produktgruppenId != null) {
			patch.produktgruppen_id = produktgruppenId;
		}
		if (lieferantId !== initialLieferant && lieferantId != null) {
			patch.lieferant_id = lieferantId;
		}
		if (beliebtheit !== initialBeliebtheit && beliebtheit != null) {
			patch.beliebtheit = beliebtheit;
		}
		if (form.kommentare !== initial.kommentare) {
			patch.kommentare = textOderNull(String(form.kommentare ?? ''));
		}
		for (const feld of felder) {
			if (form[feld.key] === initial[feld.key]) continue;
			if (feld.art === 'bool') {
				patch[feld.key] = Boolean(form[feld.key]);
			} else if (feld.art === 'jaNein') {
				const text = String(form[feld.key] ?? '');
				patch[feld.key] = text === '' ? null : text === 'true';
			} else if (feld.art === 'zahl' || feld.art === 'ganzzahl') {
				const text = String(form[feld.key] ?? '').trim();
				patch[feld.key] = text === '' ? null : Number(text.replace(',', '.'));
			} else {
				patch[feld.key] = textOderNull(String(form[feld.key] ?? ''));
			}
		}
		return patch;
	}

	/** Complete payload for a new article: every filled field, nothing left out. */
	function neueWerte(): Record<string, unknown> {
		const werte: Record<string, unknown> = {
			produktgruppen_id: produktgruppenId,
			lieferant_id: lieferantId,
			kommentare: textOderNull(String(form.kommentare ?? ''))
		};
		for (const feld of felder) {
			if (feld.art === 'bool') {
				werte[feld.key] = Boolean(form[feld.key]);
			} else if (feld.art === 'jaNein') {
				const text = String(form[feld.key] ?? '');
				werte[feld.key] = text === '' ? null : text === 'true';
			} else if (feld.art === 'zahl' || feld.art === 'ganzzahl') {
				const text = String(form[feld.key] ?? '').trim();
				werte[feld.key] = text === '' ? null : Number(text.replace(',', '.'));
			} else {
				werte[feld.key] = textOderNull(String(form[feld.key] ?? ''));
			}
		}
		if (werte.setgroesse == null) delete werte.setgroesse; // not nullable, defaults to 1
		if (beliebtheit != null) werte.beliebtheit = beliebtheit;
		return werte;
	}

	async function speichern(event: SubmitEvent) {
		event.preventDefault();
		const patch = neu ? neueWerte() : geaenderteWerte();
		if (!neu && !Object.keys(patch).length) {
			error = 'Keine Änderungen.';
			return;
		}
		if (Object.values(patch).some((wert) => typeof wert === 'number' && Number.isNaN(wert))) {
			error = 'Bitte gültige Zahlen eingeben.';
			return;
		}
		busy = true;
		error = null;
		meldung = null;
		try {
			if (neu) {
				// A retry after a failed picture upload must not create the article twice.
				erstellt ??= (
					await api<ArtikelDetail>('artikel/', {
						method: 'POST',
						body: JSON.stringify(patch)
					})
				).artikel_id;
				if (neuesBild) {
					const formular = new FormData();
					formular.append('bild', neuesBild);
					await api(`artikel/${erstellt}/bild`, { method: 'PUT', body: formular });
				}
				meldung = 'Artikel angelegt.';
				verlassen();
				return;
			}
			const gespeichert: ArtikelDetail[] = [];
			for (const alt of artikel) {
				try {
					const result = await api<ArtikelDetail>(`artikel/${alt.artikel_id}`, {
						method: 'PATCH',
						body: JSON.stringify(patch)
					});
					// A changed article is a new row; open orders must point to it.
					if (result.artikel_id !== alt.artikel_id) artikelErsetzen(alt.artikel_id, result);
					gespeichert.push(result);
				} catch (caught) {
					// A batch patch may already match some articles exactly.
					if (
						caught instanceof ApiError &&
						caught.status === 400 &&
						caught.message === 'No changes to artikel'
					) {
						gespeichert.push(alt);
					} else {
						throw caught;
					}
				}
			}
			artikel = gespeichert;
			meldung = `${gespeichert.length} Artikel gespeichert.`;
			verlassen();
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			busy = false;
		}
	}

	/** Show a picture chosen for a new article; it is stored after saving. */
	function setzeNeuesBild(bild: Blob | null) {
		if (bildVorschau) URL.revokeObjectURL(bildVorschau);
		neuesBild = bild;
		bildVorschau = bild ? URL.createObjectURL(bild) : null;
	}

	async function onlineSuchen() {
		if (neu) {
			const artikelNr = String(form.artikel_nr ?? '').trim();
			if (!artikelNr || lieferantId == null) {
				bildFehler = 'Bitte Lieferant und Artikel-Nr. angeben.';
				return;
			}
			bildBusy = true;
			bildFehler = null;
			meldung = null;
			try {
				const params = new SvelteURLSearchParams({
					artikel_nr: artikelNr,
					lieferant_id: String(lieferantId)
				});
				setzeNeuesBild(await apiBlob(`artikel/bild/online?${params}`, { method: 'POST' }));
			} catch (caught) {
				bildFehler = caught instanceof Error ? caught.message : String(caught);
			} finally {
				bildBusy = false;
			}
			return;
		}
		if (artikel.length !== 1) return;
		bildBusy = true;
		bildFehler = null;
		meldung = null;
		try {
			await api(`artikel/${artikel[0].artikel_id}/bild/online`, { method: 'POST' });
			bildGeloescht = false;
			bildVersion += 1;
			meldung = 'Bild gespeichert.';
		} catch (caught) {
			bildFehler = caught instanceof Error ? caught.message : String(caught);
		} finally {
			bildBusy = false;
		}
	}

	async function bildHochladen(datei: File) {
		if (neu) {
			setzeNeuesBild(datei);
			return;
		}
		if (artikel.length !== 1) return;
		bildBusy = true;
		bildFehler = null;
		meldung = null;
		try {
			const formular = new FormData();
			formular.append('bild', datei);
			await api(`artikel/${artikel[0].artikel_id}/bild`, { method: 'PUT', body: formular });
			bildGeloescht = false;
			bildVersion += 1;
			meldung = 'Bild gespeichert.';
		} catch (caught) {
			bildFehler = caught instanceof Error ? caught.message : String(caught);
		} finally {
			bildBusy = false;
		}
	}

	async function bildLoeschen() {
		if (neu) {
			setzeNeuesBild(null);
			return;
		}
		if (artikel.length !== 1) return;
		bildBusy = true;
		bildFehler = null;
		meldung = null;
		try {
			try {
				await api(`artikel/${artikel[0].artikel_id}/bild`, { method: 'DELETE' });
			} catch (caught) {
				// No picture on disk is the state the button should produce anyway.
				if (!(caught instanceof ApiError && caught.status === 404)) throw caught;
			}
			// Stop showing the picture immediately, independent of HTTP caches.
			bildGeloescht = true;
			meldung = 'Bild gelöscht.';
		} catch (caught) {
			bildFehler = caught instanceof Error ? caught.message : String(caught);
		} finally {
			bildBusy = false;
		}
	}

	function bildGewaehlt(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const datei = input.files?.[0];
		input.value = '';
		if (datei) void bildHochladen(datei);
	}

	onMount(async () => {
		try {
			const quelle = neu ? vorlage : ids;
			const [geladen, produktgruppen, lieferantListe] = await Promise.all([
				Promise.all(quelle.map((id) => api<ArtikelDetail>(`artikel/${id}`))),
				api<Produktgruppe[]>('produktgruppe/?limit=500'),
				api<{ lieferant_id: number; lieferant_name: string }[]>('lieferant/?limit=100')
			]);
			gruppen = produktgruppen;
			lieferanten = lieferantListe;
			if (neu) {
				if (geladen.length) {
					// Prefilled from the marked articles; number and barcode must stay
					// unique, so they are the only fields left empty.
					form = startWerte(geladen);
					delete form.artikel_nr;
					delete form.barcode;
					initial = { ...form };
					produktgruppenId = gemeinsam(
						geladen.map((a) => a.produktgruppen_id),
						null
					);
					lieferantId = gemeinsam(
						geladen.map((a) => a.lieferant_id),
						null
					);
					beliebtheit = gemeinsam(
						geladen.map((a) => a.beliebtheit),
						null
					);
				}
				// Coming from a product group page, that group is preselected.
				const vorgabe = Number(page.url.searchParams.get('produktgruppe'));
				if (produktgruppenId == null && gruppen.some((g) => g.produktgruppen_id === vorgabe)) {
					produktgruppenId = vorgabe;
				}
				initialGruppe = produktgruppenId;
				initialLieferant = lieferantId;
				initialBeliebtheit = beliebtheit;
				return;
			}
			artikel = geladen;
			form = startWerte(geladen);
			initial = { ...form };
			produktgruppenId = gemeinsam(
				geladen.map((a) => a.produktgruppen_id),
				null
			);
			lieferantId = gemeinsam(
				geladen.map((a) => a.lieferant_id),
				null
			);
			initialGruppe = produktgruppenId;
			initialLieferant = lieferantId;
			beliebtheit = gemeinsam(
				geladen.map((a) => a.beliebtheit),
				null
			);
			initialBeliebtheit = beliebtheit;
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			loading = false;
		}
		// Arriving from an order, the comment box is where the work continues.
		if (page.url.searchParams.get('fokus') === 'kommentare') {
			await tick();
			kommentarFeld?.scrollIntoView({ block: 'center' });
			kommentarFeld?.focus();
		}
	});
</script>

<main>
	{#snippet steuerung(feld: Feld)}
		{#if feld.art === 'jaNein'}
			<select
				class="eingabe"
				value={String(form[feld.key] ?? '')}
				onchange={(event) => (form[feld.key] = event.currentTarget.value)}
			>
				<option value="">unbekannt</option>
				<option value="true">Ja</option>
				<option value="false">Nein</option>
			</select>
		{:else if feld.optionen}
			<select
				class="eingabe"
				value={String(form[feld.key] ?? '')}
				onchange={(event) => (form[feld.key] = event.currentTarget.value)}
			>
				{#if !form[feld.key]}
					<option value="">–</option>
				{/if}
				{#each feld.optionen as option (option)}
					<option value={option}>{option}</option>
				{/each}
				{#if form[feld.key] && !feld.optionen.includes(String(form[feld.key]))}
					<option value={String(form[feld.key])}>{String(form[feld.key])}</option>
				{/if}
			</select>
		{:else if feld.art === 'ganzzahl'}
			<div class="zahlfeld">
				<input
					class="eingabe zahl"
					type="number"
					min="0"
					step="1"
					value={String(form[feld.key] ?? '')}
					oninput={(event) => (form[feld.key] = event.currentTarget.value)}
				/>
				<div class="pfeile">
					<button type="button" aria-label="Erhöhen" onclick={(event) => schritt(event, feld, 1)}
						>▲</button
					>
					<button
						type="button"
						aria-label="Verringern"
						onclick={(event) => schritt(event, feld, -1)}>▼</button
					>
				</div>
			</div>
		{:else}
			<input
				class="eingabe"
				class:zahl={feld.art === 'zahl'}
				type="text"
				inputmode={feld.art === 'zahl' ? 'decimal' : 'text'}
				maxlength={feld.maxzeichen}
				value={String(form[feld.key] ?? '')}
				oninput={(event) => (form[feld.key] = event.currentTarget.value)}
			/>
		{/if}
	{/snippet}

	{#snippet feldEingabe(feld: Feld)}
		{#if feld.art === 'bool'}
			<label class="kontrollkasten">
				<input
					type="checkbox"
					checked={Boolean(form[feld.key])}
					onchange={(event) => (form[feld.key] = event.currentTarget.checked)}
				/>
				{feld.label}
			</label>
		{:else}
			<label class:mit-suffix={Boolean(feld.suffix)}>
				<span>{feld.label}</span>
				<div class="feldreihe">
					{@render steuerung(feld)}
					{#if feld.suffix}
						<span class="suffix">{feld.suffix}</span>
					{/if}
				</div>
			</label>
		{/if}
	{/snippet}

	<div class="kopf">
		<button type="button" class="zurueck" onclick={zurueckGehen}>
			<ArrowLeft size={18} />
			Zurück
		</button>
		<h1>{neu ? 'Neuer Artikel' : 'Artikel bearbeiten'}</h1>
	</div>

	{#if error}
		<Alert severity="error">{error}</Alert>
	{/if}
	{#if meldung}
		<Toast onclose={() => (meldung = null)}>{meldung}</Toast>
	{/if}
	{#if bildFehler}
		<Toast severity="error" onclose={() => (bildFehler = null)}>{bildFehler}</Toast>
	{/if}

	{#if loading}
		<p>Lade Artikel…</p>
	{:else if neu || artikel.length}
		<p class="hinweis">
			{neu
				? 'Produktgruppe, Lieferant, Artikel-Nr. und Artikelname sind Pflicht.'
				: artikel.length === 1
					? `${artikel[0].artikel_name} (Nr. ${artikel[0].artikel_nr})`
					: `${artikel.length} Artikel: Nur geänderte Felder werden auf alle angewendet.`}
		</p>

		<form onsubmit={speichern}>
			<div class="oben">
				{#if neu || artikel.length === 1}
					<div class="bildbereich">
						<h2>Artikelbild</h2>
						<div class="bildinhalt">
							<Thumbnail
								artikelId={neu || bildGeloescht ? null : artikel[0].artikel_id}
								size={300}
								version={bildVersion}
								src={neu ? bildVorschau : null}
								vorschau
							/>
							<div class="bildaktionen">
								<button
									type="button"
									class="bild-button"
									disabled={bildBusy}
									onclick={onlineSuchen}
								>
									<Globe size={18} />
									Bild online suchen
								</button>
								<button
									type="button"
									class="bild-button"
									disabled={bildBusy}
									onclick={() => uploadInput?.click()}
								>
									<ImageUp size={18} />
									Bild hochladen
								</button>
								<button
									type="button"
									class="bild-button"
									disabled={bildBusy}
									onclick={() => kameraInput?.click()}
								>
									<Camera size={18} />
									Bild aufnehmen
								</button>
								<button
									type="button"
									class="bild-button"
									disabled={bildBusy || (neu && !neuesBild)}
									onclick={bildLoeschen}
								>
									<Trash size={18} />
									Bild löschen
								</button>
							</div>
						</div>
						<input
							hidden
							type="file"
							accept="image/jpeg,image/png,image/webp"
							bind:this={uploadInput}
							onchange={bildGewaehlt}
						/>
						<input
							hidden
							type="file"
							accept="image/*"
							capture="environment"
							bind:this={kameraInput}
							onchange={bildGewaehlt}
						/>
					</div>
				{/if}

				<div class="bereich zuordnung">
					<h2>Zuordnung</h2>
					<label>
						<span>Produktgruppe</span>
						<Auswahl
							bind:value={produktgruppenId}
							options={gruppen.map((gruppe) => ({
								id: gruppe.produktgruppen_id,
								label: gruppe.produktgruppen_name
							}))}
							placeholder={neu ? '(bitte wählen)' : '(unterschiedlich)'}
						/>
					</label>
					<label>
						<span>Lieferant</span>
						<Auswahl
							bind:value={lieferantId}
							options={lieferanten.map((lieferant) => ({
								id: lieferant.lieferant_id,
								label: lieferant.lieferant_name
							}))}
							placeholder={neu ? '(bitte wählen)' : '(unterschiedlich)'}
						/>
					</label>
				</div>
			</div>

			<div class="bereich">
				<h2>Artikeldaten</h2>
				<div class="zeile basis">
					{#each basisZeile as feld (feld.key)}
						{@render feldEingabe(feld)}
					{/each}
				</div>
				<div class="zeile kontrollen">
					{#each kontrollZeile as feld (feld.key)}
						{@render feldEingabe(feld)}
					{/each}
					<label>
						<span>Beliebtheit</span>
						<Auswahl
							bind:value={beliebtheit}
							options={beliebtheitOptionen}
							placeholder="(unterschiedlich)"
						/>
					</label>
					{@render feldEingabe(herkunft)}
				</div>
				<div class="zeile masse">
					{#each masseZeile as feld (feld.key)}
						{@render feldEingabe(feld)}
					{/each}
				</div>
				<div class="zeile preise">
					{#each preisZeile as feld (feld.key)}
						{@render feldEingabe(feld)}
					{/each}
				</div>
				<label class="breit">
					<span>Kommentare</span>
					<textarea
						class="eingabe"
						rows="3"
						bind:this={kommentarFeld}
						value={String(form.kommentare ?? '')}
						oninput={(event) => (form.kommentare = event.currentTarget.value)}></textarea>
				</label>
			</div>

			<div class="aktionen">
				<button
					type="submit"
					class="speichern"
					disabled={busy || (neu ? !vollstaendig : !aenderungen)}
				>
					{neu ? 'Artikel anlegen' : 'Speichern und schließen'}
				</button>
				<button type="button" class="zurueck" onclick={zurueckGehen}>Abbrechen</button>
			</div>
		</form>
	{:else}
		<p>Keine Artikel geladen.</p>
	{/if}

	<Modal
		open={verwerfenFrage}
		title="Änderungen verwerfen?"
		onclose={() => (verwerfenFrage = false)}
	>
		<p>Die Änderungen an den Artikeldaten werden nicht gespeichert.</p>
		<div class="aktionen">
			<button type="button" class="speichern" onclick={verlassen}>Ja</button>
			<button type="button" class="zurueck" onclick={() => (verwerfenFrage = false)}> Nein </button>
		</div>
	</Modal>
</main>

<style>
	main {
		padding: 1rem;
	}

	.kopf {
		display: flex;
		align-items: center;
		gap: 1rem;
		margin-bottom: 0.75rem;
	}

	h1 {
		margin: 0;
	}

	.zurueck {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.3rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--surface);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.zurueck:hover {
		background-color: var(--border);
	}

	h2 {
		grid-column: 1 / -1;
		margin: 0;
		font-size: 1.05rem;
	}

	.hinweis {
		margin: 0 0 1rem;
	}

	.oben {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 1.25rem;
		margin-bottom: 1.25rem;
	}

	.bildbereich {
		display: flex;
		flex: 0 0 auto;
		flex-direction: column;
		gap: 0.5rem;
	}

	.bildinhalt {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 0.75rem;
	}

	.bildaktionen {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.zuordnung {
		flex: 1 1 18rem;
		margin-bottom: 0;
	}

	.bild-button {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.3rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--surface);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.bild-button:hover:not(:disabled) {
		background-color: var(--border);
	}

	.bild-button:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.bereich {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
		gap: 0.75rem 1rem;
		margin-bottom: 1.25rem;
	}

	label {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	label > span {
		font-size: 0.85rem;
		font-weight: 600;
	}

	.breit {
		grid-column: 1 / -1;
	}

	.zeile {
		display: grid;
		grid-column: 1 / -1;
		gap: 0.75rem 1rem;
	}

	/* Artikelname three times and Kurzname twice as wide as the other fields. */
	.basis {
		grid-template-columns: 1fr 3fr 2fr 1fr;
	}

	@media (max-width: 60rem) {
		.basis {
			grid-template-columns: 1fr;
		}
	}

	.masse {
		grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr));
	}

	.kontrollen {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.75rem 1rem;
	}

	.kontrollen > label:not(.kontrollkasten) {
		flex: 1 1 10rem;
	}

	.preise {
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
	}

	.feldreihe {
		display: flex;
		align-items: center;
		gap: 0.25rem 0.5rem;
	}

	.feldreihe .eingabe,
	.feldreihe .zahlfeld {
		flex: 1 1 5rem;
		min-width: 0;
	}

	.zahl {
		text-align: right;
	}

	/* Own arrows: Firefox glues its native ones to the text, padding shifts both. */
	.zahlfeld {
		position: relative;
	}

	.zahlfeld .eingabe {
		appearance: textfield;
		padding-right: 1.9rem;
	}

	.zahlfeld .eingabe::-webkit-inner-spin-button,
	.zahlfeld .eingabe::-webkit-outer-spin-button {
		appearance: none;
		margin: 0;
	}

	.pfeile {
		position: absolute;
		inset: 1px 1px 1px auto;
		display: flex;
		flex-direction: column;
		width: 1.4rem;
	}

	.pfeile button {
		flex: 1;
		padding: 0;
		border: none;
		border-radius: 0.2rem;
		background: transparent;
		color: var(--text);
		font-size: 0.5rem;
		line-height: 1;
		cursor: pointer;
	}

	.pfeile button:hover {
		background-color: var(--border);
	}

	.suffix {
		flex: 0 0 auto;
		font-size: 0.85rem;
		white-space: nowrap;
	}

	/* Suffix fields need room for the hint next to the box. */
	.masse label.mit-suffix {
		grid-column: span 2;
	}

	.kontrollkasten {
		flex-direction: row;
		align-items: center;
		gap: 0.35rem;
		cursor: pointer;
	}

	.kontrollkasten input {
		cursor: pointer;
	}

	.eingabe {
		box-sizing: border-box;
		width: 100%;
		padding: 0.4rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	textarea {
		resize: vertical;
	}

	.aktionen {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.speichern {
		padding: 0.45rem 1.25rem;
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
</style>
