<script lang="ts">
	/**
	 * Write a letter to one person or their household (letters.md). Pick a template from large tiles, then
	 * write: the template's wording already filled in for them, editable for this letter only (the template
	 * is never touched), a personal note, a P.S., and the event fields when the template has them. The real
	 * page shows beside it as they type. Print opens the PDF; Email sends it when the template allows and
	 * there is an address; Save as a new template keeps wording worth reusing (letters.manage).
	 */
	import { page } from '$app/state';
	import { call } from '#lib/api';
	import { fmtDate } from '#lib/format';
	import { MERGE_FIELDS, fieldError, unmerge } from '#lib/letters';
	import Icon from './Icon.svelte';
	import Modal from './Modal.svelte';

	let {
		personId,
		householdId = null,
		name,
		label = 'Write a letter',
		small = false,
		button = true,
		source = 'person',
		onsent
	}: {
		/** The person the letter is for (on a household page, its head). */
		personId: string;
		/** Start addressed to this household (the household page). */
		householdId?: string | null;
		name: string;
		label?: string;
		small?: boolean;
		/** False for a list's row menus: the page keeps one WriteLetter and calls start() (bind:this). */
		button?: boolean;
		source?: string;
		onsent?: () => void;
	} = $props();

	const perms = $derived((page.data.me?.perms as string[] | undefined) ?? []);
	const allowed = $derived(perms.includes('letters.send') && perms.includes('people.view'));

	type Tpl = { id: string; kind: string | null; name: string; allowEmail: boolean; usesEvent: boolean };
	type Choices = { templates: Tpl[]; person: { id: string; name: string; email: string | null; hasAddress: boolean; householdId: string | null; householdName: string | null; householdSize: number }; facts: { firstVisitDate: string | null; lastAttended: string | null }; canManage: boolean; hidden: string[] };
	type Draft = { body: string; greeting: string | null; addressee: string | null; noAddress: boolean; usesEvent: boolean; allowEmail: boolean; email: string | null; hidden: string[]; values: Record<string, string> };

	let open = $state(false);
	let done = $state<null | { kind: 'printed' | 'emailed'; url?: string; to?: string }>(null);
	let step = $state<'pick' | 'write'>('pick');
	let choices = $state<Choices | null>(null);
	let tpl = $state<Tpl | null>(null);
	let per = $state<'person' | 'household'>('person');
	let draft = $state<Draft | null>(null);
	let body = $state('');
	let note = $state('');
	let ps = $state('');
	let event = $state({ name: '', date: '', time: '', place: '' });
	let error = $state('');
	let busy = $state(false);
	let preview = $state<{ pages: number; images: string[]; hidden: string[] } | null>(null);
	let previewError = $state('');
	let previewing = $state(false);
	let saving = $state(false);
	let saveName = $state('');
	let saved = $state('');

	const bodyError = $derived(fieldError(body));
	const edited = $derived(draft !== null && body !== draft.body);
	const target = $derived(per === 'household' && (householdId ?? choices?.person.householdId) ? { householdId: householdId ?? choices!.person.householdId } : { personIds: [personId] });
	const request = $derived({ templateId: tpl?.id, ...target, per, note, ps, event, source, ...(edited ? { body } : {}) });
	const label2 = (k: string) => MERGE_FIELDS.find((f) => f.key === k)?.label.replace(/ \(.*\)$/, '') ?? k;

	export async function start() {
		error = '';
		done = null;
		step = 'pick';
		tpl = null;
		draft = null;
		preview = null;
		saving = false;
		saved = '';
		note = '';
		ps = '';
		event = { name: '', date: '', time: '', place: '' };
		per = householdId ? 'household' : 'person';
		open = true;
		try {
			choices = await call<Choices>('GET', `/api/v1/letters/choices/${personId}`);
		} catch (e) {
			error = (e as Error).message;
		}
	}

	function fact(t: Tpl) {
		if (!choices) return '';
		if (t.kind === 'first_visit') return choices.facts.firstVisitDate ? `First visit: ${fmtDate(choices.facts.firstVisitDate)}` : 'No first visit on file';
		if (t.kind === 'missed_you') return choices.facts.lastAttended ? `Last on the class roll: ${fmtDate(choices.facts.lastAttended)}` : '';
		if (t.kind === 'plain') return 'Letterhead, greeting and signature. You write the rest.';
		return '';
	}

	async function pick(t: Tpl) {
		tpl = t;
		await loadDraft();
		if (draft) step = 'write';
	}

	async function loadDraft() {
		if (!tpl) return;
		error = '';
		busy = true;
		try {
			draft = await call<Draft>('POST', '/api/v1/letters/draft', { templateId: tpl.id, ...target, per, source });
			body = draft.body;
			queuePreview();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}

	let timer: ReturnType<typeof setTimeout> | undefined;
	let seq = 0;
	function queuePreview() {
		clearTimeout(timer);
		timer = setTimeout(runPreview, 600);
	}
	async function runPreview() {
		if (!tpl || bodyError) return;
		const n = ++seq;
		previewing = true;
		try {
			const r = await call<{ pages: number; images: string[]; hidden: string[] }>('POST', '/api/v1/letters/preview', request);
			if (n === seq) {
				preview = r;
				previewError = '';
			}
		} catch (e) {
			if (n === seq) previewError = (e as Error).message;
		} finally {
			if (n === seq) previewing = false;
		}
	}

	async function changePer(v: 'person' | 'household') {
		per = v;
		await loadDraft();
	}

	async function print() {
		error = '';
		if (bodyError) return;
		// Opened now, while the click still counts, so the browser lets it through.
		const w = window.open('', '_blank');
		busy = true;
		try {
			const r = await call<{ pdfUrl: string }>('POST', '/api/v1/letters/batches', request);
			if (w) w.location.href = new URL(r.pdfUrl, location.origin).href;
			open = false;
			done = { kind: 'printed', url: r.pdfUrl };
			onsent?.();
		} catch (e) {
			w?.close();
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}

	async function email() {
		error = '';
		if (bodyError) return;
		busy = true;
		try {
			const r = await call<{ to: string }>('POST', '/api/v1/letters/email', request);
			open = false;
			done = { kind: 'emailed', to: r.to };
			onsent?.();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}

	async function saveTemplate(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		saved = '';
		try {
			const words = draft ? unmerge(body, Object.fromEntries(Object.entries(draft.values).filter(([k]) => !['note'].includes(k)))) : body;
			const t = await call<{ name: string }>('POST', '/api/v1/letters/templates', { name: saveName, body: words, allowEmail: tpl?.allowEmail ?? false });
			saved = `Saved as the template "${t.name}". This person's details were put back as fields.`;
			saving = false;
		} catch (err) {
			error = (err as Error).message;
		}
	}

	/** Wraps the selected words in ** for bold. */
	let area: HTMLTextAreaElement | undefined = $state();
	function bold() {
		if (!area) return;
		const { selectionStart: s, selectionEnd: e } = area;
		body = body.slice(0, s) + '**' + body.slice(s, e) + '**' + body.slice(e);
		queuePreview();
		queueMicrotask(() => area?.setSelectionRange(s + 2, e + 2));
	}
</script>

{#if allowed}
	{#if button}<button class="btn" class:small type="button" onclick={start}><Icon name="mail" size={18} />{label}</button>{/if}

	<Modal bind:open title={step === 'pick' ? `Write a letter to ${name}` : (tpl?.name ?? 'Letter')} subtitle={step === 'pick' ? 'Choose a template' : 'Changes here are for this letter only'} icon="mail" tint="nv">
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		{#if step === 'pick'}
			{#if !choices}<p class="muted">Loading…</p>{:else}
				<div class="tiles" role="list">
					{#each choices.templates as t (t.id)}
						<div role="listitem">
							<button class="tile" type="button" disabled={busy} onclick={() => pick(t)}>
								<span class="tname">{t.name}</span>
								{#if fact(t)}<span class="tfact">{fact(t)}</span>{/if}
							</button>
						</div>
					{/each}
				</div>
			{/if}
		{:else if draft && tpl}
			<div class="write">
				<div class="left">
					{#if choices && choices.person.householdId && choices.person.householdSize > 1}
						<fieldset class="to">
							<legend>To</legend>
							<label><input type="radio" name="wl-per" checked={per === 'person'} onchange={() => changePer('person')} /> {choices.person.name}</label>
							<label><input type="radio" name="wl-per" checked={per === 'household'} onchange={() => changePer('household')} /> The whole household{choices.person.householdName ? ` (${choices.person.householdName})` : ''}</label>
						</fieldset>
					{/if}
					{#if draft.noAddress}<p class="alert warn" role="status">There is no address on file, so this letter can be emailed but not printed for mailing.</p>{/if}
					<p class="small muted">{draft.greeting}</p>
					<div class="field">
						<div class="spread"><label for="wl-body">Letter</label><button class="linkbtn small" type="button" onclick={bold}>Bold</button></div>
						<textarea id="wl-body" bind:this={area} bind:value={body} rows="12" oninput={queuePreview} aria-invalid={bodyError ? 'true' : undefined} aria-describedby="wl-body-h"></textarea>
						{#if bodyError}<span class="err" id="wl-body-h" role="alert">{bodyError}</span>{:else}<span class="hint" id="wl-body-h">A blank line starts a new paragraph. Put **two asterisks** around words to make them bold.</span>{/if}
					</div>
					{#if draft.usesEvent || tpl.usesEvent}
						<div class="form-grid">
							<div class="field"><label for="wl-ev-name">Event</label><input id="wl-ev-name" bind:value={event.name} oninput={queuePreview} placeholder="Fall revival meetings" /></div>
							<div class="field"><label for="wl-ev-date">Date</label><input id="wl-ev-date" bind:value={event.date} oninput={queuePreview} placeholder="Sunday, March 7" /></div>
							<div class="field"><label for="wl-ev-time">Time</label><input id="wl-ev-time" bind:value={event.time} oninput={queuePreview} placeholder="6:00 pm" /></div>
							<div class="field"><label for="wl-ev-place">Place</label><input id="wl-ev-place" bind:value={event.place} oninput={queuePreview} placeholder="In the church auditorium" /></div>
						</div>
					{/if}
					<div class="field"><label for="wl-note">Personal note <span class="muted">(optional)</span></label><textarea id="wl-note" bind:value={note} rows="2" oninput={queuePreview}></textarea></div>
					<div class="field"><label for="wl-ps">P.S. <span class="muted">(optional)</span></label><input id="wl-ps" bind:value={ps} oninput={queuePreview} /></div>
					{#if saving}
						<form class="savebox" onsubmit={saveTemplate}>
							<div class="field"><label for="wl-save">Name for the new template</label><input id="wl-save" bind:value={saveName} required maxlength="80" /></div>
							<div class="row"><button class="btn small" type="button" onclick={() => (saving = false)}>Cancel</button><button class="btn small primary" type="submit">Save template</button></div>
						</form>
					{/if}
					{#if saved}<p class="alert ok" role="status">{saved}</p>{/if}
				</div>
				<div class="right" aria-live="polite">
					<p class="lbl">Preview{#if previewing}<span class="small muted"> updating…</span>{/if}</p>
					{#if previewError}<p class="small err">{previewError}</p>{/if}
					{#if preview}
						{#if preview.pages > 1}<p class="alert warn" data-testid="letter-pages">This letter runs to {preview.pages} pages. Shorten it to fit on one.</p>{/if}
						{#if preview.hidden.length}<p class="small muted" data-testid="letter-hidden">Your role can't see {preview.hidden.map(label2).join(' or ').toLowerCase()}, so {preview.hidden.length === 1 ? 'it prints' : 'they print'} blank.</p>{/if}
						{#each preview.images as src, i (i)}<img class="page" {src} alt="Page {i + 1} of the letter" />{/each}
					{:else if !previewError}<div class="page blank" aria-hidden="true"></div>{/if}
				</div>
			</div>
			<div class="row foot">
				<button class="btn" type="button" onclick={() => (step = 'pick')}>Back</button>
				{#if choices?.canManage && !saving}<button class="btn" type="button" onclick={() => { saveName = `${tpl?.name} (copy)`; saving = true; }}>Save as a new template</button>{/if}
				{#if tpl.allowEmail && draft.email}<button class="btn" type="button" disabled={busy || Boolean(bodyError)} onclick={email}>Email to {draft.email}</button>{/if}
				<button class="btn primary" type="button" disabled={busy || Boolean(bodyError) || draft.noAddress} onclick={print}><Icon name="printer" size={18} />Print</button>
			</div>
		{/if}
	</Modal>

	<Modal open={done !== null} onclose={() => (done = null)} title={done?.kind === 'emailed' ? 'Letter sent' : 'Letter ready'} icon="mail" tint="gn">
		{#if done?.kind === 'emailed'}
			<p role="status">The letter was emailed to {done.to}, with the PDF attached. It is in {name}'s letters and counts as a contact.</p>
		{:else if done}
			<p role="status">The letter opened in a new tab to print. It is in {name}'s letters and counts as a contact.</p>
			<p><a class="btn" href={done.url} target="_blank" rel="noopener">Open the letter again (PDF)</a></p>
		{/if}
		<div class="row foot"><button class="btn primary" type="button" onclick={() => (done = null)}>Done</button></div>
	</Modal>
{/if}

<style>
	.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); gap: .75rem; }
	.tile { width: 100%; min-height: 6rem; display: flex; flex-direction: column; align-items: flex-start; gap: .375rem; padding: 1rem; border-radius: 1rem; border: 1.5px solid var(--fb); background: var(--sf); color: var(--tx); font: inherit; text-align: left; cursor: pointer; }
	.tile:hover, .tile:focus-visible { border-color: var(--pr); background: var(--nvb); }
	.tname { font-weight: 800; font-size: 1.125rem; }
	.tfact { font-size: .9375rem; color: var(--t2); }
	.write { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 1.25rem; }
	@media (max-width: 900px) { .write { grid-template-columns: 1fr; } }
	.left { display: flex; flex-direction: column; gap: 1rem; }
	.right .page { width: 100%; border: 1px solid var(--ln); border-radius: .5rem; background: #fff; display: block; margin-bottom: .75rem; }
	.right .blank { aspect-ratio: 8.5 / 11; }
	.to { display: flex; flex-wrap: wrap; gap: .5rem 1.25rem; border: 0; padding: 0; margin: 0; }
	.to legend { font-weight: 700; margin-bottom: .25rem; }
	.err { color: var(--rk); font-weight: 600; }
	textarea { font-family: inherit; }
	.savebox { border: 1.5px solid var(--fb); border-radius: 1rem; padding: .875rem; }
	:global(dialog:has(.write)) { width: min(72rem, calc(100vw - 2rem)); max-width: none; }
</style>
