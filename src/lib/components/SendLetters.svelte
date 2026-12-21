<script lang="ts">
	/**
	 * Send a letter to many (letters.md): the people of a list, a saved list or a report. Pick the template,
	 * one note for all (or none), one letter per household (the default) or per person, and get one PDF with
	 * every letter in address order, with matching Avery 5160 labels if wanted. People with no address are
	 * listed and left out, with a link to fix each one.
	 */
	import { page } from '$app/state';
	import { call } from '#lib/api';
	import { EVENT_KEYS, MERGE_FIELDS } from '#lib/letters';
	import Icon from './Icon.svelte';
	import Modal from './Modal.svelte';

	let {
		personIds = [],
		listId = null,
		reportId = null,
		source,
		label = 'Send a letter',
		small = false,
		count = null
	}: {
		personIds?: string[];
		listId?: string | null;
		reportId?: string | null;
		/** Where it was made from, for the log: visitors, members, list, report, follow_up, sunday_school. */
		source: string;
		label?: string;
		small?: boolean;
		/** How many people, for the dialog's subtitle (personIds.length when not given). */
		count?: number | null;
	} = $props();

	const perms = $derived((page.data.me?.perms as string[] | undefined) ?? []);
	const allowed = $derived(perms.includes('letters.send') && perms.includes('people.view'));
	const n = $derived(count ?? personIds.length);
	const empty = $derived(!listId && !reportId && personIds.length === 0);

	type Tpl = { id: string; kind: string | null; name: string; usesEvent: boolean };
	type Result = { id: string; template: string; letters: number; skipped: { id: string; name: string; reason: string }[]; pdfUrl: string; labelsUrl: string };
	let open = $state(false);
	let templates = $state<Tpl[]>([]);
	let templateId = $state('');
	let per = $state<'household' | 'person'>('household');
	let note = $state('');
	let ps = $state('');
	let labels = $state(false);
	let event = $state({ name: '', date: '', time: '', place: '' });
	let error = $state('');
	let busy = $state(false);
	let result = $state<Result | null>(null);
	const tpl = $derived(templates.find((t) => t.id === templateId) ?? null);
	const eventLabel = (k: string) => MERGE_FIELDS.find((f) => f.key === k)!.label.replace(/^Event /, '').replace(/^./, (c) => c.toUpperCase());

	async function start() {
		error = '';
		result = null;
		note = '';
		ps = '';
		labels = false;
		per = 'household';
		event = { name: '', date: '', time: '', place: '' };
		open = true;
		try {
			templates = (await call<Tpl[]>('GET', '/api/v1/letters/templates')).filter((t) => t.kind !== 'plain');
			templateId = templates[0]?.id ?? '';
		} catch (e) {
			error = (e as Error).message;
		}
	}

	async function make(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		busy = true;
		try {
			const who = listId ? { listId } : reportId ? { reportId } : { personIds };
			result = await call<Result>('POST', '/api/v1/letters/batches', { templateId, ...who, per, note, ps, event, source });
			open = false;
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

{#if allowed}
	<button class="btn" class:small type="button" disabled={empty} onclick={start}><Icon name="mail" size={18} />{label}</button>
	<Modal bind:open title="Send a letter" subtitle={listId || reportId ? 'To everyone on this list' : `To ${n} ${n === 1 ? 'person' : 'people'}`} icon="mail" tint="nv">
		<form onsubmit={make}>
			{#if error}<p class="alert error" role="alert">{error}</p>{/if}
			<div class="field">
				<label for="sl-tpl">Template</label>
				<select id="sl-tpl" bind:value={templateId} required>{#each templates as t (t.id)}<option value={t.id}>{t.name}</option>{/each}</select>
			</div>
			<fieldset class="per">
				<legend>Letters</legend>
				<label><input type="radio" name="sl-per" value="household" bind:group={per} /> One per household</label>
				<label><input type="radio" name="sl-per" value="person" bind:group={per} /> One per person</label>
			</fieldset>
			{#if tpl?.usesEvent}
				<div class="form-grid">
					{#each EVENT_KEYS as k (k)}
						{@const key = k.replace('event_', '') as 'name' | 'date' | 'time' | 'place'}
						<div class="field"><label for="sl-{k}">{eventLabel(k)}</label><input id="sl-{k}" bind:value={event[key]} /></div>
					{/each}
				</div>
			{/if}
			<div class="field"><label for="sl-note">A note for every letter <span class="muted">(optional)</span></label><textarea id="sl-note" bind:value={note} rows="2"></textarea></div>
			<div class="field"><label for="sl-ps">P.S. <span class="muted">(optional)</span></label><input id="sl-ps" bind:value={ps} /></div>
			<label class="checkbox"><input type="checkbox" bind:checked={labels} /> <span>Also make mailing labels (Avery 5160), for envelopes without a window</span></label>
			<p class="small muted">One PDF with every letter, in ZIP code order. The letters are logged on each person's page when the PDF is made.</p>
			<div class="row foot"><button class="btn" type="button" data-close onclick={() => (open = false)}>Cancel</button><button class="btn primary" type="submit" disabled={busy || !templateId}>Make the letters</button></div>
		</form>
	</Modal>

	<Modal open={result !== null} onclose={() => (result = null)} title="Letters ready" icon="mail" tint="gn">
		{#if result}
			<p role="status" data-testid="letters-ready">{result.letters} {result.letters === 1 ? 'letter' : 'letters'} from "{result.template}".</p>
			<div class="row">
				<a class="btn primary" href={result.pdfUrl} target="_blank" rel="noopener"><Icon name="printer" size={18} />Open the letters (PDF)</a>
				{#if labels}<a class="btn" href={result.labelsUrl} target="_blank" rel="noopener">Labels (PDF)</a>{/if}
			</div>
			{#if result.skipped.length}
				<p class="lbl" style="margin-top: 1rem">Left out ({result.skipped.length})</p>
				<ul class="skipped" data-testid="letters-skipped">
					{#each result.skipped as s (s.id)}<li><a href="/members/{s.id}{s.reason === 'No address on file' ? '/edit#address' : ''}">{s.name}</a> <span class="small muted">{s.reason}</span></li>{/each}
				</ul>
			{/if}
			<div class="row foot"><button class="btn" type="button" onclick={() => (result = null)}>Done</button></div>
		{/if}
	</Modal>
{/if}

<style>
	.per { display: flex; flex-wrap: wrap; gap: .5rem 1.25rem; border: 0; padding: 0; margin: 0; }
	.per legend { font-weight: 700; margin-bottom: .25rem; }
	.skipped { margin: .25rem 0 0; padding-left: 1.25rem; }
	.skipped li { margin: .25rem 0; }
</style>
