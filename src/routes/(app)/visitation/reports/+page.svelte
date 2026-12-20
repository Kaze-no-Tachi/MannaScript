<script lang="ts">
	/**
	 * Visit reports to review: reports sent from visit links. Approve records the visit (a Saved report
	 * also records the salvation), Edit changes it first, Reject drops it. Nothing from a link changes the
	 * church book until a leader approves it.
	 */
	import { invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import { fmtDate } from '#lib/format';
	import { OUTCOMES, OUTCOME_LABEL } from '#lib/visitation';
	import Modal from '#lib/components/Modal.svelte';

	let { data } = $props();
	type R = (typeof data.pending)[number];
	let editing = $state<R | null>(null);
	let error = $state('');
	let msg = $state('');
	const outcomeText = (o: string[]) => o.map((x) => OUTCOME_LABEL[x as keyof typeof OUTCOME_LABEL] ?? x).join(', ');

	async function approve(r: R, edits: Record<string, unknown> = {}) {
		error = '';
		try {
			await call('POST', `/api/v1/visit-reports/${r.id}/approve`, edits);
			msg = `Recorded the visit to ${r.person}.`;
			editing = null;
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	async function reject(r: R) {
		const reason = prompt(`Reject ${r.worker}'s report on ${r.person}? Say why (optional).`);
		if (reason === null) return;
		await call('POST', `/api/v1/visit-reports/${r.id}/reject`, { reason });
		msg = 'Report rejected.';
		await invalidateAll();
	}
	function saveEdit(e: SubmitEvent) {
		e.preventDefault();
		if (!editing) return;
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const s = (k: string) => String(fd.get(k) ?? '');
		approve(editing, { visitDate: s('visitDate'), outcomes: fd.getAll('outcomes').map(String), others: s('others'), note: s('note'), nextStep: s('nextStep'), nextStepDue: s('nextStepDue'), ledBy: s('ledBy') });
	}
</script>

<svelte:head><title>Visit reports to review · MannaScript</title></svelte:head>
<a class="back" href="/visitation">Visitation</a>
<div class="page-head"><h1>Visit reports to review</h1><p>Sent from visit links. They change nothing until you approve them.</p></div>
{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}
{#if error}<p class="alert error" role="alert">{error}</p>{/if}

{#each data.pending as r (r.id)}
	<div class="card rep" data-testid="pending-report">
		<div class="spread"><h2>{r.person}</h2><span class="small muted">from {r.worker}, {fmtDate(r.report.visitDate)}</span></div>
		<p><strong>{outcomeText(r.report.outcomes)}</strong>{#if r.report.others}<span class="small muted"> · with {r.report.others}</span>{/if}</p>
		{#if r.report.outcomes.includes('saved')}<p class="alert ok">Saved{r.report.ledBy ? `, led by ${r.report.ledBy}` : ''}. Approving records the salvation.</p>{/if}
		{#if r.report.note}<p class="note">{r.report.note}</p>{/if}
		{#if r.report.nextStep}<p class="small">Next step: {r.report.nextStep}{r.report.nextStepDue ? `, by ${fmtDate(r.report.nextStepDue)}` : ''} (stays with {r.worker})</p>{/if}
		<div class="row">
			<button class="btn primary" type="button" onclick={() => approve(r)}>Approve</button>
			<button class="btn" type="button" onclick={() => (editing = r)}>Edit</button>
			<button class="btn danger" type="button" onclick={() => reject(r)}>Reject</button>
		</div>
	</div>
{:else}
	<p class="muted">No reports waiting.</p>
{/each}

{#if data.recent.length}
	<h2 class="recent">Recently approved</h2>
	<ul class="small">{#each data.recent as r (r.id)}<li>{r.person}, by {r.worker}, {fmtDate(r.report.visitDate)}: {outcomeText(r.report.outcomes)}</li>{/each}</ul>
{/if}

<Modal icon="walk" tint="nv" open={!!editing} onclose={() => (editing = null)} title="Edit and approve">
	{#if editing}
		{#key editing.id}
			<form class="form-stack" onsubmit={saveEdit}>
				<fieldset>
					<legend>What happened</legend>
					{#each OUTCOMES as o (o)}<label class="checkbox"><input type="checkbox" name="outcomes" value={o} checked={editing.report.outcomes.includes(o)} /> {OUTCOME_LABEL[o]}</label>{/each}
				</fieldset>
				<div class="field"><label for="er-date">Date</label><input id="er-date" name="visitDate" type="date" value={editing.report.visitDate} /></div>
				<div class="field"><label for="er-led">Led to the Lord by (if saved)</label><input id="er-led" name="ledBy" value={editing.report.ledBy ?? ''} /></div>
				<div class="field"><label for="er-oth">Who else went</label><input id="er-oth" name="others" value={editing.report.others ?? ''} /></div>
				<div class="field wide"><label for="er-note">Note</label><textarea id="er-note" name="note" rows="3">{editing.report.note ?? ''}</textarea></div>
				<div class="field"><label for="er-next">Next step</label><input id="er-next" name="nextStep" value={editing.report.nextStep ?? ''} /></div>
				<div class="field"><label for="er-due">By</label><input id="er-due" name="nextStepDue" type="date" value={editing.report.nextStepDue ?? ''} /></div>
				<div class="row foot"><button class="btn" type="button" data-close onclick={() => (editing = null)}>Cancel</button><button class="btn primary" type="submit">Approve</button></div>
			</form>
		{/key}
	{/if}
</Modal>

<style>
	.rep { display: grid; gap: .5rem; margin-bottom: 1rem; }
	.rep h2 { margin: 0; font-size: 1.125rem; }
	.rep p { margin: 0; }
	.note { white-space: pre-wrap; border-left: 3px solid var(--ln); padding-left: .625rem; }
	.recent { font-size: 1rem; margin-top: 2rem; }
</style>
