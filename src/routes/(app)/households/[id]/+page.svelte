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
	let { data } = $props();
	let adding = $state(false);
	let h = $derived(data.household);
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
	{#if data.canEdit}
		<div class="acts">
			<button class="btn" type="button" onclick={() => (edit = true)}><Icon name="pencil" size={18} />Edit</button>
			<button class="btn" type="button" onclick={() => (photo = true)}>{h.photoKey ? 'Change photo' : 'Add photo'}</button>
			<button class="btn primary" type="button" onclick={() => (adding = true)}>Add a person</button>
		</div>
	{/if}
</div>
<div class="cols">
	<div class="main">
		<Section title="People" subtitle="{h.members.length} {h.members.length === 1 ? 'person' : 'people'}" icon="people" tint="nv">
			{#snippet actions()}{#if data.canEdit}<button class="btn small" type="button" onclick={() => (adding = true)}>Add a person</button>{/if}{/snippet}
			<div class="stack" style="gap: .625rem">
				{#each h.members as m}
					<a class="rowcard" href="/members/{m.id}">
						<Avatar photoKey={m.photoKey} first={m.preferredName ?? m.firstName} last={m.lastName} />
						<div style="flex: 1; min-width: 0"><div class="nm">{m.preferredName ?? m.firstName} {m.lastName}</div><div class="small muted">{ROLE_LABEL[m.householdRole]}</div></div>
						<StatusChip status={m.status} />
					</a>
				{:else}
					<p class="muted">Nobody lives here now.{#if data.canEdit} <button class="linkbtn" type="button" onclick={remove}>Remove this household</button>{/if}</p>
				{/each}
			</div>
		</Section>
		{#if data.giving}<GivingPanel panel={data.giving} />{/if}
	</div>
	<div class="side">
		<Section title="Address and phone" icon="pin" tint="nv">
			{#snippet actions()}{#if data.canEdit}<button class="btn small" type="button" onclick={() => (edit = true)}><Icon name="pencil" size={18} />Edit</button>{/if}{/snippet}
			<div class="kv"><div class="k">Address</div><div class="v">{[h.address1, h.address2].filter(Boolean).join(', ') || 'None'}{#if h.city || h.state || h.postalCode}<div>{[h.city, [h.state, h.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</div>{/if}</div></div>
			<div class="kv"><div class="k">Home phone</div><div class="v">{h.homePhone || 'None'}</div></div>
		</Section>
		<TagEditor kind="household" id={h.id} tags={data.tags} canEdit={data.canEdit} />
		<Section title="Groups" subtitle="Who in this household belongs to which group" icon="usersRound" tint="nv">
			{#each data.groups as gr (gr.id + gr.personId)}
				<div class="kv"><div class="v"><a href="/groups/{gr.id}">{gr.name}</a></div><div class="k">{h.members.find((m) => m.id === gr.personId)?.firstName ?? ''}{gr.role !== 'member' ? `, ${gr.role}` : ''}</div></div>
			{:else}<p class="muted">No one here is in a group.</p>{/each}
		</Section>
		<Section title="Notes" icon="doc" tint="gy">
			{#snippet actions()}{#if data.canEdit}<button class="btn small" type="button" onclick={() => (edit = true)}><Icon name="pencil" size={18} />Edit</button>{/if}{/snippet}
			{#if h.notes}<p style="white-space: pre-wrap">{h.notes}</p>{:else}<p class="muted">No notes.</p>{/if}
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

