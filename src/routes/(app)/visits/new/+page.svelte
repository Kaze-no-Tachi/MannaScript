<script lang="ts">
	import { goto } from '$app/navigation';
	import { call, fieldError } from '#lib/api';
	import { OUTCOMES, OUTCOME_LABEL, SOURCES, SOURCE_LABEL } from '#lib/visitation';
	import { fmtDate } from '#lib/format';
	import AssigneePicker from '#lib/components/AssigneePicker.svelte';

	let { data } = $props();
	const todayIso = (() => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	})();
	// The person this visit is for: the page's, until Change clears it to pick someone else.
	let person = $derived(data.person);
	let query = $state('');
	let results = $state<{ id: string; firstName: string; lastName: string; preferredName: string | null; householdName?: string | null }[]>([]);
	let outcomes = $state<string[]>([]);
	/** Who went: visitation workers (person ids). When my user has no person record, "me" goes as the user. */
	let workers = $state<string[]>([]);
	let meAsUser = $state(false);
	// Me, plus my teammates when the stop belongs to my team; again whenever the chosen person changes.
	$effect.pre(() => {
		workers = [...data.defaultWorkers];
		meAsUser = !data.me.personId;
	});
	/** Who went: any member or attender, visitation workers first (they become workers if not already). */
	let workerQuery = $state('');
	let found = $state<{ id: string; name: string; worker: boolean }[]>([]);
	let picked = $state<Record<string, string>>({});
	let wTimer: ReturnType<typeof setTimeout> | undefined;
	function findWorkers() {
		clearTimeout(wTimer);
		const t = workerQuery.trim();
		if (t.length < 2) return (found = []);
		wTimer = setTimeout(async () => {
			const r = await call<{ workers: { id: string; name: string }[]; everyone: { id: string; name: string }[] }>('GET', `/api/v1/visitation/assignable?q=${encodeURIComponent(t)}`);
			found = [...r.workers.map((w) => ({ ...w, worker: true })), ...r.everyone.map((w) => ({ ...w, worker: false }))].slice(0, 10);
		}, 150);
	}
	let workerMatches = $derived(found.filter((w) => !workers.includes(w.id)));
	const workerName = (id: string) => picked[id] ?? data.pickers.workers.find((w) => w.id === id)?.name ?? '';
	let otherWorker = $state('');
	let assurance = $state(true);
	/** Done for now: the visit closes the follow-up (no next step, nobody assigned). */
	let done = $state(false);
	let error = $state('');
	let err: unknown = $state(null);
	let saving = $state(false);
	let saved = $derived(outcomes.includes('saved'));
	let leaders = $derived([...(meAsUser ? [data.me.name] : []), ...workers.map(workerName), ...(otherWorker.trim() ? [otherWorker.trim()] : [])]);
	let timer: ReturnType<typeof setTimeout>;

	function search() {
		clearTimeout(timer);
		timer = setTimeout(async () => {
			if (query.trim().length < 2) return (results = []);
			results = await call('GET', `/api/v1/people?q=${encodeURIComponent(query)}&limit=15`);
		}, 200);
	}
	async function choose(id: string) {
		goto(`/visits/new?person=${id}`, { replace: true }).then(() => (person = data.person));
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		err = null;
		if (!person) {
			error = 'Choose the person first.';
			return;
		}
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const s = (k: string) => String(fd.get(k) ?? '').trim();
		saving = true;
		try {
			await call('POST', '/api/v1/visits', {
				personId: person.id,
				visitDate: s('visitDate') || todayIso,
				outcomes,
				workers: [...(meAsUser ? [{ userId: data.me.id }] : []), ...workers.map((personId) => ({ personId })), ...(otherWorker.trim() ? [{ name: otherWorker.trim() }] : [])],
				source: s('source'),
				note: s('note'),
				nextStep: done ? '' : s('nextStep'),
				nextStepDue: done ? '' : s('nextStepDue'),
				assignee: done ? '' : s('assignee'),
				savedPlace: s('savedPlace'),
				ledBy: s('ledBy'),
				assurance: person.alreadySaved && saved ? assurance : undefined
			});
			await goto(data.back || `/members/${person.id}`);
		} catch (e2) {
			err = e2;
			error = (e2 as Error).message;
			saving = false;
		}
	}
</script>

<svelte:head><title>Record a visit · MannaScript</title></svelte:head>
<a class="back" href={data.back || (person ? `/members/${person.id}` : '/visitors')}>Back</a>
<h1>Record a visit</h1>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}

