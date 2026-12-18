<script lang="ts">
	/**
	 * Flips between light and dark and saves it. A plain form post without JavaScript; with it, the page
	 * changes at once and the choice is saved in the background.
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { call } from '$lib/api';
	let { theme }: { theme: 'system' | 'light' | 'dark' } = $props();
	let dark = $state(theme === 'dark');
	onMount(() => {
		dark = document.documentElement.getAttribute('data-theme') === 'dark';
	});
	async function flip(e: SubmitEvent) {
		e.preventDefault();
		dark = !dark;
		const next = dark ? 'dark' : 'light';
		document.documentElement.setAttribute('data-theme', next);
		document.documentElement.setAttribute('data-theme-pref', next);
		try {
			await call('PATCH', '/api/v1/me/preferences', { theme: next });
		} catch {
			/* The page still changed; the choice is saved next time. */
		}
	}
</script>

<form class="theme-switch" method="POST" action="/settings?/theme" onsubmit={flip}>
	<input type="hidden" name="theme" value={dark ? 'light' : 'dark'} />
	<input type="hidden" name="next" value={page.url.pathname + page.url.search} />
	<button type="submit" aria-pressed={dark} aria-label="Dark mode">
		{#if dark}
			<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
			<span>Light mode</span>
		{:else}
			<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 14a8 8 0 1 1-10-10 7 7 0 0 0 10 10z" /></svg>
			<span>Dark mode</span>
		{/if}
	</button>
</form>

<style>
	button { width: 100%; display: flex; align-items: center; gap: 10px; min-height: 2.75rem; padding: 0 14px; border-radius: 12px; border: 1px solid var(--sline); background: var(--sfill); color: var(--sbrand); font: 600 1rem var(--font); cursor: pointer; }
	button:hover { background: var(--scard); }
</style>
