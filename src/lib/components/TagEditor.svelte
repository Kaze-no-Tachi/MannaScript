<script lang="ts">
	/**
	 * The Tags section on a person or household page: tags as pills, and (people.edit) a box with
	 * type-ahead from existing tags; Enter on a new word creates it.
	 */
	import { invalidateAll } from '$app/navigation';
	import Section from './Section.svelte';
	import { call } from '#lib/api';
	let { kind, id, tags, canEdit }: { kind: 'person' | 'household'; id: string; tags: { id: string; name: string }[]; canEdit: boolean } = $props();
	let value = $state('');
	let known = $state<{ id: string; name: string }[]>([]);
	let error = $state('');
	const base = $derived(kind === 'person' ? `/api/v1/people/${id}/tags` : `/api/v1/households/${id}/tags`);
	const listId = $derived(`tag-options-${kind}`);
	async function loadKnown() {
		if (!known.length) known = await call('GET', '/api/v1/tags');
	}
	async function add(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!value.trim()) return;
		try {
			await call('POST', base, { name: value });
			value = '';
			known = [];
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
	async function remove(tagId: string) {
		error = '';
		try {
			await call('DELETE', `${base}/${tagId}`);
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<Section title="Tags" subtitle={tags.length ? `${tags.length}` : undefined} icon="tag" tint="nv">
	<ul class="tags" aria-label="Tags">
		{#each tags as t (t.id)}
			<li class="chip info"><a href="/{kind === 'person' ? 'members' : 'households'}?tags={encodeURIComponent(t.name)}">{t.name}</a>{#if canEdit}<button type="button" class="x" aria-label="Remove tag {t.name}" onclick={() => remove(t.id)}>×</button>{/if}</li>
		{:else}<li class="muted">No tags.</li>{/each}
	</ul>
	{#if canEdit}
		<form class="row" style="margin-top: .875rem; align-items: flex-end" onsubmit={add}>
			<div class="field mid" style="max-width: 18rem">
				<label for="tag-new-{kind}">Add a tag</label>
				<input id="tag-new-{kind}" list={listId} bind:value onfocus={loadKnown} autocomplete="off" placeholder="for example piano" aria-describedby="tag-note-{kind}" />
				<datalist id={listId}>{#each known as k (k.id)}<option value={k.name}></option>{/each}</datalist>
			</div>
			<button class="btn" type="submit">Add</button>
		</form>
		{#if error}<p class="err-text" role="alert">{error}</p>{/if}
		<p class="hint" id="tag-note-{kind}" style="margin-top: .5rem">Everyone who can see people can see tags. Use pastoral notes for anything private.</p>
	{/if}
</Section>

<style>
	.tags { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: .5rem; }
	.tags a { color: inherit; text-decoration: none; }
	.x { margin-left: .375rem; border: none; background: none; color: inherit; font: 800 1rem var(--font); cursor: pointer; padding: 0 .125rem; }
</style>
