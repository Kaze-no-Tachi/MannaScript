<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { invalidateAll } from '$app/navigation';
	import Modal from '#lib/components/Modal.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { call } from '#lib/api';
	let { data } = $props();
	const sort = new TableSort<(typeof data.tags)[number]>(
		'tags',
		{
			name: { label: 'Tag', type: 'text', get: (x) => x.name },
			people: { label: 'People', type: 'number', get: (x) => x.people },
			households: { label: 'Households', type: 'number', get: (x) => x.households }
		}
	);
	let editing = $state<{ id: string; name: string } | null>(null);
	let mode = $state<'rename' | 'merge'>('rename');
	let error = $state('');
	async function act(fn: () => Promise<unknown>) {
		error = '';
		try {
			await fn();
			editing = null;
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	function save(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const id = editing!.id;
		if (mode === 'rename') act(() => call('PATCH', `/api/v1/tags/${id}`, { name: String(fd.get('name')) }));
		else act(() => call('POST', `/api/v1/tags/${id}/merge`, { into: String(fd.get('into')) }));
	}
	const togglePrint = (v: boolean) => act(() => call('PATCH', '/api/v1/settings/tags', { inPrintedDirectory: v }));
</script>

<p class="muted">Everyone who can see people can see tags. Use pastoral notes for anything private.</p>
{#if data.canManage}
	<label class="checkbox"><input type="checkbox" checked={data.settings.inPrintedDirectory} onchange={(e) => togglePrint((e.target as HTMLInputElement).checked)} /> Show tags in the printed directory</label>
{/if}
{#if error && !editing}<p class="alert error" role="alert">{error}</p>{/if}
<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="name">Tag</SortTh><SortTh sort={sort} key="people" class="num">People</SortTh><SortTh sort={sort} key="households" class="num">Households</SortTh>{#if data.canManage}<th scope="col"><span class="sr-only">Actions</span></th>{/if}</tr></thead>
		<tbody>
			{#each sort.rows(data.tags) as t (t.id)}
				<tr>
					<th scope="row"><span class="chip info">{t.name}</span></th>
					<td class="num"><a href="/members?tags={encodeURIComponent(t.name)}&status=all">{t.people}</a></td>
					<td class="num"><a href="/households?tags={encodeURIComponent(t.name)}">{t.households}</a></td>
					{#if data.canManage}<td><button class="linkbtn small" type="button" onclick={() => { error = ''; mode = 'rename'; editing = t; }}><Icon name="pencil" size={16} /> Rename</button> <button class="linkbtn small" type="button" onclick={() => { error = ''; mode = 'merge'; editing = t; }}>Merge</button></td>{/if}
				</tr>
			{:else}<tr><td colspan="4" class="muted">No tags yet. Add them on a person's or household's page, or to many rows at once from a list.</td></tr>{/each}
		</tbody>
	</table>
</div>

<Modal open={editing !== null} onclose={() => (editing = null)} title={mode === 'rename' ? `Rename “${editing?.name ?? ''}”` : `Merge “${editing?.name ?? ''}”`} icon="tag">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		{#if mode === 'rename'}
			<div class="field"><label for="tg-name">New name</label><input id="tg-name" name="name" required value={editing?.name ?? ''} /></div>
		{:else}
			<p class="muted">Everyone tagged “{editing?.name}” gets the tag you keep, and “{editing?.name}” goes away.</p>
			<div class="field"><label for="tg-into">Keep this tag</label><select id="tg-into" name="into" required>{#each data.tags.filter((t) => t.id !== editing?.id) as t}<option value={t.id}>{t.name}</option>{/each}</select></div>
		{/if}
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (editing = null)}>Cancel</button><button class="btn primary" type="submit">{mode === 'rename' ? 'Rename' : 'Merge'}</button></div>
	</form>
</Modal>
