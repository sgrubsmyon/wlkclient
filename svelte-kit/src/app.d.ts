// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		/** The per-device data of this client device (`TERMINAL_*` values). */
		interface Terminal {
			terminal_id: number;
			name: string;
			dsfinvk_terminal_id: string | null;
			brand: string | null;
			modell: string | null;
			seriennr: string | null;
			sw_brand: string;
			sw_version: string;
			/** No TERMINAL_ID: the device may not use TSE features. */
			restricted: boolean;
		}
		// interface Error {}
		interface Locals {
			user?: {
				user_id: number;
				username: string;
				role: string;
				active: boolean;
				full_name?: string | null;
				pref_theme?: string | null;
				fontscale?: number;
				sidebar_collapsed?: boolean;
			};
			/** This browser's device token (also sent to the API as `X-Terminal-Token`). */
			terminalToken: string;
			/** Unset while the device is not approved by an admin. */
			terminal?: Terminal;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
