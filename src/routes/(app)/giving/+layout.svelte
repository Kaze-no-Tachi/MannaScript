<script lang="ts">
	import { page } from '$app/state';
	let { data, children } = $props();
	let tabs = $derived(
		(
			[
				['/giving', 'Giving units', data.givingTabs.units],
				['/giving/offerings', 'Offerings', data.givingTabs.offerings],
				['/giving/faith-promise', 'Faith promise', data.givingTabs.faithPromise],
				['/giving/statements', 'Statements', data.givingTabs.statements],
				['/giving/funds', 'Funds', data.givingTabs.funds],
				['/giving/deposits', 'Deposits', data.givingTabs.offerings]
			] as [string, string, boolean][]
		).filter((t) => t[2])
	);
	function current(href: string) {
		const p = page.url.pathname;
		if (href === '/giving') return p === '/giving' || (/^\/giving\/[^/]+$/.test(p) && !['/giving/offerings', '/giving/funds', '/giving/statements', '/giving/faith-promise', '/giving/deposits'].some((t) => p.startsWith(t)));
		return p === href || p.startsWith(href + '/');
	}
</script>

{#if tabs.length > 1}
	<nav aria-label="Giving" class="row" style="gap: 8px">
		{#each tabs as [href, label]}<a class="pill" {href} aria-current={current(href) ? 'true' : undefined}>{label}</a>{/each}
	</nav>
{/if}
{@render children()}
