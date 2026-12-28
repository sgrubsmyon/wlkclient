<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { fly } from 'svelte/transition';
	import BanknoteArrowDown from '@lucide/svelte/icons/banknote-arrow-down';
	import BanknoteArrowUp from '@lucide/svelte/icons/banknote-arrow-up';
	import Barcode from '@lucide/svelte/icons/barcode';
	import CircleHelp from '@lucide/svelte/icons/circle-help';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import CirclePercent from '@lucide/svelte/icons/circle-percent';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Gift from '@lucide/svelte/icons/gift';
	import Hash from '@lucide/svelte/icons/hash';
	import ListOrdered from '@lucide/svelte/icons/list-ordered';
	import ShoppingCart from '@lucide/svelte/icons/shopping-cart';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Type from '@lucide/svelte/icons/type';
	import Alert from '#lib/Alert.svelte';
	import BarcodeScanner from '#lib/BarcodeScanner.svelte';
	import KassierArtikel from '#lib/KassierArtikel.svelte';
	import Modal from '#lib/Modal.svelte';
	import TextInput from '#lib/TextInput.svelte';
	import PillGroup from '#lib/PillGroup.svelte';
	import Suchfeld from '#lib/Suchfeld.svelte';
	import Thumbnail from '#lib/Thumbnail.svelte';
	import Toast from '#lib/Toast.svelte';
	import { api } from '#lib/api.js';
	import { matchesShortcut } from '#lib/shortcut.js';
	import { transaktionFertig, zeigeArtikel, zeigeKundeGibt, zeigeZuZahlen } from '#lib/display.js';
	import { datum, euro, parseDecimal, vatSeverity } from '#lib/format.js';
	import { printReceipt } from '#lib/print.js';
	import { thumbnailSize } from '#lib/theme.js';
	import config from '#lib/config.json';
	import { WarenkorbStore } from '#lib/warenkorb.svelte.js';
	import type { Artikel, Gutschein } from '#lib/types.js';

	const store = new WarenkorbStore();
	let restored = $state(false);

	onMount(async () => {
		await store.restore();
		restored = true;
	});

	function zeigeInfo(text: string) {
		info = text;
		clearTimeout(infoTimer);
		infoTimer = setTimeout(() => (info = null), config.hinweisDauerMs);
	}

	onDestroy(() => clearTimeout(infoTimer));

	// Keep a local copy, so a reload, an app switch or leaving the page keeps the cart.
	$effect(() => {
		if (restored) store.persist();
	});

	let modus = $state<'normal' | 'leergut' | 'rueckgabe'>('normal');
	let error = $state<string | null>(null);
	let info = $state<string | null>(null);
	let warn = $state<string | null>(null);
	let infoTimer: ReturnType<typeof setTimeout> | undefined;
	let barcodeFeld: Suchfeld | undefined = $state();
	let scanner: BarcodeScanner | undefined = $state();
	let nameFeld: Suchfeld | undefined = $state();
	let nummerFeld: Suchfeld | undefined = $state();
	let positionenEl = $state<HTMLDivElement>();

	// Same shortcuts as the Java POS, configurable in config.json.
	const shortcuts: Record<string, () => void> = {
		barcode: () => barcodeFeld?.focus(),
		artikelname: () => nameFeld?.focus(),
		artikelnummer: () => nummerFeld?.focus(),
		zwischensumme: () => void zurZahlung(),
		leergut: () => (modus = 'leergut'),
		rueckgabe: () => (modus = 'rueckgabe')
	};

	function onShortcut(event: KeyboardEvent) {
		// Modals own the keyboard while they are open.
		if (preisModal || anzahlungModal || gutscheinModal || quittungFrageNr != null) return;
		for (const [aktion, kuerzel] of Object.entries(config.shortcuts)) {
			if (!kuerzel.some((shortcut) => matchesShortcut(event, shortcut))) continue;
			event.preventDefault();
			shortcuts[aktion]?.();
			return;
		}
	}

	// New cart lines appear at the bottom, so keep the newest one in view.
	let letzteAnzahl = 0;
	$effect(() => {
		const anzahl = store.positionen.length;
		if (anzahl > letzteAnzahl && positionenEl) positionenEl.scrollTop = positionenEl.scrollHeight;
		letzteAnzahl = anzahl;
	});
	let preisModal = $state<Artikel | null>(null);
	let preisEingabe = $state('');
	let anzahlungModal = $state<'neu' | 'aufloesen' | null>(null);
	let anzahlungEingabe = $state('');
	let offeneAnzahlungen = $state<
		{ anzahlung_id: number; nr: number; datum: string; betrag: number }[]
	>([]);
	let anzahlungAuswahl = $state<{
		nr: number;
		positionen: {
			artikel_name: string;
			stueckzahl: number;
			einzelpreis: number;
			ges_preis: number;
		}[];
		summe: number;
	} | null>(null);
	let anzahlungAuswahlLaden = $state(false);
	let anzahlungLaden = $state(false);
	let ecZahlung = $state(false);
	let kundeGibt = $state('');
	let gutscheinModal = $state(false);
	let quittungFrageNr = $state<number | null>(null);
	let gutscheinNr = $state('');
	let gutscheinBetrag = $state('');
	let gutscheinSuche = $state<Gutschein | null>(null);
	let gutscheinFehler = $state<string | null>(null);

	const zahlungsarten = [
		{ value: 'bar', label: 'Bar' },
		{ value: 'karte', label: 'Karte' }
	];
	const zahlungsart = $derived(ecZahlung ? 'karte' : 'bar');
	const kundeGibtWert = $derived(parseDecimal(kundeGibt));
	const abschlussMoeglich = $derived(
		store.staged && store.displayPositionen.length > 0 && (ecZahlung || kundeGibtWert != null)
	);

	// On small screens the rarely used sections start collapsed and move above
	// the article search, so search and cart stay next to each other.
	let offen = $state({ preis: true, rabatt: true, anzahlung: true });

	$effect(() => {
		const media = window.matchMedia('(max-width: 800px)');
		let last: boolean | null = null;
		const update = () => {
			if (last === media.matches) return;
			last = media.matches;
			offen = { preis: !last, rabatt: !last, anzahlung: !last };
		};
		update();
		media.addEventListener('change', update);
		return () => media.removeEventListener('change', update);
	});

	const modi = [
		{ value: 'normal', label: 'Normal' },
		{ value: 'leergut', label: 'Leergut' },
		{ value: 'rueckgabe', label: 'Rückgabe' }
	];

	const mwstZeilen = $derived.by(() => {
		const vorhanden = store.summen?.mwst ?? [];
		const zeilen = [0, 0.07, 0.19].map(
			(satz) =>
				vorhanden.find((zeile) => zeile.mwst_satz === satz) ?? { mwst_satz: satz, mwst_betrag: 0 }
		);
		for (const zeile of vorhanden) {
			if (![0, 0.07, 0.19].includes(zeile.mwst_satz)) zeilen.push(zeile);
		}
		return zeilen;
	});

	// Rows of the real cart; deposit rows only exist in the display preview.
	const eigeneRefs = $derived(new Set(store.positionen.map((row) => row.ref)));
	const anzahlArtikel = $derived(
		store.displayPositionen.filter((row) => !row.parent_ref && row.kind !== 'beleg_rabatt').length
	);

	// Positionsnummern der Warenkorbzeilen; Unterzeilen (Pfand, Rabatt) bleiben leer.
	const nummern = $derived.by(() => {
		const map: Record<string, number> = {};
		let nummer = 0;
		for (const row of store.positionen) {
			if (!row.parent_ref && row.kind !== 'beleg_rabatt') map[row.ref] = ++nummer;
		}
		return map;
	});
	const canPercent = $derived(
		!store.depositActive &&
			(store.staged
				? store.hasUndiscountedArticle
				: store.selectedSources.some((row) => row.kind === 'artikel'))
	);
	const canSingle = $derived(
		!store.depositActive && !store.staged && store.selectedSources.length === 1
	);
	const canMitarbeiter = $derived(
		!store.depositActive && store.staged && store.hasUndiscountedArticle
	);
	const prozentWerte = [5, 10, 15, 20, 25];

	let rabattProzent = $state('');
	let rabattEuro = $state('');
	let abweichenderPreis = $state('');

	async function run(action: () => Promise<void>) {
		error = null;
		try {
			await action();
			await store.refreshDeposit();
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		}
	}

	async function searchBarcode(term: string) {
		return api<Artikel[]>(`artikel/?search_string=${encodeURIComponent(term)}&limit=20`);
	}

	async function searchNummer(term: string) {
		return api<Artikel[]>(`artikel/?artikel_nr=${encodeURIComponent(term)}&limit=20`);
	}

	async function searchName(term: string) {
		return api<Artikel[]>(`artikel/?artikel_name=${encodeURIComponent(term)}&limit=20`);
	}

	async function addArtikel(artikel: Artikel) {
		if (artikel.variabler_preis && modus === 'normal') {
			preisModal = artikel;
			preisEingabe = '';
			return;
		}
		await run(async () => {
			await store.add(artikel, modus);
			barcodeFeld?.focus();
			zeigeZeile();
		});
	}

	/** Customer display for one cart row (`ref`), else for the last added one. */
	function zeigeZeile(ref?: string) {
		const zeilen = store.positionen.filter((row) => !row.parent_ref);
		const zeile = ref ? zeilen.find((row) => row.ref === ref) : zeilen.at(-1);
		if (zeile) zeigeArtikel(zeile, store.summen?.zwischensumme ?? 0);
	}

	/** Camera scan: add the matching article (one piece), keep scanning on success. */
	async function scanBarcode(barcode: string) {
		const [artikel] = await api<Artikel[]>(`artikel/?barcode=${encodeURIComponent(barcode)}`);
		if (!artikel) return false;
		if (artikel.variabler_preis && modus === 'normal') {
			// The price dialog needs the screen, so stop scanning first.
			scanner?.schliessen();
			await addArtikel(artikel);
			return true;
		}
		await store.add(artikel, modus);
		barcodeFeld?.focus();
		zeigeZeile();
		return true;
	}

	async function prozentRabatt(wert: number) {
		await run(async () => {
			const spec = { art: 'relativ' as const, wert };
			if (store.staged) await store.applyBelegRabatt(spec);
			else await store.applyRabatt(spec);
		});
	}

	async function individuellProzent() {
		const wert = parseDecimal(rabattProzent);
		if (wert == null || wert <= 0 || wert >= 100) {
			error = 'Bitte einen Rabatt zwischen 0 und 100 % eingeben.';
			return;
		}
		rabattProzent = '';
		await prozentRabatt(wert / 100);
	}

	async function individuellEuro() {
		const wert = parseDecimal(rabattEuro);
		if (wert == null || wert <= 0) {
			error = 'Bitte einen Rabatt größer als 0 eingeben.';
			return;
		}
		const selected = store.selectedSources[0];
		if (!selected) return;
		rabattEuro = '';
		await run(() => store.applyRabatt({ art: 'absolut', wert }));
	}

	async function abweichendenPreisSetzen() {
		const wert = parseDecimal(abweichenderPreis);
		if (wert == null || wert <= 0) {
			error = 'Bitte einen Preis größer als 0 eingeben.';
			return;
		}
		const selected = store.selectedSources[0];
		if (!selected) return;
		abweichenderPreis = '';
		await run(() => store.applyAbweichenderPreis(selected.ref, wert));
	}

	async function artikelByNr(nr: string) {
		const found = await api<Artikel[]>(`artikel/?artikel_nr=${nr}&limit=1`);
		if (!found.length) throw new Error(`Artikel ${nr} nicht gefunden`);
		await addArtikel(found[0]);
	}

	async function neueAnzahlung() {
		const betrag = parseDecimal(anzahlungEingabe);
		if (betrag == null || betrag <= 0) {
			error = 'Bitte einen Betrag größer als 0 eingeben.';
			return;
		}
		anzahlungModal = null;
		anzahlungEingabe = '';
		await run(() => store.previewAnzahlung(betrag, null));
	}

	async function openAnzahlungenLaden() {
		anzahlungLaden = true;
		error = null;
		try {
			const offen =
				await api<{ anzahlung_id: number; anzahlung_in_beleg_nr: number; datum: string }[]>(
					'anzahlung/offen'
				);
			offeneAnzahlungen = await Promise.all(
				offen.map(async (eintrag) => {
					const verkauf = await api<{ verkauf_details?: { ges_preis: number }[] }>(
						`verkauf/${eintrag.anzahlung_in_beleg_nr}`
					);
					const betrag = (verkauf.verkauf_details ?? []).reduce(
						(summe, detail) => summe + detail.ges_preis,
						0
					);
					return {
						anzahlung_id: eintrag.anzahlung_id,
						nr: eintrag.anzahlung_in_beleg_nr,
						datum: eintrag.datum,
						betrag
					};
				})
			);
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			anzahlungLaden = false;
		}
	}

	async function anzahlungAufloesen(nr: number) {
		closeAnzahlungModal();
		await run(() => store.previewAnzahlung(null, nr));
	}

	/** Cart of one open deposit: the booked sale with its original prices. */
	async function waehleAnzahlung(eintrag: { anzahlung_id: number; nr: number }) {
		anzahlungAuswahlLaden = true;
		error = null;
		try {
			const [verkauf, original] = await Promise.all([
				api<{
					verkauf_details?: {
						vd_id: number;
						artikel_name: string;
						artikel_nr: string;
						stueckzahl: number;
						ges_preis: number;
					}[];
				}>(`verkauf/${eintrag.nr}`),
				api<{ vd_id: number; ges_preis: number }[]>(`anzahlung/${eintrag.anzahlung_id}/details`)
			]);
			// The booking zeroes the article rows and adds ANZAHLUNG lines; their
			// original prices live in anzahlung_details.
			const originalPreise = new Map(original.map((row) => [row.vd_id, row.ges_preis]));
			const positionen = (verkauf.verkauf_details ?? [])
				.filter((row) => row.artikel_nr !== 'ANZAHLUNG' && row.artikel_nr !== 'ANZAHLAUFLOES')
				.map((row) => {
					const stueckzahl = row.stueckzahl || 1;
					const gesPreis = originalPreise.get(row.vd_id) ?? row.ges_preis;
					return {
						artikel_name: row.artikel_name,
						stueckzahl,
						einzelpreis: gesPreis / stueckzahl,
						ges_preis: gesPreis
					};
				});
			anzahlungAuswahl = {
				nr: eintrag.nr,
				positionen,
				summe: positionen.reduce((summe, position) => summe + position.ges_preis, 0)
			};
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		} finally {
			anzahlungAuswahlLaden = false;
		}
	}

	function closeAnzahlungModal() {
		anzahlungModal = null;
		anzahlungEingabe = '';
		anzahlungAuswahl = null;
	}

	async function zurZahlung() {
		if (!store.displayPositionen.length) {
			error = 'Der Warenkorb ist leer.';
			return;
		}
		store.staged = true;
		await refreshTotals();
	}

	async function refreshTotals() {
		error = null;
		try {
			await store.refresh(kundeGibtWert);
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		}
		if (!store.staged) return;
		const zuZahlen = store.summen?.zu_zahlen ?? 0;
		if (kundeGibtWert == null) zeigeZuZahlen(zuZahlen);
		else zeigeKundeGibt(kundeGibtWert, store.summen?.rueckgeld ?? kundeGibtWert - zuZahlen);
	}

	function passendZahlen() {
		const total = store.summen?.zu_zahlen;
		if (total == null) return;
		kundeGibt = total.toFixed(2).replace('.', ',');
		void refreshTotals();
	}

	function setZahlungsart(art: string) {
		ecZahlung = art === 'karte';
		if (ecZahlung) kundeGibt = '';
		void refreshTotals();
	}

	async function gutscheinSuchen() {
		gutscheinFehler = null;
		gutscheinSuche = null;
		const nr = Number.parseInt(gutscheinNr, 10);
		if (!Number.isFinite(nr)) {
			gutscheinFehler = 'Bitte eine Gutschein-Nr. eingeben.';
			return;
		}
		try {
			const treffer = await api<Gutschein[]>(`gutschein/?gutschein_nr=${nr}&limit=100`);
			if (!treffer.length) {
				gutscheinFehler = 'Gutschein nicht gefunden.';
				return;
			}
			const aktuell = treffer.reduce((a, b) => (a.gutschein_id > b.gutschein_id ? a : b));
			const ausstehend = await api<Gutschein[]>('gutschein/ausstehend');
			const anfang = ausstehend.find((g) => g.gutschein_nr === nr);
			gutscheinSuche = {
				...aktuell,
				restbetrag_anfang: anfang?.restbetrag_anfang ?? aktuell.restbetrag
			};
		} catch (caught) {
			gutscheinFehler = caught instanceof Error ? caught.message : String(caught);
		}
	}

	async function gutscheinUebernehmen() {
		gutscheinFehler = null;
		if (!gutscheinSuche) {
			gutscheinFehler = 'Bitte zuerst den Gutschein suchen.';
			return;
		}
		const betrag = parseDecimal(gutscheinBetrag);
		if (betrag == null || betrag <= 0) {
			gutscheinFehler = 'Bitte einen Betrag größer als 0 eingeben.';
			return;
		}
		if (betrag > gutscheinSuche.restbetrag) {
			gutscheinFehler = `Der Gutschein hat nur noch ${euro(gutscheinSuche.restbetrag)} Guthaben.`;
			return;
		}
		store.addGutschein(gutscheinSuche.gutschein_nr, betrag, gutscheinSuche.restbetrag);
		gutscheinModal = false;
		gutscheinSuche = null;
		gutscheinNr = '';
		gutscheinBetrag = '';
		await refreshTotals();
	}

	async function buchungAbschliessen() {
		error = null;
		info = null;
		warn = null;
		try {
			const verkauf = await store.abschliessen({
				ecZahlung,
				kundeGibt: ecZahlung ? null : (kundeGibtWert ?? null),
				anzahlungBetrag: store.anzahlungBetrag,
				anzahlungAufloesenNr: store.anzahlungAufloesenNr
			});
			let meldung = `Buchung abgeschlossen. Beleg Nr. ${verkauf.beleg_nr}.`;
			if (verkauf.change != null) {
				meldung += ` Rückgeld: ${euro(verkauf.change)}.`;
			}
			if (verkauf.ec_warning) meldung += ` ${verkauf.ec_warning}`;
			zeigeInfo(meldung);
			kundeGibt = '';
			ecZahlung = false;
			gutscheinModal = false;
			gutscheinSuche = null;
			quittungFrageNr = verkauf.beleg_nr;
			transaktionFertig();
		} catch (caught) {
			error = caught instanceof Error ? caught.message : String(caught);
		}
	}

	function quittungJa() {
		const belegNr = quittungFrageNr;
		quittungFrageNr = null;
		if (belegNr != null) {
			printReceipt(belegNr).catch((caught) => {
				warn = caught instanceof Error ? caught.message : String(caught);
			});
		}
		barcodeFeld?.focus();
	}

	function quittungNein() {
		quittungFrageNr = null;
		barcodeFeld?.focus();
	}

	function closePreisModal() {
		preisModal = null;
		preisEingabe = '';
		barcodeFeld?.focus();
	}

	async function preisUebernehmen() {
		if (!preisModal) return;
		const preis = parseDecimal(preisEingabe);
		if (preis == null || preis <= 0) {
			error = 'Bitte einen Preis größer als 0 eingeben.';
			return;
		}
		const artikel = preisModal;
		closePreisModal();
		await run(() => store.add(artikel, 'normal', preis));
	}
