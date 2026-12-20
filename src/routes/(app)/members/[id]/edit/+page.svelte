<script lang="ts">
	import { goto } from '$app/navigation';
	import PersonForm from '#lib/components/PersonForm.svelte';
	import Section from '#lib/components/Section.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import { STATUS_LABEL } from '#lib/churchbook';
	import { call } from '#lib/api';
	import { readPersonForm } from '#lib/personForm';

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
<div class="head-card">
	<Avatar photoKey={p.photoKey} first={p.preferredName ?? p.firstName} last={p.lastName} size="lg" />
	<div class="who">
		<h1>Edit {p.preferredName ?? p.firstName} {p.lastName}</h1>
		<div class="pills">
			{#if data.status}<span class="chip {data.status === 'member' || data.status === 'non_resident_member' ? 'good' : 'neutral'}" data-testid="status-pill">{STATUS_LABEL[data.status]}</span>{/if}
			{#if data.household}<span class="chip neutral">{data.household.name}</span>{/if}
		</div>
	</div>
</div>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}
<form class="stack" onsubmit={submit} data-guard>
	<div class="cols">
		<div class="main">
			<PersonForm person={p} customFields={data.customFields} status={data.status} received={data.received} />
		</div>
		<div class="side">
			{#if data.household}
				<Section title="Household" subtitle={data.household.name} icon="home" tint="nv">
					{#snippet actions()}<a class="btn small" href="/members/{p.id}#family">Move to another household</a>{/snippet}
					<div class="field mid">
						<label for="role">Role in the household</label>
						<select id="role" name="householdRole" value={p.householdRole}><option value="head">Head</option><option value="spouse">Spouse</option><option value="child">Child</option><option value="other">Other</option></select>
					</div>
				</Section>
			{/if}
			<Section title="Remove this person" subtitle="They leave every list; the record and its history are kept" icon="lock" tint="rk" open={false}>
				<button class="btn danger" type="button" onclick={remove}>Remove person</button>
			</Section>
		</div>
	</div>
	<div class="form-foot">
		<span class="note">Changes are kept in this person's history.</span>
		<a class="btn" href="/members/{p.id}">Cancel</a>
		<button class="btn primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
	</div>
</form>
