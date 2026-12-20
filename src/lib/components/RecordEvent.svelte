<script lang="ts">
	import Icon from '$lib/components/Icon.svelte';
	/**
	 * Record an event: one dialog for everything that happens to a person on a date. Saved and Baptized
	 * (spiritual.edit), and the church book entries (people.edit). Received by experience and baptism also
	 * records the baptism and, if known, the salvation. Groups show only when the user may record them; the
	 * server checks each record again.
	 */
	import Modal from './Modal.svelte';
	import { call } from '$lib/api';
	import { fmtDate } from '$lib/format';
	import { EVENT_LABEL, RECEIVED_TYPES, DISMISSED_TYPES } from '$lib/churchbook';

	type Preselect = '' | 'spiritual' | 'saved' | 'baptized' | 'dismissed_letter' | (typeof RECEIVED_TYPES)[number];
	/** A salvation or baptism to edit: the dialog opens on that record's fields, prefilled, and saves with PATCH. */
	type EditRecord = { id: string; type: string; eventDate: string | null; place: string | null; byWhom: string | null; notes: string | null; elsewhere: boolean };
	let { open = $bindable(false), personId, personName, preselect = '', edit = null, onsaved }: { open?: boolean; personId: string; personName: string; preselect?: Preselect; edit?: EditRecord | null; onsaved?: (r: Result) => void } = $props();

	type Context = { can: { people: boolean; spiritual: boolean }; salvation: { id: string; date: string | null } | null; baptismHere: { id: string; date: string | null } | null; anyBaptism: boolean };
	type Result = { baptismPending: boolean; existingBaptism: { id: string; date: string | null } | null };
	let ctx = $state<Context | null>(null);
	let kind = $state('');
	let error = $state('');
	let busy = $state(false);
	let elsewhere = $state(false);
	let accepted = $state(true);
	let letterBaptism = $state(false);
	let letterAccepted = $state(true);
	let pending = $state('');

	$effect(() => {
		if (!open) return;
		error = '';
		pending = '';
		ctx = null;
		if (edit) {
			kind = edit.type === 'salvation' ? 'saved' : 'baptized';
			elsewhere = edit.elsewhere;
			return;
		}
		call<Context>('GET', `/api/v1/people/${personId}/events/context`).then((c) => {
			ctx = c;
			kind = preselect === 'spiritual' ? (c.can.spiritual ? (c.salvation ? 'baptized' : 'saved') : '') : preselect || '';
			elsewhere = false;
			letterBaptism = false;
		});
	});

	const SPIRITUAL = [
		['saved', 'Saved'],
		['baptized', 'Baptized']
	] as const;
	let isLetter = $derived(kind === 'received_letter' || kind === 'dismissed_letter' || kind === 'letter_requested');
	let isMembership = $derived(kind !== '' && kind !== 'saved' && kind !== 'baptized');

	async function saveEdit(e: SubmitEvent) {
		e.preventDefault();
		if (!edit) return;
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const s = (k: string) => String(fd.get(k) ?? '');
		const body: Record<string, unknown> = { eventDate: s('date'), byWhom: s('byWhom'), notes: s('notes') };
		if (edit.type === 'salvation') body.place = s('place');
		else Object.assign(body, { elsewhere, place: s('church') });
		busy = true;
		try {
			await call('PATCH', `/api/v1/spiritual-records/${edit.id}`, body);
			onsaved?.({ baptismPending: false, existingBaptism: null });
			open = false;
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		if (!kind) {
			error = 'Pick what happened.';
			return;
		}
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const s = (k: string) => String(fd.get(k) ?? '');
		const body: Record<string, unknown> = { kind, eventDate: s('date'), notes: s('notes') };
		if (kind === 'saved') Object.assign(body, { place: s('place'), byWhom: s('byWhom') });
		if (kind === 'baptized') Object.assign(body, { elsewhere, accepted: elsewhere ? accepted : null, place: elsewhere ? s('church') : '', byWhom: s('byWhom') });
		if (isMembership) Object.assign(body, { church: s('church'), businessMeetingDate: s('meeting') });
		if (kind === 'received_experience_baptism' && ctx?.can.spiritual) {
			body.baptism = { eventDate: s('bDate'), byWhom: s('bBy') };
			if (!ctx.salvation) body.salvation = { eventDate: s('sDate'), byWhom: s('sBy') };
		}
		if ((kind === 'received_letter' || kind === 'received_statement') && letterBaptism) body.baptismElsewhere = { church: s('lbChurch'), accepted: letterAccepted };
		busy = true;
		try {
			const r = await call<Result>('POST', `/api/v1/people/${personId}/events`, body);
			onsaved?.(r);
			if (r.baptismPending) pending = 'Saved. The baptism still needs to be recorded by someone who keeps spiritual records; until then they are on the needs-baptism list.';
			else open = false;
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<Modal bind:open title={edit ? (edit.type === 'salvation' ? 'Edit salvation' : 'Edit baptism') : 'Record an event'} subtitle={edit ? `Changes ${personName}'s record. The change is kept in the history.` : `Adds a dated entry to ${personName}'s record.`} icon={edit ? 'water' : 'book'} tint={edit ? 'gd' : 'gn'}>
	{#if edit}
		{#key edit.id}
			<form onsubmit={saveEdit} novalidate data-testid="edit-spiritual">
				{#if error}<p class="alert error" role="alert">{error}</p>{/if}
				<div class="form-grid">
					<div class="field mid"><label for="re-date">Date</label><input id="re-date" name="date" type="date" value={edit.eventDate ?? ''} /></div>
				</div>
				{#if edit.type === 'salvation'}
					<div class="field wide"><label for="re-place">Place</label><input id="re-place" name="place" value={edit.place ?? ''} placeholder="for example Sunday evening service, visitation, home" /></div>
					<div class="field"><label for="re-by">Led to the Lord by</label><input id="re-by" name="byWhom" value={edit.byWhom ?? ''} /></div>
				{:else}
					<fieldset>
						<legend>Where</legend>
						<div class="choicegrid">
							<label class="choice"><input type="radio" name="where" checked={!elsewhere} onchange={() => (elsewhere = false)} /> At this church</label>
							<label class="choice"><input type="radio" name="where" checked={elsewhere} onchange={() => (elsewhere = true)} /> At another church</label>
						</div>
					</fieldset>
					<div class="field wide"><label for="re-church">Church</label><input id="re-church" name="church" value={edit.place ?? ''} /></div>
					<div class="field"><label for="re-bby">Baptized by</label><input id="re-bby" name="byWhom" value={edit.byWhom ?? ''} /></div>
				{/if}
				<div class="field wide"><label for="re-notes">Notes</label><input id="re-notes" name="notes" value={edit.notes ?? ''} aria-describedby="re-notes-h" /><span class="hint" id="re-notes-h">Optional</span></div>
				<div class="row foot"><button class="btn" type="button" onclick={() => (open = false)}>Cancel</button><button class="btn primary" type="submit" disabled={busy}>Save</button></div>
			</form>
		{/key}
	{:else if !ctx}
		<p class="muted">Loading…</p>
	{:else if pending}
		<p class="alert warn" role="status">{pending}</p>
		<div class="row foot"><button class="btn primary" type="button" onclick={() => (open = false)}>Done</button></div>
	{:else}
		<form onsubmit={save} novalidate>
			{#if error}<p class="alert error" role="alert">{error}</p>{/if}
			<fieldset>
				<legend>What happened</legend>
				{#if ctx.can.spiritual}
					<p class="grp">Spiritual</p>
					<div class="choicegrid">
						{#each SPIRITUAL as [v, label]}
							<label class="choice"><input type="radio" name="kind" value={v} bind:group={kind} disabled={v === 'saved' && !!ctx.salvation} /> {label}{#if v === 'saved' && ctx.salvation}<span class="small muted">(on {fmtDate(ctx.salvation.date, 'file')})</span>{/if}</label>
						{/each}
					</div>
				{/if}
				{#if ctx.can.people}
					<p class="grp">Received</p>
					<div class="choicegrid">{#each RECEIVED_TYPES as t}<label class="choice"><input type="radio" name="kind" value={t} bind:group={kind} /> {EVENT_LABEL[t].replace(/^Received /, '')}</label>{/each}</div>
					<p class="grp">Dismissed</p>
					<div class="choicegrid">{#each DISMISSED_TYPES as t}<label class="choice"><input type="radio" name="kind" value={t} bind:group={kind} /> {EVENT_LABEL[t].replace(/^Dismissed /, '')}</label>{/each}</div>
					<p class="grp">Other</p>
					<div class="choicegrid"><label class="choice"><input type="radio" name="kind" value="letter_requested" bind:group={kind} /> {EVENT_LABEL.letter_requested}</label></div>
				{/if}
			</fieldset>

			{#if kind}
				<div class="form-grid">
					<div class="field mid"><label for="re-date">Date</label><input id="re-date" name="date" type="date" required /></div>
					{#if isMembership}<div class="field mid"><label for="re-meeting">Business meeting</label><input id="re-meeting" name="meeting" type="date" aria-describedby="re-meeting-h" /><span class="hint" id="re-meeting-h">Optional</span></div>{/if}
				</div>
			{/if}

			{#if kind === 'saved'}
				<div class="field wide"><label for="re-place">Place</label><input id="re-place" name="place" placeholder="for example Sunday evening service, visitation, home" /></div>
				<div class="field"><label for="re-by">Led to the Lord by</label><input id="re-by" name="byWhom" /></div>
			{:else if kind === 'baptized'}
				<fieldset>
					<legend>Where</legend>
					<div class="choicegrid">
						<label class="choice"><input type="radio" name="where" checked={!elsewhere} onchange={() => (elsewhere = false)} /> At this church</label>
						<label class="choice"><input type="radio" name="where" checked={elsewhere} onchange={() => (elsewhere = true)} /> At another church</label>
					</div>
				</fieldset>
				{#if !elsewhere && ctx.baptismHere}<p class="alert warn">Already baptized here{ctx.baptismHere.date ? ` on ${fmtDate(ctx.baptismHere.date)}` : ''}. That record is in Spiritual records.</p>{/if}
				{#if elsewhere}
					<div class="field wide"><label for="re-church">Which church</label><input id="re-church" name="church" placeholder="for example Calvary Baptist Church, Henderson, KY" /></div>
					<fieldset>
						<legend>Is this baptism accepted?</legend>
						<div class="choicegrid">
							<label class="choice"><input type="radio" name="acc" checked={accepted} onchange={() => (accepted = true)} /> Accepted (a church of like faith)</label>
							<label class="choice"><input type="radio" name="acc" checked={!accepted} onchange={() => (accepted = false)} /> Needs baptism here</label>
						</div>
					</fieldset>
				{/if}
				<div class="field"><label for="re-bby">Baptized by</label><input id="re-bby" name="byWhom" /></div>
			{:else if isMembership && isLetter}
				<div class="field wide"><label for="re-church">{kind === 'dismissed_letter' ? 'To which church' : 'From which church'}</label><input id="re-church" name="church" placeholder="for example Calvary Baptist Church, Henderson, KY" /></div>
			{/if}

			{#if kind === 'received_experience_baptism'}
				{#if ctx.can.spiritual}
					<details class="mo" open>
						<summary><span class="cv" aria-hidden="true"><Icon name="chevron" size={14} /></span>Baptism</summary>
						<div class="mo-body form-stack">
							{#if ctx.baptismHere}
								<p data-testid="already-baptized">Already baptized here{ctx.baptismHere.date ? ` on ${fmtDate(ctx.baptismHere.date)}` : ''}. That record is used; no second baptism is recorded. <a href="/members/{personId}#spiritual">See the record</a></p>
							{:else}
								<div class="form-grid">
									<div class="field mid"><label for="re-bdate">Baptism date</label><input id="re-bdate" name="bDate" type="date" aria-describedby="re-bdate-h" /><span class="hint" id="re-bdate-h">Blank means the day they were received</span></div>
									<div class="field"><label for="re-bby2">Baptized by</label><input id="re-bby2" name="bBy" /></div>
								</div>
							{/if}
						</div>
					</details>
					{#if !ctx.salvation}
						<details class="mo" open>
							<summary><span class="cv" aria-hidden="true"><Icon name="chevron" size={14} /></span>Salvation<span class="small muted" style="font-weight: 500">Optional</span></summary>
							<div class="mo-body form-stack">
								<p class="small muted">Leave blank if you don't know.</p>
								<div class="form-grid">
									<div class="field mid"><label for="re-sdate">Saved on</label><input id="re-sdate" name="sDate" type="date" /></div>
									<div class="field"><label for="re-sby">Led to the Lord by</label><input id="re-sby" name="sBy" /></div>
								</div>
							</div>
						</details>
					{/if}
				{:else}
					<p class="alert info">The baptism needs to be recorded by someone who keeps spiritual records. Until then, {personName} shows on the needs-baptism list.</p>
				{/if}
			{/if}

			{#if (kind === 'received_letter' || kind === 'received_statement') && ctx.can.spiritual && !ctx.anyBaptism}
				<label class="checkbox"><input type="checkbox" bind:checked={letterBaptism} /> Baptized at another church (optional)</label>
				{#if letterBaptism}
					<div class="field wide"><label for="re-lbchurch">Which church</label><input id="re-lbchurch" name="lbChurch" /></div>
					<div class="choicegrid">
						<label class="choice"><input type="radio" name="lbacc" checked={letterAccepted} onchange={() => (letterAccepted = true)} /> Accepted (a church of like faith)</label>
						<label class="choice"><input type="radio" name="lbacc" checked={!letterAccepted} onchange={() => (letterAccepted = false)} /> Needs baptism here</label>
					</div>
				{/if}
			{/if}

			{#if kind}<div class="field wide"><label for="re-notes">Notes</label><input id="re-notes" name="notes" aria-describedby="re-notes-h" /><span class="hint" id="re-notes-h">Optional</span></div>{/if}
			<div class="row foot"><button class="btn" type="button" onclick={() => (open = false)}>Cancel</button><button class="btn primary" type="submit" disabled={busy || !kind}>Save</button></div>
		</form>
	{/if}
</Modal>

<style>
	.grp { margin: .75rem 0 .375rem; font-size: .9375rem; font-weight: 700; color: var(--mu); }
	.grp:first-of-type { margin-top: 0; }
	.choicegrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: .5rem; }
	.choice:has(input:disabled) { opacity: .6; cursor: not-allowed; }
</style>
