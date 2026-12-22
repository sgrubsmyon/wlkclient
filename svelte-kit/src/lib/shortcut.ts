/** Matches a keydown against a config shortcut like "ctrl+b" or "f3". */
export function matchesShortcut(event: KeyboardEvent, shortcut: string) {
	const parts = shortcut.toLowerCase().split('+');
	const key = parts.pop();
	return (
		event.ctrlKey === parts.includes('ctrl') &&
		!event.altKey &&
		!event.shiftKey &&
		!event.metaKey &&
		event.key.toLowerCase() === key
	);
}
