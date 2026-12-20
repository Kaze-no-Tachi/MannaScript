<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import Wordmark from '#lib/components/Wordmark.svelte';
	import ThemeSwitch from '#lib/components/ThemeSwitch.svelte';
	import LeaveGuard from '#lib/components/LeaveGuard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import GlobalSearch, { forgetRecent } from '#lib/components/GlobalSearch.svelte';
	import SoonPill from '#lib/components/SoonPill.svelte';
	import { visibleNav, currentHref, isGroup, type NavLink, type NavGroup } from '#lib/nav';
	let { data, children } = $props();
	let nav = $derived(visibleNav(data.me.perms, { soon: data.church.showSoon }));
	let current = $derived(currentHref(nav, page.url.pathname));
	let menuOpen = $state(false);
	/**
	 * Only the group holding the current page is open, plus any group the user opened; a group the user
	 * closed stays closed. Choices are remembered on this device (true = opened, false = closed).
	 */
	let chosen = $state<Record<string, boolean>>({});
	const KEY = 'ms.nav.open';
	onMount(() => {
		try {
			chosen = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
		} catch {
			chosen = {};
		}
	});
	const holdsCurrent = (g: NavGroup) => current === g.href || g.links.some((l) => l.href === current);
	const isOpen = (g: NavGroup) => holdsCurrent(g) || chosen[g.href] === true;
	function toggle(g: NavGroup) {
		chosen = { ...chosen, [g.href]: !isOpen(g) };
		try {
			localStorage.setItem(KEY, JSON.stringify(chosen));
		} catch {
			/* private mode: opening and closing still work on this page */
		}
	}
	/** Global search (people.view only): Ctrl/Cmd+K from anywhere, the sidebar field, or the phone's button. */
	let canSearch = $derived(data.me.perms.includes('people.view'));
	let searching = $state(false);
	/**
	 * Ctrl/Cmd+K opens global search, even inside a field. "/" puts the cursor in the page's own search box
	 * when not already typing somewhere, or opens global search on a page without one.
	 */
	function keys(e: KeyboardEvent) {
		if (canSearch && (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			searching = true;
			return;
		}
		if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
		const t = e.target as HTMLElement | null;
		if (t && (t.closest('input, textarea, select, [contenteditable="true"]') || t.isContentEditable)) return;
		const box = document.querySelector<HTMLInputElement>('main input[type="search"]');
		if (!box) {
			if (!canSearch || document.querySelector('dialog[open]')) return;
			e.preventDefault();
			searching = true;
			return;
		}
		e.preventDefault();
		box.focus();
		box.select();
	}
	const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
	const countOf = (l: NavLink) => (l.count ? data.counts[l.count] : undefined);
	function groupTotal(g: NavGroup) {
		let n = 0;
		let flag = false;
		for (const l of g.links) {
			const c = countOf(l);
			if (c === '!') flag = true;
			else if (c) n += c;
		}
		return n || (flag ? '!' : 0);
	}
</script>

<svelte:window onkeydown={keys} />
{#if canSearch}<GlobalSearch bind:open={searching} userId={data.me.userId} canAddVisitor={data.me.perms.includes('people.edit')} canAddMember={data.me.perms.includes('people.edit')} />{/if}
<a class="skip" href="#main">Skip to content</a>
<div class="shell">
	<aside class:open={menuOpen}>
		<div class="card-nav">
			<div class="top">
				<a href="/" class="home" aria-label="MannaScript home"><Wordmark light size={32} subtitle={data.church.logoKey ? '' : data.church.shortName} /></a>
				{#if data.church.logoKey}<div class="church-id"><img src="/api/v1/branding/logo/{data.church.logoKey}" alt="" /><span>{data.church.shortName}</span></div>{/if}
				{#if canSearch}<button class="menu gs-phone" type="button" aria-label="Search people and households" onclick={() => (searching = true)}><Icon name="search" /></button>{/if}
				<button class="menu" type="button" aria-expanded={menuOpen} aria-controls="mainnav" onclick={() => (menuOpen = !menuOpen)}>
					<Icon name="menu" />
					Menu
				</button>
			</div>
			{#if canSearch}<button class="gs-field" type="button" onclick={() => (searching = true)} aria-keyshortcuts="Control+K Meta+K"><Icon name="search" size={18} /><span>Search people and households</span></button>{/if}
			<nav id="mainnav" aria-label="Main">
				<ul class="tree">
					{#each nav as e (e.href)}
						{#if isGroup(e)}
							{@const open = isOpen(e)}
							{@const total = groupTotal(e)}
							<li class="grp" data-group={e.label}>
								<div class="grp-row">
									<a href={e.href} class:soon={e.soon} aria-label={e.soon ? `${e.label}, coming soon` : undefined} aria-current={current === e.href && !e.links.some((l) => l.href === e.href) ? 'page' : undefined} onclick={() => (menuOpen = false)}>
										<Icon name={e.icon} /><span class="nl">{e.label}</span>{#if e.soon}<SoonPill />{/if}
										{#if !open && total}<span class="badge" aria-label="{total === '!' ? 'needs attention' : `${total} waiting`}">{total}</span>{/if}
									</a>
									<button class="fold" type="button" aria-expanded={open} aria-controls="grp-{e.href.slice(1)}" aria-label="{open ? 'Hide' : 'Show'} {e.label} pages" onclick={() => toggle(e)} disabled={holdsCurrent(e)}>
										<Icon name="chevron" size={14} />
									</button>
								</div>
								<ul id="grp-{e.href.slice(1)}" class="sub" hidden={!open}>
									{#each e.links as l (l.href)}
										{@const c = countOf(l)}
										<li>
											<a href={l.href} class:soon={l.soon} aria-label={l.soon ? `${l.label}, coming soon` : undefined} aria-current={current === l.href ? 'page' : undefined} onclick={() => (menuOpen = false)}>
												<Icon name={l.icon} size={18} /><span class="nl">{l.label}</span>{#if l.soon}<SoonPill />{/if}
												{#if c}<span class="badge"><span aria-hidden="true">{c}</span><span class="sr-only">, {c === '!' ? '' : c + ' '}{l.countText}</span></span>{/if}
											</a>
										</li>
									{/each}
								</ul>
							</li>
						{:else}
							{@const c = countOf(e)}
							<li>
								<a class="top-link" href={e.href} aria-current={current === e.href ? 'page' : undefined} onclick={() => (menuOpen = false)}>
									<Icon name={e.icon} /><span class="nl">{e.label}</span>
									{#if c}<span class="badge"><span aria-hidden="true">{c}</span><span class="sr-only">, {c === '!' ? '' : c + ' '}{e.countText}</span></span>{/if}
								</a>
							</li>
						{/if}
					{/each}
				</ul>
			</nav>
			<div class="foot">
				<ThemeSwitch theme={data.me.theme} />
				<div class="me">
					<div class="ini" aria-hidden="true">{initials(data.me.name)}</div>
					<div class="who">
						<a class="nm" href="/settings/account">{data.me.name}</a>
						<div class="rl">{data.me.roleNames.join(', ') || 'No role'}</div>
						<form method="POST" action="/sign-out" onsubmit={() => forgetRecent(data.me.userId)}><button class="out" type="submit">Sign out</button></form>
					</div>
				</div>
			</div>
		</div>
	</aside>
	<main id="main" tabindex="-1">
		{@render children()}
		<LeaveGuard />
	</main>
</div>

<style>
	.skip { position: absolute; left: -999px; top: 8px; background: var(--sf); color: var(--tx); padding: 8px 12px; z-index: 10; border-radius: 8px; }
	.skip:focus { left: 8px; }
	.shell { min-height: 100vh; display: flex; }
	aside { flex: 0 0 18rem; padding: 1rem; position: sticky; top: 0; height: 100vh; display: flex; }
	.card-nav { flex: 1; min-width: 0; background: var(--sd); border-radius: 1.375rem; padding: 1rem .5rem; display: flex; flex-direction: column; gap: .75rem; box-shadow: var(--spop); overflow-y: auto; }
	.top { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 0 .5rem; }
	.home { text-decoration: none; min-width: 0; }
	.menu { display: none; align-items: center; gap: 8px; min-height: 2.75rem; padding: 0 14px; border-radius: 12px; border: 1px solid var(--sline); background: var(--sfill); color: var(--sbrand); font: 700 1rem var(--font); cursor: pointer; }
	.tree, .sub { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
	.sub { margin: 2px 0 6px 1.125rem; padding-left: .5rem; border-left: 1px solid var(--sline); }
	.sub[hidden] { display: none; }
	.grp-row { display: flex; align-items: center; gap: 2px; }
	.grp-row > a { flex: 1; min-width: 0; padding-right: .5rem; gap: .5rem; }
	/* A folded group's badge sits beside its label on one line, at the normal width and at large print. */
	.grp-row .badge { min-width: 1.375rem; height: 1.25rem; padding: 0 .3125rem; font-size: .8125rem; }
	nav a { display: flex; align-items: center; gap: .625rem; padding: .5rem .75rem; border-radius: 12px; color: var(--stx); text-decoration: none; font-weight: 600; font-size: 1.0625rem; }
	.sub a { font-size: 1rem; padding: .375rem .625rem; }
	.nl { flex: 1; min-width: 0; overflow-wrap: anywhere; }
	/* Group names and top links stay on one line (sub-links may wrap rather than be cut off). */
	.grp-row .nl, .top-link .nl { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	nav a:hover { background: var(--sfill); color: var(--sbrand); }
	/* Planned features: the sidebar's secondary text color, not a disabled grey. */
	nav a.soon { color: var(--smu); font-weight: 500; }
	nav a[aria-current='page'] { background: var(--sab); color: var(--sat); box-shadow: var(--lift); }
	nav a:focus-visible, .fold:focus-visible { outline-color: var(--sbrand); }
	.fold { flex: none; width: 2.25rem; height: 2.25rem; border-radius: 50%; border: none; background: transparent; color: var(--stx); display: flex; align-items: center; justify-content: center; cursor: pointer; }
	.fold :global(svg) { transition: transform .18s; }
	.fold[aria-expanded='true'] :global(svg) { transform: rotate(90deg); }
	.fold:disabled { cursor: default; opacity: .6; }
	.fold:hover:not(:disabled) { background: var(--sfill); color: var(--sbrand); }
	.badge { flex: none; min-width: 1.625rem; padding: 0 .4375rem; height: 1.5rem; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; font-size: .875rem; font-weight: 800; background: var(--gdb); color: var(--gd); font-variant-numeric: tabular-nums; }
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
	.gs-field { display: flex; align-items: center; gap: .5rem; margin: 0 .25rem; padding: .5rem .75rem; min-height: 2.75rem; border-radius: 12px; border: 1px solid var(--sline); background: var(--sfill); color: var(--stx); font: 600 .9375rem var(--font); text-align: left; cursor: text; }
	.gs-field span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.gs-field:hover { color: var(--sbrand); }
	.gs-field:focus-visible { outline-color: var(--sbrand); }
	.gs-phone { padding: 0 .75rem; margin-left: auto; }
	@media (max-width: 900px) { .gs-field { display: none; } }
	/* Laptop height (768px and less): tighter spacing so every group, the search field and the account card fit. */
	@media (min-width: 901px) and (max-height: 820px) {
		aside { padding: .625rem; }
		.card-nav { padding: .625rem .5rem; gap: .5rem; }
		.gs-field { min-height: 2.25rem; padding: .3125rem .75rem; }
		nav a { padding: .375rem .75rem; }
		.fold { width: 2rem; height: 2rem; }
		.me { padding: 8px 10px; }
	}
	.church-id { display: flex; align-items: center; gap: 8px; margin: 6px 0 0 4px; color: var(--stx); font-size: .875rem; }
	.church-id img { width: 28px; height: 28px; object-fit: contain; background: #ffffff; border-radius: 6px; padding: 2px; }
</style>
