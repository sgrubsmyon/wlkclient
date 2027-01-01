<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import CardSim from '@lucide/svelte/icons/card-sim';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Computer from '@lucide/svelte/icons/computer';
	import Euro from '@lucide/svelte/icons/euro';
	import Grid3x3 from '@lucide/svelte/icons/grid-3x3';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Moon from '@lucide/svelte/icons/moon';
	import Package from '@lucide/svelte/icons/package';
	import ScrollText from '@lucide/svelte/icons/scroll-text';
	import Sun from '@lucide/svelte/icons/sun';
	import TableOfContents from '@lucide/svelte/icons/table-of-contents';
	import Tag from '@lucide/svelte/icons/tag';
	import Upload from '@lucide/svelte/icons/upload';
	import Users from '@lucide/svelte/icons/users';
	import ZoomIn from '@lucide/svelte/icons/zoom-in';
	import ZoomOut from '@lucide/svelte/icons/zoom-out';
	import type { Component } from 'svelte';
	import { onMount } from 'svelte';
	import { api } from '#lib/api.js';
	import { FONTSCALE_MAX, FONTSCALE_MIN } from '#lib/theme.js';

	let {
		user,
		collapsed = false,
		fontscale = 1,
		restricted = false,
		oncollapse,
		onfontscale
	}: {
		user: NonNullable<App.Locals['user']>;
		collapsed?: boolean;
		fontscale?: number;
		restricted?: boolean;
		oncollapse?: (collapsed: boolean) => void;
		onfontscale?: (fontscale: number) => void;
	} = $props();

	type Entry = {
		href: string;
		label: string;
		icon: Component<{ size?: number }>;
		admin?: boolean;
		tone?: 'green' | 'yellow' | 'purple';
	};

	// Sidebar order: theme, profile, logout, day-to-day pages, admin pages.
	const entries: (Entry | 'logout')[] = [
		'logout',
		{ href: '/kassieren', label: 'Kassieren', icon: Euro, tone: 'green' },
		{ href: '/verkaeufe', label: 'Verkäufe', icon: TableOfContents, tone: 'yellow' },
		{ href: '/abrechnungen', label: 'Abrechnungen', icon: Grid3x3, tone: 'purple' },
		{ href: '/artikel', label: 'Artikel', icon: Tag },
		{ href: '/artikel/preisimport', label: 'Preisimport', icon: Upload, admin: true },
		{ href: '/kassenstand', label: 'Kassenstand', icon: ScrollText },
		{ href: '/bestellen', label: 'Bestellen', icon: Package },
		{ href: '/benutzer', label: 'Benutzer', icon: Users, admin: true },
		{ href: '/terminaldaten', label: 'Terminaldaten', icon: Computer, admin: true },
		{ href: '/tse/status', label: 'TSE', icon: CardSim }
	];

	// A device without terminal data may not use the TSE pages.
	const tsePages = ['/kassieren', '/abrechnungen', '/tse'];

	const visible = $derived(
		entries.filter(
			(entry) =>
				entry === 'logout' ||
				((!entry.admin || user.role === 'admin') &&
					(!restricted || !tsePages.some((prefix) => entry.href.startsWith(prefix))))
		)
	);

	const initial = $derived(Array.from(user.username)[0]?.toUpperCase() ?? '?');
	const color = $derived(avatarColor(user.username));
	let dark = $state(false);

	onMount(() => {
		dark = document.body.dataset.theme === 'dark';
	});

	function toggleCollapsed() {
		oncollapse?.(!collapsed);
	}

	function avatarColor(name: string) {
		let hue = 0;
		for (const char of name) hue = (hue * 31 + (char.codePointAt(0) ?? 0)) % 360;
		return `hsl(${hue} 60% 45%)`;
	}

	function toggleTheme() {
		dark = !dark;
		const theme = dark ? 'dark' : 'light';
		document.body.dataset.theme = theme;
		document.cookie = `theme=${theme}; path=/; max-age=31536000; samesite=lax`;
		try {
			localStorage.setItem('theme', theme);
		} catch {
			// ignore unavailable storage
		}
		// Remember the preference on the user account; a failure must not block the UI.
		void api('auth/me', {
			method: 'PATCH',
			body: JSON.stringify({ pref_theme: theme })
		}).catch(() => {});
	}
</script>

