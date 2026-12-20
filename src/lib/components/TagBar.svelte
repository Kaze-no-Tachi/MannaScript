<script lang="ts">
	/**
	 * The tag filter for a list (kept in the URL: ?tags=a,b&tagMode=any) and, when rows are selected, the
	 * bulk bar to add or remove one tag on all of them.
	 */
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { call } from '#lib/api';
	import { parseTagParam } from '#lib/tags';
	let {
		kind,
		known,
		selected = $bindable([]),
		canEdit
	}: { kind: 'person' | 'household'; known: { id: string; name: string }[]; selected?: string[]; canEdit: boolean } = $props();
	let active = $derived(parseTagParam(page.url.searchParams.get('tags')));
	let mode = $derived(page.url.searchParams.get('tagMode') === 'any' ? 'any' : 'all');
	let pick = $state('');
	let bulkName = $state('');
	let msg = $state('');
	let error = $state('');
	const listId = $derived(`tagbar-${kind}`);
	function setFilter(tags: string[], m = mode) {
		const u = new URL(page.url.href);
		if (tags.length) u.searchParams.set('tags', tags.join(','));
		else u.searchParams.delete('tags');
		if (m === 'any' && tags.length > 1) u.searchParams.set('tagMode', 'any');
		else u.searchParams.delete('tagMode');
		goto(u.pathname + u.search, { replace: true });
	}
	function addFilter(e: SubmitEvent) {
		e.preventDefault();
		if (pick.trim() && !active.some((a) => a.toLowerCase() === pick.trim().toLowerCase())) setFilter([...active, pick.trim()]);
		pick = '';
	}
	async function bulk(action: 'add' | 'remove') {
		error = msg = '';
		if (!bulkName.trim()) {
			error = 'Type the tag.';
			return;
		}
		try {
			const r = await call<{ changed: number; tag: { name: string } }>('POST', '/api/v1/tags/bulk', { action, name: bulkName, ...(kind === 'person' ? { personIds: selected } : { householdIds: selected }) });
			msg = `${action === 'add' ? 'Added' : 'Removed'} “${r.tag.name}” ${action === 'add' ? 'to' : 'from'} ${r.changed} of ${selected.length}.`;
			selected = [];
			bulkName = '';
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<datalist id={listId}>{#each known as k (k.id)}<option value={k.name}></option>{/each}</datalist>
<div class="tagbar">
	<form class="row" onsubmit={addFilter} aria-label="Filter by tag">
		<label class="sr-only" for="{listId}-pick">Filter by tag</label>
		<input id="{listId}-pick" class="tagpick" list={listId} bind:value={pick} placeholder="Filter by tag" autocomplete="off" />
		{#each active as t (t)}<button type="button" class="chip info" onclick={() => setFilter(active.filter((x) => x !== t))} aria-label="Stop filtering by {t}">{t} ×</button>{/each}
		{#if active.length > 1}
			<span class="small muted">Match</span>
			<button type="button" class="pill" aria-pressed={mode === 'all'} onclick={() => setFilter(active, 'all')}>All</button>
			<button type="button" class="pill" aria-pressed={mode === 'any'} onclick={() => setFilter(active, 'any')}>Any</button>
		{/if}
	</form>
	{#if canEdit && selected.length}
		<div class="bulk" role="region" aria-label="Tag the selected rows">
			<strong>{selected.length} selected</strong>
			<label class="sr-only" for="{listId}-bulk">Tag</label>
			<input id="{listId}-bulk" class="tagpick" list={listId} bind:value={bulkName} placeholder="for example VBS helper" autocomplete="off" />
			<button class="btn small" type="button" onclick={() => bulk('add')}>Add tag</button>
			<button class="btn small" type="button" onclick={() => bulk('remove')}>Remove tag</button>
			<button class="linkbtn small" type="button" onclick={() => (selected = [])}>Clear selection</button>
			<span class="hint">Everyone who can see people can see tags. Use pastoral notes for anything private.</span>
		</div>
	{/if}
	{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}
	{#if error}<p class="alert error" role="alert">{error}</p>{/if}
</div>

<style>
	.tagbar { display: flex; flex-direction: column; gap: .625rem; }
	.tagpick { width: 14rem; min-height: 2.5rem; padding: .375rem .75rem; font-size: 1rem; }
	.bulk { display: flex; flex-wrap: wrap; align-items: center; gap: .625rem; background: var(--sf); box-shadow: var(--sh); border-radius: var(--r-card); padding: .75rem 1rem; }
	button.chip { border: none; cursor: pointer; font-family: var(--font); }
</style>
