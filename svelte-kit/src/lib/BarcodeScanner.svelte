<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import Camera from '@lucide/svelte/icons/camera';
	import X from '@lucide/svelte/icons/x';

	// The Shape Detection API is not part of the DOM typings yet.
	type Detector = { detect: (quelle: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
	type DetectorApi = { new (): Detector; getSupportedFormats: () => Promise<string[]> };

	let { onbarcode }: { onbarcode: (barcode: string) => Promise<boolean> } = $props();

	let unterstuetzt = $state(false);
	let unsicher = $state(false);
	let offen = $state(false);
	let fehler = $state<string | null>(null);
	let hinweis = $state<string | null>(null);
	let erfolg = $state(false);
	let video = $state<HTMLVideoElement>();

	let strom: MediaStream | undefined;
	let erfolgsTimer: ReturnType<typeof setTimeout> | undefined;

	function detectorApi() {
		return (window as unknown as { BarcodeDetector?: DetectorApi }).BarcodeDetector;
	}

	/** Native detector, else the zxing-wasm ponyfill; loaded on the first scan. */
	async function ladeDetector(): Promise<DetectorApi> {
		const api = detectorApi();
		if (api && (await api.getSupportedFormats().catch(() => [])).length) return api;
		const ponyfill = await import('barcode-detector/ponyfill');
		return ponyfill.BarcodeDetector as unknown as DetectorApi;
	}

	onMount(async () => {
		// `getUserMedia` exists only in a secure context (https or localhost).
		if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
			unsicher = !window.isSecureContext;
			return;
		}
		// Offer the button only where a camera is attached; the decoder (native or
		// wasm) is loaded on the first scan, so the page load itself stays light.
		const geraete = await navigator.mediaDevices.enumerateDevices().catch(() => null);
		unterstuetzt = geraete?.some((geraet) => geraet.kind === 'videoinput') ?? true;
	});

	onDestroy(schliessen);

	async function starten() {
		offen = true;
		fehler = null;
		hinweis = null;
		try {
			strom = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
		} catch {
			fehler = 'Kamera nicht verfügbar. Bitte den Zugriff erlauben.';
			return;
		}
		if (!offen || !video) {
			schliessen();
			return;
		}
		video.srcObject = strom;
		await video.play().catch(() => {});
		void scannen();
	}

	/** Runs until the scanner is closed; each new barcode is handled once. */
	async function scannen() {
		let api: DetectorApi;
		try {
			api = await ladeDetector();
		} catch {
			fehler = 'Die Barcode-Erkennung konnte nicht geladen werden.';
			return;
		}
		const detector = new api();
		let letzter: string | null = null;
		while (offen) {
			await new Promise((fertig) => setTimeout(fertig, 200));
			if (!offen || !video || video.readyState < 2) continue;
			let codes: { rawValue: string }[];
			try {
				codes = await detector.detect(video);
			} catch {
				continue;
			}
			const code = codes[0]?.rawValue?.trim();
			// Leaving the frame allows scanning the same article twice.
			if (!code) letzter = null;
			if (!code || code === letzter) continue;
			letzter = code;
			await verarbeiten(code);
		}
	}

	async function verarbeiten(code: string) {
		try {
			if (await onbarcode(code)) {
				hinweis = null;
				erfolg = true;
				clearTimeout(erfolgsTimer);
				erfolgsTimer = setTimeout(() => (erfolg = false), 600);
				piepen();
				navigator.vibrate?.(100);
			} else {
				hinweis = `Kein Artikel zu ${code}`;
			}
		} catch (caught) {
			hinweis = caught instanceof Error ? caught.message : String(caught);
		}
	}

	function piepen() {
		try {
			const context = new AudioContext();
			const ton = context.createOscillator();
			const lautstaerke = context.createGain();
			ton.frequency.value = 1200;
			lautstaerke.gain.value = 0.08;
			ton.connect(lautstaerke).connect(context.destination);
			ton.start();
			ton.stop(context.currentTime + 0.1);
			ton.onended = () => void context.close();
		} catch {
			// no audio output: the visual and haptic feedback still works
		}
	}

	export function schliessen() {
		offen = false;
		clearTimeout(erfolgsTimer);
		strom?.getTracks().forEach((spur) => spur.stop());
		strom = undefined;
	}
</script>

<svelte:window onkeydown={(event) => offen && event.key === 'Escape' && schliessen()} />

{#if unterstuetzt}
	<button type="button" class="scan" title="Barcode mit Kamera scannen" onclick={starten}>
		<Camera size={20} />
	</button>
{:else if unsicher}
	<button
		type="button"
		class="scan"
		disabled
		title="Kamera-Scan benötigt HTTPS (oder localhost)."
		aria-label="Kamera-Scan benötigt HTTPS (oder localhost)."
	>
		<Camera size={20} />
	</button>
{/if}

{#if offen}
	<div class="scanner" class:erfolg role="dialog" aria-label="Barcode scannen">
		<video bind:this={video} autoplay playsinline muted></video>
		<div class="rahmen"></div>
		<p class="status">
			{#if erfolg}
				Artikel hinzugefügt
			{:else if fehler}
				{fehler}
			{:else if hinweis}
				{hinweis}
			{:else}
				Barcode in den Rahmen halten…
			{/if}
		</p>
		<button type="button" class="zu" title="Scannen beenden" onclick={schliessen}>
			<X size={24} />
		</button>
	</div>
{/if}

<style>
	.scan {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		width: 2.5rem;
		height: 2.5rem;
		border: 1px solid var(--border);
		border-radius: 0.375rem;
		background-color: var(--surface);
		color: var(--text);
		cursor: pointer;
	}

	.scan:hover:not(:disabled) {
		background-color: var(--primary);
		color: #000;
	}

	.scan:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.scanner {
		position: fixed;
		inset: 0;
		z-index: 1000;
		display: grid;
		place-items: center;
		background-color: #000;
	}

	.scanner video {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.rahmen {
		position: absolute;
		inset: 38% 6%;
		border: 3px solid rgb(255 255 255 / 0.7);
		border-radius: 0.75rem;
		pointer-events: none;
		transition: border-color 0.15s;
	}

	.erfolg .rahmen {
		border-color: var(--green);
		box-shadow: 0 0 0 4px color-mix(in srgb, var(--green) 50%, transparent);
	}

	.status {
		position: absolute;
		right: 1rem;
		bottom: 2rem;
		left: 1rem;
		margin: 0;
		color: #fff;
		font-size: 1.1rem;
		font-weight: 700;
		text-align: center;
		text-shadow: 0 1px 3px rgb(0 0 0 / 0.8);
	}

	.zu {
		position: absolute;
		top: 1rem;
		right: 1rem;
		display: grid;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		border: none;
		border-radius: 50%;
		background-color: rgb(0 0 0 / 0.5);
		color: #fff;
		cursor: pointer;
	}
</style>
