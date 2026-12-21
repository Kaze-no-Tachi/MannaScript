<script lang="ts">
	/** Settings: a page's own heading comes from the menu, with a way back to the Settings list. */
	import { page } from '$app/state';
	import { visibleGroup } from '#lib/nav';
	let { data, children } = $props();
	let group = $derived(visibleGroup(data.me.perms, '/settings'));
	// Only the page itself: a page under it (one user's page) has its own heading and way back.
	let here = $derived(group?.links.find((l) => page.url.pathname === l.href) ?? null);
</script>

{#if here}
	<a class="back" href="/settings">Settings</a>
	<div class="page-head"><h1>{here.label}</h1><p>{here.blurb}</p></div>
{/if}
{@render children()}
