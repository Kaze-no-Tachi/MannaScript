<script lang="ts">
	/**
	 * A menu group's landing page: each of its pages with one line, so the top level is never a dead end.
	 * Planned features (Soon) are listed after them in their own "Coming soon" section.
	 */
	import Icon from './Icon.svelte';
	import SoonPill from './SoonPill.svelte';
	import type { NavGroup, NavLink } from '#lib/nav';
	let { group }: { group: NavGroup } = $props();
	let real = $derived(group.links.filter((l) => !l.soon));
	let later = $derived(group.links.filter((l) => l.soon));
</script>

{#snippet cards(links: NavLink[])}
	<ul class="landing">
		{#each links as l (l.href)}
			<li>
				<a class="card" class:soon={l.soon} href={l.href} aria-label={l.soon ? `${l.label}, coming soon. ${l.blurb}` : undefined}>
					<span class="tile-icon tint-nv"><Icon name={l.icon} /></span>
					<span><span class="t">{l.label}{#if l.soon}<SoonPill />{/if}</span><span class="b">{l.blurb}</span></span>
				</a>
			</li>
		{/each}
	</ul>
{/snippet}

<svelte:head><title>{group.label} · MannaScript</title></svelte:head>
<div class="page-head"><h1>{group.label}</h1><p>{group.blurb}</p></div>
{#if real.length}{@render cards(real)}{/if}
{#if later.length}
	<section aria-labelledby="soon-h">
		<h2 id="soon-h" class="soon-h">Coming soon</h2>
		{@render cards(later)}
	</section>
{/if}

<style>
	.landing { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(20rem, 100%), 1fr)); gap: 1rem; }
	.landing a { display: flex; gap: .875rem; align-items: flex-start; text-decoration: none; color: var(--tx); height: 100%; }
	.landing a:hover .t { text-decoration: underline; }
	.t { display: flex; align-items: center; gap: .5rem; font-weight: 800; font-size: 1.125rem; color: var(--lk); }
	.soon .t { color: var(--mu); }
	.b { display: block; color: var(--mu); margin-top: .125rem; }
	.soon-h { font-size: 1.125rem; margin: .5rem 0 .75rem; color: var(--mu); }
</style>