<nav class:collapsed>
	<button
		type="button"
		class="toggle"
		title={collapsed ? 'Ausklappen' : 'Einklappen'}
		onclick={toggleCollapsed}
	>
		{#if collapsed}<ChevronRight size={24} />{:else}<ChevronLeft size={24} />{/if}
	</button>

	<button type="button" title="Theme wechseln" onclick={toggleTheme}>
		{#if dark}<Sun size={24} />{:else}<Moon size={24} />{/if}
		<span class="label">{dark ? 'Hell' : 'Dunkel'}</span>
	</button>

	<div class="zoom">
		<button
			type="button"
			title="Schrift kleiner"
			disabled={fontscale <= FONTSCALE_MIN}
			onclick={() => onfontscale?.(fontscale - 0.1)}
		>
			<ZoomOut size={24} />
		</button>
		<button
			type="button"
			title="Schrift größer"
			disabled={fontscale >= FONTSCALE_MAX}
			onclick={() => onfontscale?.(fontscale + 0.1)}
		>
			<ZoomIn size={24} />
		</button>
	</div>

	<a class="profile" href={resolve('/me')} title={`Eingeloggt als ${user.username}`}>
		<span class="avatar" style:background-color={color}>{initial}</span>
		<span class="label username">{user.username}</span>
	</a>

	{#each visible as entry, index (index)}
		{#if entry === 'logout'}
			<form method="POST" action="/logout">
				<button type="submit" title="Abmelden">
					<LogOut size={24} />
					<span class="label">Ausloggen</span>
				</button>
			</form>
		{:else}
			{@const Icon = entry.icon}
			<a
				class="icon-link"
				class:active={page.url.pathname.startsWith(entry.href)}
				data-tone={entry.tone}
				href={resolve(entry.href as '/kassieren')}
				title={entry.label}
			>
				<Icon size={24} />
				<span class="label">{entry.label}</span>
			</a>
		{/if}
	{/each}
</nav>

<style>
	nav {
		position: sticky;
		top: 0;
		z-index: 100;
		flex: none;
		box-sizing: border-box;
		height: 100vh;
		width: max-content;
		max-width: 13.75rem;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 5px;
		padding: 5px;
		overflow-x: hidden;
		overflow-y: auto;
		background-color: var(--sidebar-bg);
	}

	nav.collapsed {
		box-sizing: border-box;
		width: 60px;
	}

	nav.collapsed button,
	nav.collapsed .icon-link,
	nav.collapsed .profile {
		justify-content: center;
		padding: 0;
	}

	nav.collapsed .profile {
		width: 50px;
	}

	/* Small screens: horizontal bar at the bottom, swipe to scroll. */
	@media (max-width: 800px) {
		nav,
		nav.collapsed {
			position: fixed;
			inset: auto 0 0 0;
			box-sizing: border-box;
			width: 100%;
			max-width: none;
			height: 60px;
			flex-direction: row;
			align-items: center;
			padding: 5px;
			overflow-x: auto;
			overflow-y: hidden;
			overscroll-behavior-x: contain;
		}

		nav .toggle {
			display: none;
		}

		nav .label {
			display: none;
		}

		nav button,
		nav .profile,
		nav .icon-link,
		nav .zoom,
		nav form {
			flex-shrink: 0;
		}

		nav .zoom button {
			flex: none;
		}

		nav .profile {
			width: 50px;
			justify-content: center;
			padding: 0;
		}

		nav button,
		nav .icon-link {
			justify-content: center;
			padding: 0;
			width: 50px;
			min-height: 50px;
			height: 50px;
		}

		nav form {
			width: 50px;
		}
	}

	button,
	.profile,
	.icon-link {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		min-height: 3.125rem;
		padding: 0 0.8rem;
		border: none;
		border-radius: 20px;
		background-color: var(--sidebar-button);
		color: var(--sidebar-fg, #ccc);
		font: inherit;
		text-decoration: none;
		cursor: pointer;
		white-space: nowrap;
		transition: background-color 0.15s;
	}

	button:hover,
	.profile:hover,
	.icon-link:hover {
		filter: brightness(0.92);
	}

	/* Main day-to-day pages stand out with their own colours, in both themes. */
	.icon-link[data-tone='green'] {
		background-color: #c8e6c9;
		color: #1b5e20;
	}

	.icon-link[data-tone='yellow'] {
		background-color: #fff3c4;
		color: #7a5b00;
	}

	.icon-link[data-tone='purple'] {
		background-color: #e1bee7;
		color: #4a148c;
	}

	.icon-link.active {
		background-color: var(--primary);
		color: #000;
	}

	.toggle {
		min-height: 40px;
		justify-content: center;
		padding: 0;
		background-color: transparent;
		color: var(--sidebar-fg, #ccc);
	}

	.zoom {
		display: flex;
		gap: 5px;
	}

	.zoom button {
		flex: 1;
		justify-content: center;
		padding: 0;
	}

	.zoom button:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.zoom button:disabled:hover {
		filter: none;
	}

	.profile {
		min-height: 3.125rem;
		padding: 0 0.8rem;
	}

	.avatar {
		display: grid;
		flex-shrink: 0;
		place-items: center;
		width: 2.375rem;
		height: 2.375rem;
		border-radius: 50%;
		color: #fff;
		font-size: 1.15rem;
		font-weight: 600;
	}

	.username {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	nav.collapsed .label {
		display: none;
	}

	form {
		margin: 0;
	}

	form button {
		width: 100%;
	}
</style>
