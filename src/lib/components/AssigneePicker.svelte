<script lang="ts">
	/**
	 * Who follows up, or who is sent a link: type-ahead over every living member and attender, with
	 * visitation workers (and team members) first and, for assignments, the visitation teams. Picking
	 * someone who is not yet a worker makes them one when the form is saved. Never visitors or prospects.
	 * The value is "team:<id>", "person:<id>" or empty, as the API takes it; with persons only, the id.
	 */
	import { call } from '#lib/api';
	type Row = { id: string; name: string; household?: string | null; members?: string[] };
	let {
		id,
		name = 'assignee',
		value = $bindable(''),
		label = '',
		teams = true,
		nobody = 'Nobody yet',
		big = false
	}: { id: string; name?: string; value?: string | null; label?: string; teams?: boolean; nobody?: string; big?: boolean } = $props();

	let q = $state('');
	let open = $state(false);
	let found = $state<{ teams: Row[]; workers: Row[]; everyone: Row[] }>({ teams: [], workers: [], everyone: [] });
	let shown = $derived(label);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const key = (kind: 'team' | 'person', rid: string) => (teams ? `${kind}:${rid}` : rid);

	async function load() {
		const r = await call<typeof found>('GET', `/api/v1/visitation/assignable?q=${encodeURIComponent(q.trim())}`);
		found = { ...r, teams: teams ? r.teams : [] };
	}
	function typed() {
		open = true;
		clearTimeout(timer);
		timer = setTimeout(load, 150);
	}
	function pick(kind: 'team' | 'person', r: Row | null) {
		value = r ? key(kind, r.id) : '';
		shown = r ? r.name : '';
		q = '';
		open = false;
	}
</script>

<div class="ap" class:big>
	<input type="hidden" {name} value={value ?? ''} />
	{#if value && !open}
		<div class="picked"><span>{shown || 'Chosen'}</span><button class="linkbtn small" type="button" onclick={() => { open = true; load(); }}>Change</button></div>
	{:else}
		<input {id} type="search" bind:value={q} oninput={typed} onfocus={() => { open = true; load(); }} placeholder="Type a name" autocomplete="off" />
	{/if}
	{#if open}
		<ul class="list" role="listbox" aria-label="Choose who">
			<li><button type="button" class="opt quiet" onclick={() => pick('person', null)}>{nobody}</button></li>
			{#if found.teams.length}<li class="grp">Visitation teams</li>{/if}
			{#each found.teams as t (t.id)}<li><button type="button" class="opt" onclick={() => pick('team', t)}>{t.name}{#if t.members?.length}<span class="sub"> {t.members.join(', ')}</span>{/if}</button></li>{/each}
			{#if found.workers.length}<li class="grp">Visitation workers</li>{/if}
			{#each found.workers as w (w.id)}<li><button type="button" class="opt" onclick={() => pick('person', w)}>{w.name}{#if w.household}<span class="sub"> {w.household}</span>{/if}</button></li>{/each}
			{#if found.everyone.length}<li class="grp">Everyone</li>{/if}
			{#each found.everyone as w (w.id)}<li><button type="button" class="opt" onclick={() => pick('person', w)}>{w.name}{#if w.household}<span class="sub"> {w.household}</span>{/if}</button></li>{/each}
			{#if q.trim().length < 2}<li class="hint small muted">Type at least two letters to find anyone in the church.</li>{/if}
		</ul>
	{/if}
</div>

<style>
	.ap { position: relative; }
	.ap.big input { min-height: 48px; font-size: 1rem; }
	.picked { display: flex; justify-content: space-between; align-items: center; gap: .75rem; padding: .5rem .75rem; border: 1px solid var(--ln); border-radius: .5rem; background: var(--sf); }
	.list { list-style: none; margin: .25rem 0 0; padding: .375rem; border: 1px solid var(--ln); border-radius: .75rem; background: var(--sf); max-height: 18rem; overflow-y: auto; }
	.grp { margin: .375rem .5rem .125rem; font-size: .8125rem; font-weight: 800; color: var(--mu); text-transform: uppercase; }
	.opt { display: block; width: 100%; text-align: left; padding: .5rem .625rem; border: 0; border-radius: .5rem; background: none; color: inherit; font: 600 1rem var(--font); cursor: pointer; }
	.opt:hover, .opt:focus-visible { background: var(--nvb); }
	.opt.quiet { font-weight: 500; color: var(--mu); }
	.sub { font-weight: 500; color: var(--mu); font-size: .875rem; }
	.hint { padding: .375rem .625rem; }
</style>
