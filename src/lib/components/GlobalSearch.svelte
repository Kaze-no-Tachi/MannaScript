<script lang="ts" module>
	/** Recently opened people and households, per browser and user (cleared on sign-out). */
	export type Recent = { kind: 'person' | 'household'; id: string; name: string; sub: string };
	const key = (userId: string) => `ms.recent.${userId}`;
	export function readRecent(userId: string): Recent[] {
		try {
			return (JSON.parse(localStorage.getItem(key(userId)) ?? '[]') as Recent[]).slice(0, 8);
		} catch {
			return [];
		}
	}
	export function rememberRecent(userId: string, r: Recent) {
		try {
			const list = [r, ...readRecent(userId).filter((x) => !(x.kind === r.kind && x.id === r.id))].slice(0, 8);
			localStorage.setItem(key(userId), JSON.stringify(list));
		} catch {
			/* private mode: no recent list */
		}
	}
	export function forgetRecent(userId: string) {
		try {
			localStorage.removeItem(key(userId));
		} catch {
			/* nothing to clear */
		}
	}
</script>

<script lang="ts">
	/**
	 * Global search: one box for people and households. Ctrl+K (Cmd+K on a Mac) opens it from anywhere;
	 * the sidebar field and the phone's search button open it too. Arrow keys move, Enter opens,
	 * Ctrl or Cmd+Enter opens in a new tab, Escape closes and puts focus back where it was.
	 */
	import { goto } from '$app/navigation';
	import { call } from '#lib/api';
	import Icon from './Icon.svelte';
	import Avatar from './Avatar.svelte';
	import StatusChip from './StatusChip.svelte';
	import { householdShort } from '#lib/format';

	let { open = $bindable(false), userId, canAddVisitor = false, canAddMember = false }: { open?: boolean; userId: string; canAddVisitor?: boolean; canAddMember?: boolean } = $props();

	type Person = { id: string; name: string; fullName: string; status: string; householdName: string | null; phone: string | null; photoKey: string | null; matched: string; className?: string | null };
	type Household = { id: string; name: string; firstNames: string[]; street: string | null; city: string | null; matched: string };
	type Result = { people: Person[]; households: Household[]; totals: { people: number; households: number } };
	type Item = { kind: 'person' | 'household'; id: string; href: string; name: string; sub: string };

	let dlg: HTMLDialogElement | undefined = $state();
	let input: HTMLInputElement | undefined = $state();
	let q = $state('');
	let result = $state<Result | null>(null);
	let recent = $state<Recent[]>([]);
	let active = $state(0);
	let returnTo: HTMLElement | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let seq = 0;

	$effect(() => {
		if (!dlg) return;
		if (open && !dlg.open) {
			returnTo = document.activeElement as HTMLElement | null;
			recent = readRecent(userId);
			q = '';
			result = null;
			active = 0;
			dlg.showModal();
			queueMicrotask(() => input?.focus());
		}
		if (!open && dlg.open) dlg.close();
	});

	function closed() {
		open = false;
		returnTo?.focus?.();
	}

	function search() {
		clearTimeout(timer);
		const term = q.trim();
		if (term.length < 2 && !/^#?\d+$/.test(term)) {
			result = null;
			return;
		}
		timer = setTimeout(async () => {
			const mine = ++seq;
			const r = await call<Result>('GET', `/api/v1/search?q=${encodeURIComponent(term)}&limit=8`);
			if (mine === seq) {
				result = r;
				active = 0;
			}
		}, 150);
	}

	let items = $derived<Item[]>(
		result
			? [
					...result.people.map((p) => ({ kind: 'person' as const, id: p.id, href: `/members/${p.id}`, name: p.name, sub: [p.householdName ? householdShort(p.householdName) : '', p.phone ?? '', p.className ?? ''].filter(Boolean).join(' · ') })),
					...result.households.map((h) => ({ kind: 'household' as const, id: h.id, href: `/households/${h.id}`, name: h.name, sub: [h.firstNames.join(', '), h.street ?? ''].filter(Boolean).join(' · ') }))
				]
			: recent.map((r) => ({ ...r, href: r.kind === 'person' ? `/members/${r.id}` : `/households/${r.id}` }))
	);

	function openItem(it: Item, newTab = false) {
		rememberRecent(userId, { kind: it.kind, id: it.id, name: it.name, sub: it.sub });
		if (newTab) {
			window.open(it.href, '_blank', 'noopener');
			return;
		}
		open = false;
		goto(it.href);
	}
	function key(e: KeyboardEvent) {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			if (items.length) active = (active + 1) % items.length;
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			if (items.length) active = (active - 1 + items.length) % items.length;
		} else if (e.key === 'Enter') {
			const it = items[active];
			if (it) {
				e.preventDefault();
				openItem(it, e.ctrlKey || e.metaKey);
			}
		}
	}

	/** The matched part of a name, wrapped in <mark>, ignoring case and accents. */
	function parts(text: string, term: string): { t: string; hit: boolean }[] {
		const fold = (c: string) => c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
		const t = fold(term.trim());
		if (!t) return [{ t: text, hit: false }];
		const folded = [...text].map(fold);
		const flat = folded.join('');
		const at = flat.indexOf(t);
		if (at < 0) return [{ t: text, hit: false }];
		// Map the folded position back to characters of the original.
		let pos = 0;
		let start = -1;
		let end = -1;
		const chars = [...text];
		for (let i = 0; i < chars.length; i++) {
			if (start < 0 && pos >= at) start = i;
			pos += folded[i].length;
			if (start >= 0 && pos >= at + t.length) {
				end = i + 1;
				break;
			}
		}
		if (start < 0 || end < 0) return [{ t: text, hit: false }];
		return [
			{ t: chars.slice(0, start).join(''), hit: false },
			{ t: chars.slice(start, end).join(''), hit: true },
			{ t: chars.slice(end).join(''), hit: false }
		].filter((p) => p.t);
	}
	const addHref = (joining: string) => {
		const name = q.trim().replace(/,/g, ' ').split(/\s+/);
		return `/members/new?joining=${joining}&first=${encodeURIComponent(name[0] ?? '')}&last=${encodeURIComponent(name.slice(1).join(' '))}`;
	};
	const listId = 'gs-list';
