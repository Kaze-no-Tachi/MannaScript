<script lang="ts">
	import { goto } from '$app/navigation';
	import PersonForm from '$lib/components/PersonForm.svelte';
	import PhotoCrop from '$lib/components/PhotoCrop.svelte';
	import { call } from '$lib/api';
	import { readPersonForm } from '$lib/personForm';

	let { data } = $props();
	let mode = $state<'existing' | 'new' | 'none'>(data.householdId ? 'existing' : 'new');
	let householdId = $state(data.householdId);
	let lastName = $state('');
	let photo: Blob | null = $state(null);
	let photoUrl = $state('');
	let saving = $state(false);
	let error = $state('');

	function keepPhoto(b: Blob) {
		photo = b;
		photoUrl = URL.createObjectURL(b);
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		saving = true;
		const form = e.currentTarget as HTMLFormElement;
		const fd = new FormData(form);
		try {
			let hid: string | null = null;
			if (mode === 'existing') {
				if (!householdId) throw new Error('Pick a household, or choose "Start a new household".');
				hid = householdId;
			} else if (mode === 'new') {
				const h = await call('POST', '/api/v1/households', {
					name: String(fd.get('hName') ?? '').trim() || `${String(fd.get('lastName') ?? '').trim()} household`,
					address1: String(fd.get('hAddress1') ?? ''),
					address2: String(fd.get('hAddress2') ?? ''),
					city: String(fd.get('hCity') ?? ''),
					state: String(fd.get('hState') ?? ''),
					postalCode: String(fd.get('hZip') ?? ''),
					homePhone: String(fd.get('hPhone') ?? '')
				});
				hid = h.id;
			}
			const p = await call('POST', '/api/v1/people', {
				...readPersonForm(form, data.customFields),
				householdId: hid,
				householdRole: hid ? String(fd.get('householdRole') ?? 'other') : 'other'
			});
			if (photo) {
				const up = new FormData();
				up.set('photo', photo, 'photo.jpg');
				await call('POST', `/api/v1/people/${p.id}/photo`, up);
			}
			await goto(`/members/${p.id}?added=1`);
		} catch (err) {
			error = (err as Error).message;
			saving = false;
			window.scrollTo({ top: 0 });
		}
	}
</script>

<svelte:head><title>Add member · MannaScript</title></svelte:head>

<a class="back" href="/members">Back to Members</a>
<div class="page-head">
	<h1>Add a person</h1>
	<p>Members, attenders and visitors all start here. Record how a member was received on their page once they are added.</p>
</div>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}

<form class="stack" onsubmit={submit} oninput={(e) => { const t = e.target as HTMLInputElement; if (t.name === 'lastName') lastName = t.value; }}>
	<PersonForm customFields={data.customFields} />

	<fieldset>
		<legend>Household</legend>
		<div role="radiogroup" aria-label="Household" class="row" style="margin-bottom: 14px">
			<label class="checkbox"><input type="radio" name="hmode" value="new" checked={mode === 'new'} onchange={() => (mode = 'new')} /> Start a new household</label>
			<label class="checkbox"><input type="radio" name="hmode" value="existing" checked={mode === 'existing'} onchange={() => (mode = 'existing')} /> Add to an existing household</label>
			<label class="checkbox"><input type="radio" name="hmode" value="none" checked={mode === 'none'} onchange={() => (mode = 'none')} /> No household</label>
		</div>
		{#if mode === 'existing'}
			<div class="field">
				<label for="household">Household</label>
				<select id="household" bind:value={householdId}>
					<option value="">Choose…</option>
					{#each data.households as h}<option value={h.id}>{h.name}{h.people ? ` (${h.people})` : ''}</option>{/each}
				</select>
			</div>
		{:else if mode === 'new'}
			<div class="form-grid">
				<div class="field"><label for="hName">Household name</label><input id="hName" name="hName" placeholder="Uses the last name if left blank" value={lastName ? `${lastName} household` : ''} /></div>
				<div class="field"><label for="hAddress1">Street</label><input id="hAddress1" name="hAddress1" /></div>
				<div class="field"><label for="hAddress2">Apartment, unit</label><input id="hAddress2" name="hAddress2" /></div>
				<div class="field"><label for="hCity">City</label><input id="hCity" name="hCity" /></div>
				<div class="field"><label for="hState">State</label><input id="hState" name="hState" /></div>
				<div class="field"><label for="hZip">ZIP</label><input id="hZip" name="hZip" /></div>
				<div class="field"><label for="hPhone">Home phone</label><input id="hPhone" name="hPhone" type="tel" /></div>
			</div>
		{/if}
		{#if mode !== 'none'}
			<div class="field" style="margin-top: 14px; max-width: 260px">
				<label for="role">Role in the household</label>
				<select id="role" name="householdRole" value={mode === 'new' ? 'head' : 'child'}>
					<option value="head">Head</option><option value="spouse">Spouse</option><option value="child">Child</option><option value="other">Other</option>
				</select>
			</div>
		{/if}
	</fieldset>

	<fieldset>
		<legend>Photo (optional)</legend>
		{#if photoUrl}
			<div class="row"><img src={photoUrl} alt="Cropped preview" width="96" height="96" style="border-radius: 50%" /><button class="btn small" type="button" onclick={() => { photo = null; photoUrl = ''; }}>Remove</button></div>
		{:else}
			<PhotoCrop onsave={keepPhoto} />
		{/if}
	</fieldset>

	<div class="row">
		<button class="btn primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Add person'}</button>
		<a class="btn" href="/members">Cancel</a>
	</div>
</form>
