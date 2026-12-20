<script lang="ts">
	/** Give a unit a new envelope number from a date. Gifts already recorded keep the number in use on their date. */
	import Modal from './Modal.svelte';
	import { call } from '#lib/api';
	let { open = $bindable(false), unitId, onsaved }: { open?: boolean; unitId: string; onsaved?: () => void } = $props();
	let error = $state('');
	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			await call('POST', `/api/v1/giving-units/${unitId}/envelopes`, { envelopeNumber: String(fd.get('n')), startDate: String(fd.get('d')) });
			open = false;
			onsaved?.();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<Modal icon="doc" tint="nv" bind:open title="New envelope number">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p class="muted">Gifts already recorded keep the number that was in use on their date.</p>
		<div class="form-grid">
			<div class="field"><label for="ne-n">Envelope number</label><input id="ne-n" name="n" required /></div>
			<div class="field"><label for="ne-d">In use from</label><input id="ne-d" name="d" type="date" required value="{new Date().getFullYear() + 1}-01-01" /></div>
		</div>
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>
