<script lang="ts">
	import { goto } from '$app/navigation';
	import PersonForm from '$lib/components/PersonForm.svelte';
	import { call } from '$lib/api';
	import { readPersonForm } from '$lib/personForm';

	let { data } = $props();
	let error = $state('');
	let saving = $state(false);
	let p = $derived(data.person);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		saving = true;
		const form = e.currentTarget as HTMLFormElement;
		try {
			const role = String(new FormData(form).get('householdRole') ?? '');
			await call('PATCH', `/api/v1/people/${p.id}`, { ...readPersonForm(form, data.customFields), ...(role ? { householdRole: role } : {}) });
			await goto(`/members/${p.id}`, { invalidateAll: true });
		} catch (err) {
			error = (err as Error).message;
			saving = false;
		}
	}
	async function remove() {
		if (!confirm(`Remove ${p.firstName} ${p.lastName} from MannaScript? They disappear from lists; the record and its history are kept.`)) return;
		try {
			await call('DELETE', `/api/v1/people/${p.id}`);
			await goto('/members');
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<svelte:head><title>Edit {p.firstName} {p.lastName} · MannaScript</title></svelte:head>

<a class="back" href="/members/{p.id}">Back to {p.firstName} {p.lastName}</a>
<h1>Edit {p.firstName} {p.lastName}</h1>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}
<form class="stack" onsubmit={submit}>
	<PersonForm person={p} customFields={data.customFields} />
	{#if data.household}
		<fieldset>
			<legend>Household</legend>
			<p class="muted" style="margin-bottom: 10px">{data.household.name}. To move to another household, use “Move to another household” on their page.</p>
			<div class="field" style="max-width: 260px">
				<label for="role">Role in the household</label>
				<select id="role" name="householdRole" value={p.householdRole}><option value="head">Head</option><option value="spouse">Spouse</option><option value="child">Child</option><option value="other">Other</option></select>
			</div>
		</fieldset>
	{/if}
	<div class="row" style="justify-content: space-between">
		<div class="row">
			<button class="btn primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
			<a class="btn" href="/members/{p.id}">Cancel</a>
		</div>
		<button class="btn danger" type="button" onclick={remove}>Remove person</button>
	</div>
</form>
