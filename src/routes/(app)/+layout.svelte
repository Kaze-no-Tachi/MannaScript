<script lang="ts">
	import { page } from '$app/state';
	import Wordmark from '$lib/components/Wordmark.svelte';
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
		<div class="top">
			<a href="/" class="home" aria-label="MannaScript home"><Wordmark subtitle={data.church.name} /></a>
			<button class="menu btn small" aria-expanded={menuOpen} aria-controls="mainnav" onclick={() => (menuOpen = !menuOpen)}>Menu</button>
		</div>
		<nav id="mainnav" aria-label="Main">
			{#each nav as item}
				<a href={item.href} aria-current={current(item.href) ? 'page' : undefined} onclick={() => (menuOpen = false)}>{item.label}</a>
			{/each}
		</nav>
		<div class="me">
			<div class="av" style="background:#EEF0F3;color:#3A4350" aria-hidden="true">{initials(data.me.name)}</div>
			<div class="who">
				<div class="nm">{data.me.name}</div>
				<div class="rl">{data.me.roleNames.join(', ') || 'No role'}{data.me.twoFactorEnabled ? ' · 2FA on' : ''}</div>
			</div>
			<form method="POST" action="/sign-out"><button class="linkbtn small" type="submit">Sign out</button></form>
		</div>
	</aside>
	<main id="main" tabindex="-1">
		{@render children()}
	</main>
</div>

<style>
	.skip { position: absolute; left: -999px; top: 8px; background: #fff; padding: 8px 12px; z-index: 10; }
	.skip:focus { left: 8px; }
	.shell { min-height: 100vh; display: flex; flex-wrap: wrap; }
	aside { flex: 1 1 220px; max-width: 260px; background: #fff; border-right: 1px solid var(--ms-line); padding: 20px 14px; display: flex; flex-direction: column; gap: 22px; position: sticky; top: 0; height: 100vh; }
	.top { display: flex; justify-content: space-between; align-items: center; padding: 4px 8px; }
	.home { text-decoration: none; }
	.menu { display: none; }
	nav { display: flex; flex-direction: column; gap: 2px; }
	nav a { display: flex; align-items: center; padding: 9px 12px; border-radius: 8px; color: var(--ms-neutral); text-decoration: none; font-size: .875rem; font-weight: 500; }
	nav a:hover { background: #EEF2F7; color: var(--ms-slate); }
	nav a[aria-current='page'] { background: var(--ms-accent-tint); color: var(--ms-ink-blue); font-weight: 600; }
	.me { margin-top: auto; display: flex; align-items: center; gap: 10px; padding: 10px 8px; border-top: 1px solid var(--ms-line-soft); flex-wrap: wrap; }
	.who { flex: 1; min-width: 0; }
	.nm { font-size: .8125rem; font-weight: 600; }
	.rl { font-size: .75rem; color: var(--ms-muted); }
	main { flex: 999 1 560px; min-width: 0; padding: 28px 36px 40px; display: flex; flex-direction: column; gap: 20px; outline: none; }
	@media (max-width: 800px) {
		aside { max-width: none; flex-basis: 100%; height: auto; position: static; gap: 8px; border-right: 0; border-bottom: 1px solid var(--ms-line); padding: 12px; }
		.menu { display: inline-flex; }
		nav, .me { display: none; }
		aside.open nav, aside.open .me { display: flex; }
		main { padding: 20px 16px 32px; }
	}
</style>