</script>

<svelte:window onkeydown={onShortcut} />

<main>
	{#if error}
		<Alert severity="error">{error}</Alert>
	{/if}
	{#if info}
		<Toast onclose={() => (info = null)}>{info}</Toast>
	{/if}
	{#if warn}
		<Alert severity="warn">{warn}</Alert>
	{/if}

	<div class="layout">
		<div class="auswahl">
			<h1>Kassieren</h1>
			<section class="section-artikel">
				<h3><ListOrdered size={20} /> Artikel hinzufügen</h3>
				<PillGroup options={modi} bind:value={modus} />
				{#if modus === 'leergut'}
					<p class="hint">Der Pfand des nächsten Artikels wird als Leergut zurückgenommen.</p>
				{:else if modus === 'rueckgabe'}
					<p class="hint">Der nächste Artikel wird mit negativem Preis zurückgenommen.</p>
				{/if}

				<div class="feld">
					<Barcode size={20} />
					<span class="label">Barcode</span>
					<Suchfeld
						bind:this={barcodeFeld}
						placeholder="Barcode scannen und Enter"
						trigger="enter"
						search={searchBarcode}
						onselect={addArtikel}
					>
						{#snippet children(artikel)}
							<Thumbnail artikelId={artikel.artikel_id} size={thumbnailSize} vorschau />
							<span>{artikel.barcode ?? artikel.artikel_nr}</span>
						{/snippet}
					</Suchfeld>
					<BarcodeScanner bind:this={scanner} onbarcode={scanBarcode} />
				</div>

				<div class="feld">
					<Hash size={20} />
					<span class="label">Art.-Nr.</span>
					<Suchfeld
						bind:this={nummerFeld}
						placeholder="Artikelnummer"
						trigger="input"
						minChars={3}
						search={searchNummer}
						onselect={addArtikel}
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
						wide
						search={searchName}
						onselect={addArtikel}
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

			<section class="section-preis">
				<h3>
					<button
						type="button"
						class="section-toggle"
						aria-expanded={offen.preis}
						onclick={() => (offen = { ...offen, preis: !offen.preis })}
					>
						<CircleHelp size={20} /> Artikel mit var. Preis
						{#if offen.preis}<ChevronDown size={18} />{:else}<ChevronRight size={18} />{/if}
					</button>
				</h3>
				{#if offen.preis}
					<div class="grid-buttons">
						<button type="button" onclick={() => nameFeld?.setTerm('Sonstiges', true)}>
							Sonstiges
						</button>
						<button type="button" onclick={() => run(() => artikelByNr('SONSTIGES1'))}>
							7% MwSt
						</button>
						<button type="button" onclick={() => run(() => artikelByNr('GUTSCHEIN'))}>
							<Gift size={18} /> Gutschein verkaufen
						</button>
						<button type="button" onclick={() => run(() => artikelByNr('SONSTIGES2'))}>
							19% MwSt
						</button>
					</div>
				{/if}
			</section>

			<section class="section-rabatt">
				<h3>
					<button
						type="button"
						class="section-toggle"
						aria-expanded={offen.rabatt}
						onclick={() => (offen = { ...offen, rabatt: !offen.rabatt })}
					>
						<CirclePercent size={20} />
						{store.staged ? 'Rabatt auf Beleg' : 'Rabatt auf ausgewählte Artikel'}
						{#if offen.rabatt}<ChevronDown size={18} />{:else}<ChevronRight size={18} />{/if}
					</button>
				</h3>
				{#if offen.rabatt}
					<div class="rabatt-buttons">
						{#each prozentWerte as prozent (prozent)}
							<button
								type="button"
								disabled={!canPercent}
								onclick={() => prozentRabatt(prozent / 100)}
							>
								{prozent}%
							</button>
						{/each}
						<button type="button" disabled={!canMitarbeiter} onclick={() => prozentRabatt(0.1)}>
							Mitarbeiter
						</button>
					</div>
					<div class="individuell">
						<label for="rabatt-prozent">individuell:</label>
						<input
							id="rabatt-prozent"
							bind:value={rabattProzent}
							disabled={!canPercent}
							inputmode="decimal"
							onkeydown={(event) => event.key === 'Enter' && individuellProzent()}
						/>
						<span>%</span>
						<button type="button" disabled={!canPercent} onclick={individuellProzent}>OK</button>
						<label for="rabatt-euro">individuell:</label>
						<input
							id="rabatt-euro"
							bind:value={rabattEuro}
							disabled={!canSingle}
							inputmode="decimal"
							onkeydown={(event) => event.key === 'Enter' && individuellEuro()}
						/>
						<span>€</span>
						<button type="button" disabled={!canSingle} onclick={individuellEuro}>OK</button>
						<label for="abweichender-preis">Abweichender Preis:</label>
						<input
							id="abweichender-preis"
							bind:value={abweichenderPreis}
							disabled={!canSingle}
							inputmode="decimal"
							onkeydown={(event) => event.key === 'Enter' && abweichendenPreisSetzen()}
						/>
						<span>€</span>
						<button type="button" disabled={!canSingle} onclick={abweichendenPreisSetzen}>
							OK
						</button>
					</div>
				{/if}
			</section>

			<section class="section-anzahlung">
				<h3>
					<button
						type="button"
						class="section-toggle"
						aria-expanded={offen.anzahlung}
						onclick={() => (offen = { ...offen, anzahlung: !offen.anzahlung })}
					>
						<BanknoteArrowUp size={20} /> Anzahlung
						{#if offen.anzahlung}<ChevronDown size={18} />{:else}<ChevronRight size={18} />{/if}
					</button>
				</h3>
				{#if offen.anzahlung}
					<div class="anzahlung-buttons">
						<button
							type="button"
							disabled={store.isEmpty || store.depositActive}
							onclick={() => {
								anzahlungModal = 'neu';
								anzahlungEingabe = '';
							}}
						>
							<BanknoteArrowUp size={18} /> Neue Anzahlung
						</button>
						<button
							type="button"
							onclick={() => {
								anzahlungModal = 'aufloesen';
								anzahlungAuswahl = null;
								offeneAnzahlungen = [];
								void openAnzahlungenLaden();
							}}
						>
							<BanknoteArrowDown size={18} /> Anzahlung auflösen
						</button>
					</div>
					{#if store.depositActive}
						<div class="anzahlung-info">
							<span>
								{store.anzahlungBetrag != null
									? `Neue Anzahlung über ${euro(store.anzahlungBetrag)}`
									: `Anzahlung aus Beleg Nr. ${store.anzahlungAufloesenNr}`}
							</span>
							<button type="button" onclick={() => run(() => store.previewAnzahlung(null, null))}>
								Abbrechen
							</button>
						</div>
					{/if}
				{/if}
			</section>
		</div>

		<div class="warenkorb">
			<section class="liste">
				<div class="kopf">
					<span class="titel"><ShoppingCart size={20} /> Warenkorb</span>
					<button type="button" class="loeschen" onclick={() => run(() => store.clear())}>
						<Trash2 size={18} /> Alles löschen
					</button>
				</div>
				<div class="positionen" bind:this={positionenEl}>
					{#if !store.displayPositionen.length}
						<p class="leer">Der Warenkorb ist leer.</p>
					{/if}
					{#each store.displayPositionen as position (position.ref)}
						<KassierArtikel
							{position}
							nummer={nummern[position.ref] ?? null}
							selected={store.isSelected(position.ref)}
							readonly={!eigeneRefs.has(position.ref)}
							onselect={() => {
								if (position.kind === 'artikel') store.toggleSelected(position.ref);
							}}
							onquantity={(ref, stueckzahl) =>
								run(async () => {
									await store.changeQuantity(ref, stueckzahl);
									zeigeZeile(ref);
								})}
							onremove={(ref) => run(() => store.remove(ref))}
							onprice={(ref, preis) =>
								run(async () => {
									await store.applyAbweichenderPreis(ref, preis);
									zeigeZeile(ref);
								})}
						/>
					{/each}
				</div>
			</section>

			{#if !store.staged}
				<div class="kassieren-status">
					<strong>Zwischensumme: {euro(store.summen?.zwischensumme)}</strong>
					<span>Artikel: {anzahlArtikel}</span>
					<button
						type="button"
						class="zur-zahlung"
						disabled={!store.displayPositionen.length}
						onclick={zurZahlung}
					>
						<CreditCard size={20} /> Zur Zahlung
					</button>
				</div>
			{:else}
				<section class="summen" transition:fly={{ y: 120, duration: 250 }}>
					<div class="zahlen">
						<div class="summe">
							<strong>Zwischensumme:</strong>
							<strong>{euro(store.summen?.zwischensumme)}</strong>
						</div>
						{#each mwstZeilen as zeile (zeile.mwst_satz)}
							<div class="mwst-zeile {vatSeverity(zeile.mwst_satz)}">
								<span>inkl. {Math.round(zeile.mwst_satz * 100)}% MwSt:</span>
								<span>{euro(zeile.mwst_betrag)}</span>
							</div>
						{/each}
						<div class="rabatte">
							<span>Rabatte:</span><span>{euro(store.summen?.rabatte)}</span>
						</div>
					</div>
					<div class="zahlung">
						<div class="zeile">
							<label for="zu-zahlen">ZU ZAHLEN:</label>
							<input
								id="zu-zahlen"
								class="gross"
								readonly
								value={store.staged ? `${euro(store.summen?.zu_zahlen)}` : ''}
							/>
						</div>

						<div class="zeile">
							<PillGroup
								options={zahlungsarten}
								value={zahlungsart}
								disabled={!store.staged}
								onchange={(value) => setZahlungsart(value)}
							/>
							<button
								type="button"
								class="gutschein"
								disabled={!store.staged}
								onclick={() => {
									gutscheinModal = true;
									gutscheinSuche = null;
									gutscheinFehler = null;
								}}
							>
								<Gift size={18} /> Gutschein
							</button>
						</div>

						{#if !ecZahlung}
							<div class="zeile cash">
								<label for="kunde-gibt">KUNDE GIBT:</label>
								<div class="kunde-gibt">
									<TextInput
										id="kunde-gibt"
										bind:value={kundeGibt}
										placeholder="Betrag"
										inputmode="decimal"
										disabled={!store.staged}
										onchange={() => void refreshTotals()}
										onenter={() => void refreshTotals()}
									/>
									<button
										type="button"
										class="passt"
										disabled={!store.staged || store.summen?.zu_zahlen == null}
										onclick={passendZahlen}
									>
										Passt
									</button>
								</div>
								<label for="rueckgeld">RÜCKGELD:</label>
								<input
									id="rueckgeld"
									readonly
									class="gross"
									value={store.summen?.rueckgeld != null ? `${euro(store.summen.rueckgeld)}` : ''}
								/>
							</div>
						{/if}

						<button
							type="button"
							class="abschluss"
							disabled={!abschlussMoeglich}
							onclick={buchungAbschliessen}
						>
							<Check size={20} /> Buchung abschließen
						</button>
					</div>
				</section>
			{/if}
		</div>
	</div>
</main>

<Modal open={quittungFrageNr != null} title="Quittung drucken?" onclose={quittungNein}>
	<p>Bitte fragen: Braucht Kundin/Kunde eine Quittung auf Papier?</p>
	<p class="hint">Bei „Nein“ steht der digitale Beleg am QR-Display bereit.</p>
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={quittungNein}>Nein</button>
		<button type="button" class="primary" onclick={quittungJa}>Ja</button>
	</div>
</Modal>

<Modal open={anzahlungModal === 'neu'} title="Neue Anzahlung" onclose={closeAnzahlungModal}>
	<div class="preis-zeile">
		<TextInput
			bind:value={anzahlungEingabe}
			placeholder="Betrag"
			inputmode="decimal"
			onenter={neueAnzahlung}
		/>
		<span>€</span>
	</div>
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={closeAnzahlungModal}>Abbrechen</button>
		<button type="button" class="primary" onclick={neueAnzahlung}>Übernehmen</button>
	</div>
</Modal>

<Modal
	open={anzahlungModal === 'aufloesen'}
	title="Anzahlung auflösen"
	wide
	onclose={closeAnzahlungModal}
>
	{#if anzahlungLaden}
		<p class="hint">Lade offene Anzahlungen…</p>
	{:else if !offeneAnzahlungen.length}
		<p class="hint">Es gibt keine offenen Anzahlungen.</p>
	{:else}
		<div class="anzahlung-auswahl">
			<ul class="anzahlung-liste">
				{#each offeneAnzahlungen as eintrag (eintrag.anzahlung_id)}
					<li>
						<button
							type="button"
							class:aktiv={anzahlungAuswahl?.nr === eintrag.nr}
							onclick={() => void waehleAnzahlung(eintrag)}
						>
							<span>Beleg Nr. {eintrag.nr}</span>
							<span>{datum(eintrag.datum)}</span>
							<span>{euro(eintrag.betrag)}</span>
						</button>
					</li>
				{/each}
			</ul>
			<div class="anzahlung-warenkorb">
				{#if anzahlungAuswahlLaden}
					<p class="hint">Lade Artikel…</p>
				{:else if !anzahlungAuswahl}
					<p class="hint">Anzahlung auswählen, um den Warenkorb zu sehen.</p>
				{:else}
					<h3>Artikel der Anzahlung Nr. {anzahlungAuswahl.nr}</h3>
					<ul>
						{#each anzahlungAuswahl.positionen as position, index (index)}
							<li>
								<span>{position.artikel_name}</span>
								<span>{position.stueckzahl} ×</span>
								<span>{euro(position.einzelpreis)}</span>
								<span>{euro(position.ges_preis)}</span>
							</li>
						{/each}
					</ul>
					<strong class="summe">Summe: {euro(anzahlungAuswahl.summe)}</strong>
				{/if}
			</div>
		</div>
	{/if}
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={closeAnzahlungModal}>Abbrechen</button>
		<button
			type="button"
			class="primary"
			disabled={!anzahlungAuswahl}
			onclick={() => anzahlungAuswahl && anzahlungAufloesen(anzahlungAuswahl.nr)}
		>
			OK
		</button>
	</div>
</Modal>

<Modal open={gutscheinModal} title="Gutschein einlösen" onclose={() => (gutscheinModal = false)}>
	<div class="gutschein-form">
		<label for="gutschein-nr">Gutschein-Nr.:</label>
		<TextInput bind:value={gutscheinNr} inputmode="numeric" onenter={gutscheinSuchen} />
		<button type="button" class="secondary" onclick={gutscheinSuchen}>Suchen</button>
	</div>
	{#if gutscheinSuche}
		<dl class="gutschein-info">
			<dt>Restbetrag</dt>
			<dd>{euro(gutscheinSuche.restbetrag)}</dd>
			<dt>Ursprünglicher Betrag</dt>
			<dd>{euro(gutscheinSuche.restbetrag_anfang)}</dd>
			<dt>Gekauft am</dt>
			<dd>{new Date(gutscheinSuche.datum).toLocaleDateString('de-DE')}</dd>
		</dl>
		<div class="gutschein-form">
			<label for="gutschein-betrag">Einlösen:</label>
			<TextInput bind:value={gutscheinBetrag} inputmode="decimal" onenter={gutscheinUebernehmen} />
			<span>€</span>
		</div>
	{/if}
	{#if gutscheinFehler}
		<p class="gutschein-fehler">{gutscheinFehler}</p>
	{/if}
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={() => (gutscheinModal = false)}>
			Abbrechen
		</button>
		<button type="button" class="primary" onclick={gutscheinUebernehmen}>Einlösen</button>
	</div>
</Modal>

<Modal open={preisModal != null} title="Preis eingeben" onclose={closePreisModal}>
	<p class="hint">{preisModal?.artikel_name}</p>
	<div class="preis-zeile">
		<TextInput
			bind:value={preisEingabe}
			placeholder="Preis"
			inputmode="decimal"
			onenter={preisUebernehmen}
		/>
		<span>€</span>
	</div>
	<div class="modal-actions">
		<button type="button" class="secondary" onclick={closePreisModal}>Abbrechen</button>
		<button type="button" class="primary" onclick={preisUebernehmen}>Übernehmen</button>
	</div>
</Modal>

<style>
	main {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		flex: 1;
		box-sizing: border-box;
		min-height: 0;
		padding: 1rem;
		overflow: hidden;
	}

	h1 {
		margin: 0;
	}

	.layout {
		display: flex;
		flex: 1;
		gap: 1rem;
		min-height: 0;
	}

	.auswahl {
		display: flex;
		flex: 1 1 33%;
		flex-direction: column;
		gap: 1rem;
		min-height: 0;
		min-width: 22rem;
		overflow-y: auto;
		padding-right: 0.5rem;
	}

	.warenkorb {
		display: flex;
		flex: 1 1 66%;
		flex-direction: column;
		gap: 1rem;
		min-width: 0;
		min-height: 0;
	}

	section {
		box-sizing: border-box;
		padding: 0.75rem;
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		background-color: var(--surface);
	}

	.auswahl section {
		display: flex;
		flex-shrink: 0;
		flex-direction: column;
		gap: 0.6rem;
	}

	.section-toggle {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		width: 100%;
		padding: 0;
		border: none;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 1.05rem;
		font-weight: 700;
		text-align: left;
		cursor: pointer;
	}

	.section-toggle :global(svg:last-child) {
		margin-left: auto;
	}

	h3 {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin: 0;
		font-size: 1.05rem;
	}

	.feld {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.label {
		width: 4.5rem;
		font-size: 0.9rem;
	}

	.hint {
		margin: 0;
		font-size: 0.85rem;
		opacity: 0.8;
	}

	/* Phones: everything stacked, the page scrolls as a whole and no
	   section gets its own scrollbar. From tablet width on the cart scrolls
	   inside the page and the status row stays visible. */
	@media (max-width: 800px) {
		/* Rarely used sections first (collapsed), then search and cart together. */
		.section-preis {
			order: 1;
		}

		.section-rabatt {
			order: 2;
		}

		.section-anzahlung {
			order: 3;
		}

		.section-artikel {
			order: 4;
		}

		main {
			flex: none;
			overflow: visible;
		}

		.auswahl {
			flex: none;
			min-width: 0;
			overflow: visible;
		}

		.layout,
		.warenkorb,
		.summen {
			flex-direction: column;
		}

		.layout {
			flex: none;
			gap: 1rem;
		}

		.warenkorb {
			flex: none;
		}

		.warenkorb .liste,
		.positionen {
			flex: none;
			overflow: visible;
		}

		.summen {
			min-height: 0;
			height: auto;
		}

		.zahlung {
			height: auto;
		}

		.abschluss {
			margin-top: 0.25rem;
		}
	}

	/* The payment panel stays stacked in narrow windows. */
	@media (max-width: 1100px) {
		.summen {
			flex-direction: column;
		}
	}

	/* Articles that are not part of the sortiment appear grey. */
	.treffer-inhalt {
		display: contents;
	}

	.ausverkauft {
		color: #8a8a8a;
	}

	:global(button.active) .ausverkauft {
		color: #fff;
	}

	/* Long article names are clamped to two lines inside the search results. */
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

	.warenkorb .liste {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		padding: 0;
		overflow: hidden;
	}

	.kopf {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.6rem 0.75rem;
		border-bottom: 1px solid var(--border);
	}

	.titel {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-weight: 700;
	}

	.loeschen {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.35rem 0.7rem;
		border: none;
		border-radius: 0.375rem;
		background-color: var(--alert-error);
		color: #fff;
		font: inherit;
		cursor: pointer;
	}

	.loeschen:hover {
		filter: brightness(0.92);
	}

	.positionen {
		flex: 1;
		overflow-y: auto;
		padding-right: 0.5rem;
	}

	.leer {
		padding: 1rem;
		opacity: 0.7;
	}

	.summen {
		display: flex;
		gap: 1rem;
		min-height: 250px;
		flex-shrink: 0;
	}

	.kassieren-status {
		display: flex;
		flex-wrap: wrap;
		flex-shrink: 0;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.6rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 0.5rem;
		background-color: var(--surface);
	}

	.zahlen,
	.zahlung {
		flex: 1;
		min-width: 0;
	}

	.zahlen {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		padding: 0.6rem;
		border: 1px solid var(--text);
		border-radius: 0.5rem;
	}

	.zahlen div {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}

	.zahlen .mwst-zeile {
		padding: 0.1rem 0.35rem;
		border-radius: 0.25rem;
	}

	.zahlen .mwst-zeile.success {
		background-color: var(--alert-success);
		color: #fff;
	}

	.zahlen .mwst-zeile.info {
		background-color: var(--alert-info);
		color: #fff;
	}

	.zahlen .mwst-zeile.error {
		background-color: var(--alert-error);
		color: #fff;
	}

	.zahlen .rabatte {
		font-style: italic;
	}

	.zahlung {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.grid-buttons {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.5rem;
	}

	.grid-buttons button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		min-height: 3rem;
		padding: 0.4rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--surface);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.grid-buttons button:hover {
		background-color: var(--primary);
		color: #000;
	}

	.rabatt-buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.rabatt-buttons button,
	.individuell button {
		padding: 0.35rem 0.7rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--surface);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.rabatt-buttons button:hover:not(:disabled),
	.individuell button:hover:not(:disabled) {
		background-color: var(--primary);
		color: #000;
	}

	.rabatt-buttons button:disabled,
	.individuell button:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.individuell {
		display: grid;
		grid-template-columns: auto 5rem auto auto;
		align-items: center;
		gap: 0.4rem;
	}

	.individuell input {
		box-sizing: border-box;
		width: 100%;
		padding: 0.25rem 0.4rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background-color: var(--input-bg);
		color: var(--text);
		font: inherit;
	}

	.anzahlung-buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.anzahlung-buttons button {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.4rem 0.7rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--surface);
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.anzahlung-buttons button:hover:not(:disabled) {
		background-color: var(--primary);
		color: #000;
	}

	.anzahlung-buttons button:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.anzahlung-info {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.4rem 0.6rem;
		border-radius: 0.375rem;
		background-color: color-mix(in srgb, var(--alert-info) 15%, var(--surface));
		font-size: 0.9rem;
	}

	.anzahlung-info button {
		padding: 0.2rem 0.6rem;
		border: 1px solid var(--border);
		border-radius: 0.25rem;
		background: transparent;
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.anzahlung-auswahl {
		display: flex;
		flex-wrap: wrap;
		gap: 1rem;
		margin-top: 0.75rem;
	}

	.anzahlung-liste {
		flex: 1 1 18rem;
		max-height: 60vh;
		overflow-y: auto;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.anzahlung-warenkorb {
		display: flex;
		flex: 1 1 20rem;
		flex-direction: column;
		max-height: 60vh;
	}

	.anzahlung-warenkorb h3 {
		margin: 0 0 0.5rem;
		font-size: 1rem;
	}

	.anzahlung-warenkorb ul {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.anzahlung-warenkorb li {
		display: grid;
		grid-template-columns: 1fr auto auto auto;
		gap: 0.5rem;
		padding: 0.25rem 0;
		border-bottom: 1px solid var(--border);
		font-size: 0.9rem;
	}

	.anzahlung-warenkorb .summe {
		display: block;
		margin-top: 0.5rem;
		text-align: right;
	}

	.anzahlung-liste button {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		width: 100%;
		padding: 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		margin-bottom: 0.35rem;
		background: transparent;
		color: var(--text);
		font: inherit;
		cursor: pointer;
	}

	.anzahlung-liste button:hover {
		background-color: var(--primary);
		color: #000;
	}

	.anzahlung-liste button.aktiv {
		background-color: var(--selection);
		color: #fff;
	}

	.zur-zahlung {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		padding: 0.6rem;
		border: none;
		border-radius: 0.5rem;
		background-color: var(--selection);
		color: #fff;
		font: inherit;
		font-size: 1.1rem;
		cursor: pointer;
	}

	.zur-zahlung:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.zeile {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}

	/* Label and input stay together, also when the payment column is narrow. */
	.zeile.cash {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 0.35rem 0.5rem;
	}

	.zeile label {
		font-size: 0.9rem;
		font-weight: 600;
		white-space: nowrap;
	}

	.kunde-gibt {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		min-width: 0;
	}

	.passt {
		padding: 0.35rem 0.7rem;
		border: none;
		border-radius: 0.375rem;
		background-color: var(--primary);
		color: #000;
		font: inherit;
		white-space: nowrap;
		cursor: pointer;
	}

	.passt:hover:not(:disabled) {
		filter: brightness(0.92);
	}

	.passt:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.zeile input.gross {
		flex: 1 1 6rem;
		min-width: 6rem;
		padding: 0.35rem 0.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--input-bg);
		color: var(--text);
		font-size: 1.2rem;
		font-weight: 700;
		text-align: right;
	}

	.gutschein {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.4rem 0.8rem;
		border: none;
		border-radius: 999px;
		background-color: var(--alert-fatal);
		color: #fff;
		font: inherit;
		cursor: pointer;
	}

	.gutschein:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.abschluss {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		margin-top: auto;
		padding: 0.6rem;
		border: none;
		border-radius: 0.5rem;
		background-color: var(--green);
		color: #000;
		font: inherit;
		font-size: 1.1rem;
		font-weight: 700;
		cursor: pointer;
	}

	.abschluss:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.gutschein-form {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-top: 0.6rem;
	}

	.gutschein-info {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.25rem 1rem;
		margin: 0.75rem 0 0;
	}

	.gutschein-info dd {
		margin: 0;
		text-align: right;
	}

	.gutschein-fehler {
		margin: 0.5rem 0 0;
		color: var(--alert-error);
	}

	.preis-zeile {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-top: 0.75rem;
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
		opacity: 0.4;
		cursor: default;
	}

	.modal-actions .secondary {
		background-color: var(--border);
		color: var(--text);
	}
</style>