</script>

<dialog bind:this={dlg} class="gs" aria-label="Search people and households" onclose={closed}>
	<div class="bar">
		<Icon name="search" size={20} />
		<input
			bind:this={input}
			bind:value={q}
			oninput={search}
			onkeydown={key}
			type="search"
			placeholder="Search people and households"
			aria-label="Search people and households"
			role="combobox"
			aria-expanded={items.length > 0}
			aria-controls={listId}
			aria-activedescendant={items[active] ? `gs-${items[active].kind}-${items[active].id}` : undefined}
			autocomplete="off"
			spellcheck="false"
		/>
		<button class="btn small" type="button" onclick={() => (open = false)}>Close</button>
	</div>

	<div class="res">
		{#if !result}
			{#if recent.length}
				<p class="grp">Recent</p>
				<ul id={listId} role="listbox" aria-label="Recent">
					{#each items as it, i (it.kind + it.id)}
						<li id="gs-{it.kind}-{it.id}" role="option" aria-selected={i === active} class:on={i === active}>
							<a href={it.href} onclick={(e) => { e.preventDefault(); openItem(it, e.ctrlKey || e.metaKey); }} onmousemove={() => (active = i)}>
								<span class="ic" aria-hidden="true"><Icon name={it.kind === 'person' ? 'person' : 'home'} size={18} /></span>
								<span class="tx"><span class="nm">{it.name}</span>{#if it.sub}<span class="sub">{it.sub}</span>{/if}</span>
							</a>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="hint">Type a name, a phone number, an email or a street.</p>
			{/if}
		{:else if !result.people.length && !result.households.length}
			<div class="none" data-testid="gs-none">
				<p>No one matches "{q.trim()}".</p>
				<div class="row">
					{#if canAddVisitor}<a class="btn" href={addHref('visitor')} onclick={() => (open = false)}>Add a visitor</a>{/if}
					{#if canAddMember}<a class="btn" href={addHref('received_experience_baptism')} onclick={() => (open = false)}>Add a member</a>{/if}
				</div>
			</div>
		{:else}
			<ul id={listId} role="listbox" aria-label="Results">
				{#if result.people.length}<li class="grp" role="presentation">People</li>{/if}
				{#each result.people as p, i (p.id)}
					<li id="gs-person-{p.id}" role="option" aria-selected={i === active} class:on={i === active}>
						<a href="/members/{p.id}" onclick={(e) => { e.preventDefault(); openItem(items[i], e.ctrlKey || e.metaKey); }} onmousemove={() => (active = i)}>
							<Avatar photoKey={p.photoKey} first={p.name} last={p.name.split(' ').at(-1)} />
							<span class="tx">
								<span class="nm">{#each parts(p.fullName, q) as part, j (j)}{#if part.hit}<mark>{part.t}</mark>{:else}{part.t}{/if}{/each}</span>
								<span class="sub">{[p.householdName ? householdShort(p.householdName) : '', p.phone ?? '', p.className ?? ''].filter(Boolean).join(' · ')}</span>
							</span>
							<span class:faded={p.status === 'former_member' || p.status === 'deceased'}><StatusChip status={p.status} /></span>
						</a>
					</li>
				{/each}
				{#if result.totals.people > result.people.length}<li class="all" role="presentation"><a href="/members?status=all&q={encodeURIComponent(q.trim())}" onclick={() => (open = false)}>See all people matching "{q.trim()}"</a></li>{/if}
				{#if result.households.length}<li class="grp" role="presentation">Households</li>{/if}
				{#each result.households as h, k (h.id)}
					{@const i = result.people.length + k}
					<li id="gs-household-{h.id}" role="option" aria-selected={i === active} class:on={i === active}>
						<a href="/households/{h.id}" onclick={(e) => { e.preventDefault(); openItem(items[i], e.ctrlKey || e.metaKey); }} onmousemove={() => (active = i)}>
							<span class="ic" aria-hidden="true"><Icon name="home" size={18} /></span>
							<span class="tx">
								<span class="nm">{#each parts(h.name, q) as part, j (j)}{#if part.hit}<mark>{part.t}</mark>{:else}{part.t}{/if}{/each}</span>
								<span class="sub">{[h.firstNames.join(', '), h.street ?? ''].filter(Boolean).join(' · ')}</span>
							</span>
						</a>
					</li>
				{/each}
				{#if result.totals.households > result.households.length}<li class="all" role="presentation"><a href="/households?q={encodeURIComponent(q.trim())}" onclick={() => (open = false)}>See all households matching "{q.trim()}"</a></li>{/if}
			</ul>
		{/if}
	</div>
</dialog>

<style>
	.gs { max-width: min(40rem, 94vw); width: 100%; margin-top: 10vh; padding: 0; border-radius: 1.25rem; }
	.bar { display: flex; align-items: center; gap: .625rem; padding: .875rem 1rem; border-bottom: 1px solid var(--ln); }
	.bar input { flex: 1; border: 0; background: transparent; font-size: 1.125rem; min-height: 2.5rem; padding: 0; }
	.bar input:focus { outline: none; box-shadow: none; }
	.res { max-height: min(60vh, 32rem); overflow-y: auto; padding: .5rem; }
	ul { list-style: none; margin: 0; padding: 0; }
	.grp { margin: .5rem .625rem .25rem; font-size: .8125rem; font-weight: 800; letter-spacing: .02em; color: var(--mu); text-transform: uppercase; }
	li[role='option'] a { display: flex; align-items: center; gap: .75rem; padding: .5rem .625rem; border-radius: .75rem; color: var(--tx); text-decoration: none; }
	li.on a { background: var(--nvb); }
	.ic { width: 2.25rem; height: 2.25rem; border-radius: 50%; display: grid; place-items: center; background: var(--nvb); color: var(--nv); flex: none; }
	.tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.nm { font-weight: 700; }
	.sub { font-size: .875rem; color: var(--mu); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	mark { background: var(--gdb); color: inherit; border-radius: .2rem; padding: 0 .05em; }
	.faded { opacity: .7; }
	.all a { display: block; padding: .375rem .625rem .625rem; font-size: .9375rem; }
	.hint, .none p { margin: .75rem .625rem; color: var(--mu); }
	.none .row { padding: 0 .625rem .75rem; gap: .5rem; }
	@media (max-width: 640px) {
		.gs { max-width: 100vw; max-height: 100dvh; height: 100dvh; margin: 0; border-radius: 0; }
		.res { max-height: calc(100dvh - 4.5rem); }
	}
</style>
