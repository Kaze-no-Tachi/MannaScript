<script lang="ts">
	/** A menu group's landing page: each of its pages with one line, so the top level is never a dead end. */
	import Icon from './Icon.svelte';
	import type { NavGroup } from '$lib/nav';
	let { group }: { group: NavGroup } = $props();
</script>

<svelte:head><title>{group.label} · MannaScript</title></svelte:head>
<div class="page-head"><h1>{group.label}</h1><p>{group.blurb}</p></div>
<ul class="landing">
	{#each group.links as l (l.href)}
		<li>
			<a class="card" href={l.href}>
				<span class="tile-icon tint-nv"><Icon name={l.icon} /></span>
				<span><span class="t">{l.label}</span><span class="b">{l.blurb}</span></span>
			</a>
		</li>
	{/each}
</ul>

<style>
	.landing { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(20rem, 100%), 1fr)); gap: 1rem; }
	.landing a { display: flex; gap: .875rem; align-items: flex-start; text-decoration: none; color: var(--tx); height: 100%; }
	.landing a:hover .t { text-decoration: underline; }
	.t { display: block; font-weight: 800; font-size: 1.125rem; color: var(--lk); }
	.b { display: block; color: var(--mu); margin-top: .125rem; }
</style>