{#if !person}
	<div class="field big">
		<label for="who-q">Who did you visit?</label>
		<input id="who-q" type="search" bind:value={query} oninput={search} placeholder="Type a name" autocomplete="off" />
	</div>
	<ul class="results">
		{#each results as r}<li><button type="button" class="pick" onclick={() => choose(r.id)}>{r.preferredName ?? r.firstName} {r.lastName}{#if r.householdName}<span class="small muted">{r.householdName}</span>{/if}</button></li>{/each}
	</ul>
{:else}
	<form class="stack" onsubmit={submit} novalidate data-guard>
		<div class="card who">
			<div><strong>{person.name}</strong>{#if person.householdName}<div class="small muted">{person.householdName}</div>{/if}</div>
			{#if !data.person || data.person.id !== person.id}<button class="linkbtn" type="button" onclick={() => (person = null)}>Change</button>{/if}
		</div>

		<fieldset>
			<legend>What happened?</legend>
			<div class="ticks">
				{#each OUTCOMES as o}
					<label class="tick" class:on={outcomes.includes(o)}><input type="checkbox" value={o} bind:group={outcomes} /> {OUTCOME_LABEL[o]}</label>
				{/each}
			</div>
			<span class="err">{fieldError(err, 'outcomes')}</span>
		</fieldset>

		{#if saved}
			<fieldset class="savedbox">
				<legend>Saved</legend>
				{#if person.alreadySaved}
					<p>{person.name} already has a salvation record{person.alreadySaved.date ? ` (${fmtDate(person.alreadySaved.date)})` : ''}. A second one will not be made.</p>
					<div role="radiogroup" aria-label="Was this a profession of assurance?" class="ticks">
						<label class="tick" class:on={assurance}><input type="radio" name="assurance" checked={assurance} onchange={() => (assurance = true)} /> Profession of assurance</label>
						<label class="tick" class:on={!assurance}><input type="radio" name="assurance" checked={!assurance} onchange={() => (assurance = false)} /> Not assurance (note it below)</label>
					</div>
				{:else}
					<p class="small muted">This records their salvation with the date of this visit.</p>
					<div class="form-grid">
						<div class="field"><label for="ledBy">Led to the Lord by</label><select id="ledBy" name="ledBy">{#each leaders as l}<option value={l}>{l}</option>{/each}</select></div>
						<div class="field"><label for="savedPlace">Place</label><input id="savedPlace" name="savedPlace" value="Visitation" /></div>
					</div>
				{/if}
			</fieldset>
		{/if}

		<fieldset>
			<legend>Who went</legend>
			<div class="ticks">
				{#if meAsUser}<label class="tick on"><input type="checkbox" bind:checked={meAsUser} /> {data.me.name} (me)</label>{/if}
				{#each workers as id (id)}<label class="tick on"><input type="checkbox" checked onchange={() => (workers = workers.filter((x) => x !== id))} /> {workerName(id)}{id === data.me.personId ? ' (me)' : ''}</label>{/each}
			</div>
			<div class="field big" style="margin-top: 10px"><label for="wq">Add someone who went</label><input id="wq" type="search" bind:value={workerQuery} oninput={findWorkers} autocomplete="off" placeholder="Type a name" /></div>
			{#if workerMatches.length}
				<ul class="results">{#each workerMatches as w (w.id)}<li><button type="button" class="pick" onclick={() => { picked = { ...picked, [w.id]: w.name }; workers = [...workers, w.id]; workerQuery = ''; found = []; }}>{w.name}{#if !w.worker}<span class="small muted">Not yet a visitation worker</span>{/if}</button></li>{/each}</ul>
			{/if}
			<div class="field" style="margin-top: 10px"><label for="other">Someone else (name)</label><input id="other" bind:value={otherWorker} autocomplete="off" /></div>
		</fieldset>

		<div class="form-grid">
			<div class="field big"><label for="visitDate">Date</label><input id="visitDate" name="visitDate" type="date" value={todayIso} /></div>
			<div class="field big"><label for="source">How</label><select id="source" name="source">{#each SOURCES as s}<option value={s}>{SOURCE_LABEL[s]}</option>{/each}</select></div>
		</div>
		<div class="field big"><label for="note">Note</label><textarea id="note" name="note" rows="3"></textarea></div>
		<fieldset>
			<legend>Next step</legend>
			<label class="tick" class:on={done} style="margin-bottom: 10px"><input type="checkbox" bind:checked={done} /> Done for now: no next step</label>
			<div class="form-grid" hidden={done}>
				<div class="field big"><label for="nextStep">What next</label><input id="nextStep" name="nextStep" value={person.followUpStep ?? ''} placeholder="for example Call before Sunday" /></div>
				<div class="field big"><label for="nextStepDue">By</label><input id="nextStepDue" name="nextStepDue" type="date" value={person.followUpDue ?? ''} /></div>
				<div class="field big"><label for="assignee">Who follows up</label>{#key person.id}<AssigneePicker id="assignee" big value={person.assignee ?? (data.me.personId ? `person:${data.me.personId}` : '')} label={person.assignee ? (person.assigneeName ?? '') : data.me.name} nobody="Nobody yet" />{/key}</div>
			</div>
		</fieldset>
		<button class="btn primary big-btn" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save visit'}</button>
	</form>
{/if}

<style>
	.ticks { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 8px; }
	.tick { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 12px; border: 1.5px solid var(--fb); border-radius: var(--r-ctl); background: var(--sf); color: var(--tx); font-size: 1rem; cursor: pointer; }
	.tick.on { border-color: var(--pr); background: var(--pt); }
	.tick input { width: 22px; height: 22px; }
	.big input, .big select, .big textarea { min-height: 48px; font-size: 1rem; }
	.big-btn { min-height: 52px; font-size: 1rem; width: 100%; max-width: 420px; }
	.who { display: flex; justify-content: space-between; align-items: center; padding: 14px 16px; }
	.savedbox { border-color: var(--ok); }
	.results { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
	.pick { width: 100%; text-align: left; min-height: 52px; padding: 8px 14px; border: 1.5px solid var(--fb); border-radius: var(--r-ctl); background: var(--sf); color: var(--tx); font: 600 1rem var(--font); display: flex; flex-direction: column; cursor: pointer; }
	.err { min-height: 1em; font-size: .8125rem; color: var(--rk); }
</style>
