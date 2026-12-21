<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import Avatar from '#lib/components/Avatar.svelte';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import PhotoCrop from '#lib/components/PhotoCrop.svelte';
	import HouseholdFields from '#lib/components/HouseholdFields.svelte';
	import { ROLE_LABEL } from '#lib/churchbook';
	import { call, formObject } from '#lib/api';
	import GivingPanel from '#lib/components/GivingPanel.svelte';
	import TagEditor from '#lib/components/TagEditor.svelte';
	import Section from '#lib/components/Section.svelte';
	import AddToHousehold from '#lib/components/AddToHousehold.svelte';
	import WriteLetter from '#lib/components/WriteLetter.svelte';
	import Documents from '#lib/components/Documents.svelte';
	let { data } = $props();
	let adding = $state(false);
	let h = $derived(data.household);
	/** A household letter starts from its head (for the facts under each template). */
	let head = $derived(h.members.find((m) => m.householdRole === 'head') ?? h.members[0] ?? null);
	/** Each group once, with this household's people in it: "Adult choir (sample): Caleb, Martha (leader)". */
	let groupsOnce = $derived(
		Object.values(
			data.groups.reduce<Record<string, { id: string; name: string; who: string[] }>>((acc, gr) => {
				const first = h.members.find((m) => m.id === gr.personId);
				const who = `${first ? (first.preferredName ?? first.firstName) : ''}${gr.role !== 'member' ? ` (${gr.role})` : ''}`;
				(acc[gr.id] ??= { id: gr.id, name: gr.name, who: [] }).who.push(who);
				return acc;
			}, {})
		)
	);
	/** Opens Edit with the cursor in one field: the quiet Add links for empty values. */
	function editAt(name: string) {
		edit = true;
		setTimeout(() => (document.querySelector<HTMLElement>(`dialog[open] [name="${name}"]`))?.focus(), 50);
	}
	let edit = $state(false);
	let photo = $state(false);
	let error = $state('');
	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			await call('PATCH', `/api/v1/households/${h.id}`, formObject(e.currentTarget as HTMLFormElement));
			edit = false;
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
	async function savePhoto(blob: Blob) {
		const fd = new FormData();
		fd.set('photo', blob, 'household.jpg');
		try {
			await call('POST', `/api/v1/households/${h.id}/photo`, fd);
			photo = false;
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
	async function remove() {
		if (!confirm(`Remove ${h.name}?`)) return;
		try {
			await call('DELETE', `/api/v1/households/${h.id}`);
			goto('/households');
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<svelte:head><title>{h.name} · MannaScript</title></svelte:head>
<a class="back" href="/households">Back to Households</a>
{#if error && !edit && !photo}<p class="alert error" role="alert">{error}</p>{/if}
<div class="head-card">
	{#if h.photoKey}<img class="mono" src="/photos/{h.photoKey}" alt={h.name} />{:else}<div class="mono" aria-hidden="true"><Icon name="home" size={40} /></div>{/if}
	<div class="who">
		<h1>{h.name}</h1>
		<div class="pills">
			<span class="chip neutral">{h.members.length} {h.members.length === 1 ? 'person' : 'people'}</span>
			{#if data.giving?.giving?.envelopeNumber}<span class="chip info">Envelope {data.giving.giving.envelopeNumber}</span>{/if}
		</div>
	</div>
	{#if data.canEdit || (data.canLetter && head)}
		<div class="acts">
			{#if data.canLetter && head}<WriteLetter personId={head.id} householdId={h.id} name={h.name} source="household" />{/if}
			{#if data.canEdit}<button class="btn" type="button" onclick={() => (photo = true)}>{h.photoKey ? 'Change photo' : 'Add photo'}</button>{/if}
		</div>
	{/if}
</div>
<div class="cols">
	<div class="main">
		<Section title="People" subtitle="{h.members.length} {h.members.length === 1 ? 'person' : 'people'}" icon="people" tint="nv">
			{#snippet actions()}{#if data.canEdit}<button class="btn small primary" type="button" onclick={() => (adding = true)}>Add a person</button>{/if}{/snippet}
			<div class="stack" style="gap: .625rem">
				{#each h.members as m}
					<a class="rowcard" href="/members/{m.id}">
						<Avatar photoKey={m.photoKey} first={m.preferredName ?? m.firstName} last={m.lastName} />
						<div style="flex: 1; min-width: 0"><div class="nm">{m.preferredName ?? m.firstName} {m.lastName}</div><div class="small muted">{ROLE_LABEL[m.householdRole]}{data.classes[m.id] ? ` · Sunday school: ${data.classes[m.id]}` : ''}</div></div>
						<StatusChip status={m.status} />
					</a>
				{:else}
					<p class="muted">Nobody lives here now.{#if data.canEdit} <button class="linkbtn" type="button" onclick={remove}>Remove this household</button>{/if}</p>
				{/each}
			</div>
		</Section>
		{#if data.documents}
			<Documents documents={data.documents.list} householdId={h.id} canEdit={data.canEdit} categories={data.documents.categories} visibilities={data.documents.visibilities} onchange={() => invalidateAll()} />
		{/if}
		{#if data.giving}<GivingPanel panel={data.giving} />{/if}
	</div>
	<div class="side">
		<Section title="Address and phone" icon="pin" tint="nv">
			{#snippet actions()}{#if data.canEdit}<button class="btn small" type="button" onclick={() => (edit = true)}><Icon name="pencil" size={18} />Edit</button>{/if}{/snippet}
			<div class="kv"><div class="k">Address</div><div class="v">{#if h.address1 || h.city}{[h.address1, h.address2].filter(Boolean).join(', ')}{#if h.city || h.state || h.postalCode}<div>{[h.city, [h.state, h.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</div>{/if}{:else if data.canEdit}<button class="linkbtn quiet" type="button" onclick={() => editAt('address1')}>Add an address</button>{/if}</div></div>
			<div class="kv"><div class="k">Home phone</div><div class="v">{#if h.homePhone}{h.homePhone}{:else if data.canEdit}<button class="linkbtn quiet" type="button" onclick={() => editAt('homePhone')}>Add a home phone</button>{/if}</div></div>
		</Section>
		<TagEditor kind="household" id={h.id} tags={data.tags} canEdit={data.canEdit} />
		<Section title="Groups" icon="usersRound" tint="nv">
			{#each groupsOnce as gr (gr.id)}
				<p class="grp"><a href="/groups/{gr.id}">{gr.name}</a>: {gr.who.join(', ')}</p>
			{:else}<p class="muted">No one here is in a group.</p>{/each}
		</Section>
		<Section title="Notes" icon="doc" tint="gy">
			{#if h.notes}<p style="white-space: pre-wrap">{h.notes}</p>{:else if data.canEdit}<button class="linkbtn quiet" type="button" onclick={() => editAt('notes')}>Add notes</button>{:else}<p class="muted">No notes.</p>{/if}
		</Section>
	</div>
</div>

<Modal icon="home" tint="nv" bind:open={edit} title="Edit household">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<HouseholdFields {h} />
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>
<Modal icon="person" tint="nv" bind:open={photo} title="Household photo">
	{#if error}<p class="alert error" role="alert">{error}</p>{/if}
	<p class="muted" style="margin-bottom: 10px">Used in the pictorial directory.</p>
	<PhotoCrop onsave={savePhoto} />
</Modal>
{#if data.canEdit}<AddToHousehold bind:open={adding} householdId={h.id} householdName={h.name} onmoved={() => invalidateAll()} />{/if}

<style>
	.grp { margin: 0 0 .5rem; }
</style>
