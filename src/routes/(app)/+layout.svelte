<script lang="ts">
	import { page } from '$app/state';
	import Wordmark from '$lib/components/Wordmark.svelte';
	import ThemeSwitch from '$lib/components/ThemeSwitch.svelte';
	import { visibleNav } from '$lib/nav';
	let { data, children } = $props();
	let nav = $derived(visibleNav(data.me.perms));
	let menuOpen = $state(false);
	const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
	function current(href: string) {
		const p = page.url.pathname;
		return href === '/' ? p === '/' : p === href || p.startsWith(href + '/');
	}
</script>

<a class="skip" href="#main">Skip to content</a>
<div class="shell">
	<aside class:open={menuOpen}>
		<div class="card-nav">
			<div class="top">
				<a href="/" class="home" aria-label="MannaScript home"><Wordmark light size={32} subtitle={data.church.name} /></a>
				<button class="menu" type="button" aria-expanded={menuOpen} aria-controls="mainnav" onclick={() => (menuOpen = !menuOpen)}>
					<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
					Menu
				</button>
			</div>
			<nav id="mainnav" aria-label="Main">
				{#each nav as item}
					<a href={item.href} aria-current={current(item.href) ? 'page' : undefined} onclick={() => (menuOpen = false)}>{item.label}</a>
				{/each}
			</nav>
			<div class="foot">
				<ThemeSwitch theme={data.me.theme} />
				<div class="me">
					<div class="ini" aria-hidden="true">{initials(data.me.name)}</div>
					<div class="who">
						<a class="nm" href="/settings">{data.me.name}</a>
						<div class="rl">{data.me.roleNames.join(', ') || 'No role'}</div>
						<form method="POST" action="/sign-out"><button class="out" type="submit">Sign out</button></form>
					</div>
				</div>
			</div>
		</div>
	</aside>
	<main id="main" tabindex="-1">
		{@render children()}
	</main>
</div>

<style>
	.skip { position: absolute; left: -999px; top: 8px; background: var(--sf); color: var(--tx); padding: 8px 12px; z-index: 10; border-radius: 8px; }
	.skip:focus { left: 8px; }
	.shell { min-height: 100vh; display: flex; }
	aside { flex: 0 0 16.5rem; padding: 1rem; position: sticky; top: 0; height: 100vh; display: flex; }
	.card-nav { flex: 1; background: var(--sd); border-radius: 1.375rem; padding: 1.375rem .875rem; display: flex; flex-direction: column; gap: 1.375rem; box-shadow: var(--spop); overflow-y: auto; }
	.top { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 0 .5rem; }
	.home { text-decoration: none; min-width: 0; }
	.menu { display: none; align-items: center; gap: 8px; min-height: 2.75rem; padding: 0 14px; border-radius: 12px; border: 1px solid var(--sline); background: var(--sfill); color: var(--sbrand); font: 700 1rem var(--font); cursor: pointer; }
	nav { display: flex; flex-direction: column; gap: 4px; }
	nav a { display: flex; align-items: center; padding: .6875rem .875rem; border-radius: 12px; color: var(--stx); text-decoration: none; font-weight: 600; font-size: 1.0625rem; }
	nav a:hover { background: var(--sfill); color: var(--sbrand); }
	nav a[aria-current='page'] { background: var(--sab); color: var(--sat); box-shadow: var(--lift); }
	nav a:focus-visible { outline-color: var(--sbrand); }
	.foot { margin-top: auto; display: flex; flex-direction: column; gap: 10px; }
	.me { background: var(--scard); border-radius: 14px; padding: 12px; display: flex; align-items: flex-start; gap: 10px; }
	.ini { width: 2.375rem; height: 2.375rem; border-radius: 50%; background: var(--sbrand); color: var(--sd); display: flex; align-items: center; justify-content: center; font-weight: 800; flex: none; }
	.who { flex: 1; min-width: 0; line-height: 1.3; }
	.nm { display: block; color: var(--sbrand); font-size: .9375rem; font-weight: 700; text-decoration: none; overflow-wrap: anywhere; }
	.rl { font-size: .875rem; color: var(--stx); margin-top: 2px; overflow-wrap: anywhere; }
	.out { margin-top: 6px; background: none; border: 0; padding: 0; color: var(--stx); font: 600 .9375rem var(--font); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
	.out:hover, .nm:hover { color: var(--sbrand); }
	.out:focus-visible, .nm:focus-visible { outline-color: var(--sbrand); }
	main { flex: 1 1 auto; min-width: 0; padding: 1.875rem 2.25rem 3.75rem 1.25rem; display: flex; flex-direction: column; gap: 1.375rem; outline: none; }
	@media (max-width: 900px) {
		.shell { flex-direction: column; }
		aside { flex: none; height: auto; position: static; padding: .75rem; }
		.card-nav { padding: .75rem; gap: .75rem; }
		.menu { display: inline-flex; }
		nav, .foot { display: none; }
		aside.open nav, aside.open .foot { display: flex; }
		main { padding: 1.25rem 1rem 2rem; }
	}
	@media print {
		aside { display: none; }
		main { padding: 0; }
	}
</style>
