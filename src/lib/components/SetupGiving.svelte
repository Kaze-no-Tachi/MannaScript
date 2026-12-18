<script lang="ts">
	/** Set up giving for a household or a person: creates the giving unit with a suggested envelope number. */
	import Modal from './Modal.svelte';
	import { call } from '$lib/api';
	type Setup = { suggestedEnvelope: string; household: { id: string; name: string } | null; individual: { personId: string; name: string } | null };
	let { open = $bindable(false), setup, onsaved }: { open?: boolean; setup: Setup; onsaved?: () => void } = $props();
	let as = $state<'household' | 'individual'>('household');
	let error = $state('');
	$effect(() => {
		if (open) as = setup.household ? 'household' : 'individual';
	});
	let name = $derived(as === 'household' ? (setup.household?.name ?? '') : (setup.individual?.name ?? ''));
	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			await call('POST', '/api/v1/giving-units', {
				kind: as,
				householdId: as === 'household' ? setup.household!.id : null,
				personId: as === 'individual' ? setup.individual!.personId : null,
				name: String(fd.get('name')),
				envelopeNumber: String(fd.get('envelope') ?? '').trim() || undefined,
				startDate: `${new Date().getFullYear()}-01-01`
			});
			open = false;
			onsaved?.();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<Modal icon="coins" tint="nv" bind:open title="Set up giving">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		{#if setup.household && setup.individual}
			<fieldset class="stack" style="gap: 6px; border: 0; padding: 0; margin: 0 0 12px">
				<legend class="small" style="font-weight: 600; margin-bottom: 6px">How do they give?</legend>
				<label class="checkbox"><input type="radio" value="household" bind:group={as} /> Give as the household ({setup.household.name})</label>
				<label class="checkbox"><input type="radio" value="individual" bind:group={as} /> Give individually (a working teen, a widow living with family)</label>
			</fieldset>
		{/if}
		{#key as}
			<div class="form-grid">
				<div class="field"><label for="sg-name">Statement name</label><input id="sg-name" name="name" required value={name} /></div>
				<div class="field"><label for="sg-env">Envelope number</label><input id="sg-env" name="envelope" value={setup.suggestedEnvelope} /></div>
			</div>
		{/key}
		<p class="small muted">The envelope number is the next free one; change it if the box has another. Leave it blank for none.</p>
		<button class="btn primary" type="submit">Set up giving</button>
	</form>
</Modal>
