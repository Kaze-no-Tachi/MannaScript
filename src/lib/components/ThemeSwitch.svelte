<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	/**
	 * Flips between light and dark and saves it. A plain form post without JavaScript; with it, the page
	 * changes at once and the choice is saved in the background.
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { call } from '#lib/api';
	let { theme }: { theme: 'system' | 'light' | 'dark' } = $props();
	// Follows the saved choice; flipping it here overrides it until the next one comes in.
	let dark = $derived(theme === 'dark');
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

<form class="theme-switch" method="POST" action="/settings/account?/theme" onsubmit={flip}>
	<input type="hidden" name="theme" value={dark ? 'light' : 'dark'} />
	<input type="hidden" name="next" value={page.url.pathname + page.url.search} />
	<button type="submit" aria-pressed={dark} aria-label="Dark mode">
		{#if dark}
			<Icon name="sun" size={18} />
			<span>Light mode</span>
		{:else}
			<Icon name="moon" size={18} />
			<span>Dark mode</span>
		{/if}
	</button>
</form>

<style>
	button { width: 100%; display: flex; align-items: center; gap: 10px; min-height: 2.75rem; padding: 0 14px; border-radius: 12px; border: 1px solid var(--sline); background: var(--sfill); color: var(--sbrand); font: 600 1rem var(--font); cursor: pointer; }
	button:hover { background: var(--scard); }
</style>
