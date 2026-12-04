/** Download an export through the authenticated `/api` proxy. */
export type FehlenderArtikel = { artikel_nr: string; artikel_name: string };

export async function downloadExport(
	path: string,
	fallbackName = 'export.ods'
): Promise<{ dateiname: string; fehlende: FehlenderArtikel[] }> {
	const response = await fetch(`/api/${path.replace(/^\//, '')}`);
	if (!response.ok) throw new Error(`Export fehlgeschlagen (${response.status})`);
	const url = URL.createObjectURL(await response.blob());
	const name =
		response.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/)?.[1] ??
		fallbackName;
	const missing = response.headers.get('x-missing-articles');
	const fehlende: FehlenderArtikel[] = missing ? JSON.parse(decodeURIComponent(missing)) : [];
	const link = document.createElement('a');
	link.href = url;
	link.download = name;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
	return { dateiname: name, fehlende };
}
