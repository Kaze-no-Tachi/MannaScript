<script lang="ts">
	/**
	 * Delete a salvation or baptism record. Names the record in the question, and says what else points at
	 * it: a visit marked Saved (it keeps its outcome and loses the link) or a church book entry (it stays).
	 */
	import Modal from './Modal.svelte';
	import { call } from '#lib/api';
	import { fmtDate, fmtDateLong } from '#lib/format';

	let { id = $bindable(null), ondeleted }: { id?: string | null; ondeleted?: () => void } = $props();
	type Info = {
		record: { id: string; type: string; eventDate: string | null; elsewhere: boolean };
		personName: string;
		links: { visits: { id: string; visitDate: string }[]; receivedEntries: { id: string; eventDate: string }[] };
	};
	let info = $state<Info | null>(null);
	let error = $state('');
	let busy = $state(false);

	$effect(() => {
		const rid = id;
		info = null;
		error = '';
		if (!rid) return;
		call<Info>('GET', `/api/v1/spiritual-records/${rid}`).then(
			(r) => (info = r),
			(e) => (error = (e as Error).message)
		);
	});

	let what = $derived(info ? (info.record.type === 'salvation' ? 'salvation' : 'baptism') : '');
	let question = $derived(info ? `Delete ${info.personName}'s ${what}${info.record.eventDate ? `, ${fmtDateLong(info.record.eventDate)}` : ''}?` : '');

	async function remove() {
		if (!id) return;
		busy = true;
		error = '';
		try {
			await call('DELETE', `/api/v1/spiritual-records/${id}`);
			id = null;
			ondeleted?.();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<Modal open={!!id} onclose={() => (id = null)} title="Delete this record?" icon="trash" tint="rk">
	{#if error}<p class="alert error" role="alert">{error}</p>{/if}
	{#if info}
		<p data-testid="delete-question"><strong>{question}</strong></p>
		{#each info.links.visits as v (v.id)}
			<p class="alert warn" data-testid="delete-link">The visit on {fmtDate(v.visitDate)} was marked Saved and created this record. The visit stays, with its outcome, but will no longer point to a salvation record.</p>
		{/each}
		{#each info.links.receivedEntries as r (r.id)}
			<p class="alert warn" data-testid="delete-link">The church book shows them received by experience and baptism on {fmtDate(r.eventDate)}. That entry stays; only this baptism record is deleted, and they will show as "Baptism not recorded".</p>
		{/each}
		<p class="small muted">The deleted record is kept in the history.</p>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (id = null)}>Cancel</button><button class="btn danger" type="button" disabled={busy} onclick={remove}>Delete {what}</button></div>
	{:else if !error}
		<p class="muted">Loading…</p>
	{/if}
</Modal>
