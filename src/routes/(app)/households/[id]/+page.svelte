<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Avatar from '$lib/components/Avatar.svelte';
	import StatusChip from '$lib/components/StatusChip.svelte';
	import Modal from '$lib/components/Modal.svelte';
	import PhotoCrop from '$lib/components/PhotoCrop.svelte';
	import HouseholdFields from '$lib/components/HouseholdFields.svelte';
	import { ROLE_LABEL } from '$lib/churchbook';
	import { call, formObject } from '$lib/api';
	let { data } = $props();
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
<div class="card" style="display: flex; flex-wrap: wrap; gap: 20px; align-items: center; justify-content: space-between">
	<div class="row" style="gap: 18px">
		{#if h.photoKey}<img src="/photos/{h.photoKey}" alt={h.name} width="140" height="140" style="border-radius: 12px; object-fit: cover" />{/if}
		<div>
			<h1>{h.name}</h1>
			<p class="muted" style="margin-top: 6px">{[h.address1, h.address2, [h.city, [h.state, h.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', ') || 'No address'}{h.homePhone ? ` · ${h.homePhone}` : ''}</p>
		</div>
	</div>
	{#if data.canEdit || data.givingUnit}
		<div class="row">
			{#if data.givingUnit}<a class="btn" href="/giving/{data.givingUnit.id}">Giving unit{data.givingUnit.envelopeNumber ? ` #${data.givingUnit.envelopeNumber}` : ''}</a>{/if}
			{#if data.canEdit}
			<button class="btn" type="button" onclick={() => (edit = true)}>Edit</button>
			<button class="btn" type="button" onclick={() => (photo = true)}>{h.photoKey ? 'Change photo' : 'Add photo'}</button>
			<a class="btn primary" href="/members/new?household={h.id}">Add a person</a>
			{/if}
		</div>
	{/if}
</div>
<section class="card">
	<h2>People</h2>
	<div class="stack" style="gap: 12px">
		{#each h.members as m}
			<div class="row" style="gap: 10px">
				<Avatar photoKey={m.photoKey} first={m.preferredName ?? m.firstName} last={m.lastName} />
				<a href="/members/{m.id}" style="font-weight: 600; text-decoration: none">{m.preferredName ?? m.firstName} {m.lastName}</a>
				<span class="small muted">{ROLE_LABEL[m.householdRole]}</span>
				<StatusChip status={m.status} />
			</div>
		{:else}
			<p class="muted">Nobody lives here now.{#if data.canEdit} <button class="linkbtn" type="button" onclick={remove}>Remove this household</button>{/if}</p>
		{/each}
	</div>
	{#if h.notes}<p style="margin-top: 14px; white-space: pre-wrap">{h.notes}</p>{/if}
</section>

<Modal bind:open={edit} title="Edit household">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<HouseholdFields {h} />
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>
<Modal bind:open={photo} title="Household photo">
	{#if error}<p class="alert error" role="alert">{error}</p>{/if}
	<p class="muted" style="margin-bottom: 10px">Used in the pictorial directory.</p>
	<PhotoCrop onsave={savePhoto} />
</Modal>
