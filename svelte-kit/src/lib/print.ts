import config from '#lib/config.json';

/**
 * Send one receipt to the local print agent. The bytes come from the API, so
 * the agent stays a dumb pipe and all receipt layout remains on the server.
 */
export async function printReceipt(rechnungsNr: number): Promise<void> {
	const receipt = await fetch(`/api/verkauf/${rechnungsNr}/escpos`, {
		headers: { accept: 'application/octet-stream' }
	});
	if (!receipt.ok) throw new Error(`Bon konnte nicht geladen werden (${receipt.status}).`);
	const bytes = await receipt.arrayBuffer();

	let response: Response;
	try {
		response = await fetch(`${config.printAgentUrl}/print`, {
			method: 'POST',
			headers: { 'content-type': 'application/octet-stream' },
			body: bytes,
			signal: AbortSignal.timeout(5000)
		});
	} catch {
		throw new Error(
			'Druck-Agent nicht erreichbar. Läuft der lokale Druckdienst auf diesem Rechner?'
		);
	}
	if (!response.ok) {
		let message = `Druck fehlgeschlagen (${response.status}).`;
		try {
			const body = await response.json();
			if (body?.detail) message = `Druck fehlgeschlagen: ${body.detail}`;
		} catch {
			// keep the status-based message
		}
		throw new Error(message);
	}
}
