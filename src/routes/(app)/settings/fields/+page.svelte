<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import Section from '#lib/components/Section.svelte';
	import { invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import { untrack } from 'svelte';
	let { data } = $props();
	const sort = new TableSort<(typeof data.fields)[number]>(
		'custom-fields',
		{
			label: { label: 'Field', type: 'text', get: (x) => x.label },
			kind: { label: 'Kind', type: 'text', get: (x) => x.type === 'boolean' ? 'Yes or no' : x.type },
			choices: { label: 'Choices', type: 'text', get: (x) => x.choices.join(', ') },
			status: { label: 'Status', type: 'text', get: (x) => x.active ? 'In use' : 'Retired' }
		}
	);
	let type = $state('text');
	let error = $state('');
	async function add(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const form = e.currentTarget as HTMLFormElement;
		const fd = new FormData(form);
		try {
			await call('POST', '/api/v1/custom-fields', { label: String(fd.get('label')), type, choices: String(fd.get('choices') ?? '').split(',').map((s) => s.trim()).filter(Boolean) });
			form.reset();
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
	/** Document categories: one per line. */
	let categoriesText = $state(untrack(() => data.documentCategories.join('\n')));
	let catError = $state('');
	let catSaved = $state(false);
	async function saveCategories(e: SubmitEvent) {
		e.preventDefault();
		catError = '';
		catSaved = false;
		try {
			const r = await call<{ categories: string[] }>('PUT', '/api/v1/settings/documents', { categories: categoriesText.split('\n').map((s) => s.trim()).filter(Boolean) });
			categoriesText = r.categories.join('\n');
			catSaved = true;
		} catch (err) {
			catError = (err as Error).message;
		}
	}
	async function retire(id: string) {
		await call('DELETE', `/api/v1/custom-fields/${id}`);
		await invalidateAll();
	}
</script>

<svelte:head><title>Custom fields · MannaScript</title></svelte:head>
<Section title="Add a field" icon="list" tint="gy">
	<form class="form-grid" onsubmit={add}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field"><label for="cl">Label</label><input id="cl" name="label" required placeholder="for example Shut-in" /></div>
		<div class="field"><label for="ct">Kind</label><select id="ct" bind:value={type}><option value="text">Text</option><option value="date">Date</option><option value="boolean">Yes or no</option><option value="choice">Choice from a list</option></select></div>
		{#if type === 'choice'}<div class="field"><label for="cc">Choices (separated by commas)</label><input id="cc" name="choices" required /></div>{/if}
		<div class="row"><button class="btn primary" type="submit">Add field</button></div>
	</form>
</Section>
<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="label">Field</SortTh><SortTh sort={sort} key="kind">Kind</SortTh><SortTh sort={sort} key="choices">Choices</SortTh><SortTh sort={sort} key="status">Status</SortTh><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
		<tbody>
			{#each sort.rows(data.fields) as f (f.id)}
				<tr><th scope="row">{f.label}</th><td>{f.type === 'boolean' ? 'Yes or no' : f.type}</td><td>{f.choices.join(', ')}</td><td>{f.active ? 'In use' : 'Retired'}</td><td>{#if f.active}<button class="linkbtn" type="button" onclick={() => retire(f.id)}>Retire</button>{/if}</td></tr>
			{:else}<tr><td colspan="5" class="muted">No custom fields yet.</td></tr>{/each}
		</tbody>
	</table>
</div>

<Section title="Document categories" subtitle="Offered when a document is added to a person or household" icon="doc" tint="gy" id="document-categories">
	<form class="stack" onsubmit={saveCategories}>
		<div class="field">
			<label for="doc-cats">Categories, one per line</label>
			<textarea id="doc-cats" rows="6" bind:value={categoriesText}></textarea>
			<p class="small muted">Renaming or removing a category leaves documents already filed under it as they are.</p>
		</div>
		{#if catError}<p class="alert error" role="alert">{catError}</p>{/if}
		{#if catSaved}<p class="alert ok" role="status">Saved.</p>{/if}
		<div class="row"><button class="btn primary" type="submit">Save categories</button></div>
	</form>
</Section>
