<script lang="ts" module>
	export interface Roll {
		class: { id: string; name: string; room: string | null };
		date: string;
		canEdit: boolean;
		teachers: { name: string; role: string }[];
		students: { personId: string; name: string; present: boolean; child: boolean; parentName: string | null; parentPhone: string | null }[];
		visitors: { personId: string; name: string }[];
		report: { present: number; visitors: number; bibles: number | null; offeringCents: number | null; note: string | null; submittedAt: string | Date } | null;
		missing: { personId: string; name: string; lastPresent: string | null; parentName: string | null; parentPhone: string | null; followUp: boolean }[];
		absentWeeks: number;
	}
</script>

<script lang="ts">
	/**
	 * My class: the teacher's phone view. Take the roll (tap a name), add a visitor, Bibles, the class
	 * offering and a note, then send. Also "Missing lately" with Assign a visit. Used by signed-in teachers
	 * (/sunday-school/my-class) and by passes; `api` is the base for the class's API routes.
	 */
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { call } from '#lib/api';
	import { fmtDate } from '#lib/format';
	import Icon from './Icon.svelte';
	import SendLetters from './SendLetters.svelte';

	let {
		classes,
		roll,
		api = '/api/v1/sunday-school/classes',
		minDate,
		maxDate,
		canAssign = true,
		classUrl
	}: {
		classes: { id: string; name: string; department: string | null }[];
		roll: Roll;
		api?: string;
		minDate: string;
		maxDate: string;
		/** Show Assign a visit on Missing lately (not on a pass). */
		canAssign?: boolean;
		/** Where another class opens (a pass has one page per class); default ?class=<id> here. */
		classUrl?: (id: string) => string;
	} = $props();

	let present = $state<Set<string>>(new Set());
	let visitors = $state<{ personId: string; name: string }[]>([]);
	let bibles = $state('');
	let offering = $state('');
	let note = $state('');
	let status = $state('');
	let error = $state('');
	let busy = $state(false);
	let adding = $state(false);
	let vf = $state({ firstName: '', lastName: '', phone: '', parentName: '' });
	let matches = $state<{ id: string; name: string; household: string | null }[]>([]);
	let assigned = $state<Set<string>>(new Set());

	// Start from what was saved for this class and date.
	$effect.pre(() => {
		const r = roll;
		present = new Set([...r.students.filter((s) => s.present).map((s) => s.personId), ...r.visitors.map((v) => v.personId)]);
		visitors = [...r.visitors];
		bibles = r.report?.bibles != null ? String(r.report.bibles) : '';
		offering = r.report?.offeringCents != null ? (r.report.offeringCents / 100).toFixed(2) : '';
		note = r.report?.note ?? '';
		status = '';
		error = '';
	});

	function toggle(id: string) {
		if (!roll.canEdit) return;
		const next = new Set(present);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		present = next;
	}
	function nav(params: Record<string, string>) {
		const q = new URLSearchParams(page.url.search);
		for (const [k, v] of Object.entries(params)) q.set(k, v);
		goto(`?${q}`, { reset: false });
	}
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	function lookFor() {
		clearTimeout(searchTimer);
		const q = `${vf.firstName} ${vf.lastName}`.trim();
		if (q.length < 3 || !vf.lastName.trim()) {
			matches = [];
			return;
		}
		searchTimer = setTimeout(async () => {
			try {
				matches = await call('GET', `${api}/${roll.class.id}/visitors?q=${encodeURIComponent(q)}`);
			} catch {
				matches = [];
			}
		}, 250);
	}
	async function addVisitor(body: Record<string, unknown>) {
		error = '';
		busy = true;
		try {
			const v = await call<{ personId: string; name: string; created: boolean }>('POST', `${api}/${roll.class.id}/visitors`, { date: roll.date, ...body });
			if (!roll.students.some((s) => s.personId === v.personId) && !visitors.some((x) => x.personId === v.personId)) visitors = [...visitors, { personId: v.personId, name: v.name }];
			present = new Set([...present, v.personId]);
			status = `${v.name} added and marked present.${v.created ? ' The office will see them on the Visitors list.' : ''}`;
			adding = false;
			vf = { firstName: '', lastName: '', phone: '', parentName: '' };
			matches = [];
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	async function send(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		status = '';
		const cents = offering.trim() === '' ? null : Math.round(Number(offering.replace(/[$,\s]/g, '')) * 100);
		if (cents !== null && (!Number.isFinite(cents) || cents < 0)) {
			error = 'Enter the offering as an amount, like 12.50.';
			return;
		}
		busy = true;
		try {
			const r = await call<{ present: number; visitors: number }>('PUT', `${api}/${roll.class.id}/report`, { date: roll.date, present: [...present], bibles: bibles === '' ? null : Number(bibles), offeringCents: cents, note });
			const sent = `Report for ${fmtDate(roll.date)} sent: ${r.present} present${r.visitors ? `, ${r.visitors} ${r.visitors === 1 ? 'visitor' : 'visitors'}` : ''}.`;
			// Reloading the roll resets the form from what was saved; say so after it, not before.
			await invalidateAll();
			status = sent;
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
	async function assign(personId: string, name: string) {
		error = '';
		try {
			await call('POST', `${api}/${roll.class.id}/assign`, { personId });
			assigned = new Set([...assigned, personId]);
			status = `A visit to ${name} is on the follow-up list.`;
		} catch (e) {
			error = (e as Error).message;
		}
	}
	let count = $derived(present.size);
</script>

<div class="myclass">
	<div class="pick">
		{#if classes.length > 1}
			<div class="field"><label for="mc-class">Class</label><select id="mc-class" value={roll.class.id} onchange={(e) => { const id = (e.currentTarget as HTMLSelectElement).value; if (classUrl) goto(classUrl(id)); else nav({ class: id }); }}>{#each classes as c}<option value={c.id}>{c.name}</option>{/each}</select></div>
		{/if}
		<div class="field"><label for="mc-date">Sunday</label><input id="mc-date" type="date" value={roll.date} min={minDate} max={maxDate} onchange={(e) => { const v = (e.currentTarget as HTMLInputElement).value; if (v) nav({ date: v }); }} /></div>
	</div>
	{#if roll.teachers.length}<p class="small muted">{roll.teachers.map((t) => `${t.name} (${t.role.toLowerCase()})`).join(', ')}{roll.class.room ? ` · ${roll.class.room}` : ''}</p>{/if}
	{#if roll.report}<p class="alert info">A report for {fmtDate(roll.date)} was sent: {roll.report.present} present. {roll.canEdit ? 'Sending again replaces it.' : ''}</p>{/if}
	{#if !roll.canEdit}<p class="alert warn">Reports can be changed for the last 14 days only. Ask the Sunday school superintendent.</p>{/if}
	{#if error}<p class="alert error" role="alert">{error}</p>{/if}
	{#if status}<p class="alert ok" role="status">{status}</p>{/if}

	<form onsubmit={send}>
		<h2 class="h">Roll <span class="small muted">{count} present</span></h2>
		<ul class="roll" aria-label="Class roll">
			{#each roll.students as s (s.personId)}
				<li><button type="button" class="tap" aria-pressed={present.has(s.personId)} disabled={!roll.canEdit} onclick={() => toggle(s.personId)}><span class="box" aria-hidden="true">{#if present.has(s.personId)}<Icon name="check" size={22} />{/if}</span><span class="nm">{s.name}</span></button></li>
			{:else}<li class="muted">No students on the roll yet. The superintendent adds them on the class's page.</li>{/each}
		</ul>
		{#if visitors.length}
			<h3 class="h3">Visitors</h3>
			<ul class="roll" aria-label="Visitors">
				{#each visitors as v (v.personId)}
					<li><button type="button" class="tap" aria-pressed={present.has(v.personId)} disabled={!roll.canEdit} onclick={() => toggle(v.personId)}><span class="box" aria-hidden="true">{#if present.has(v.personId)}<Icon name="check" size={22} />{/if}</span><span class="nm">{v.name}</span><span class="chip info">Visitor</span></button></li>
				{/each}
			</ul>
		{/if}
		{#if roll.canEdit}
			{#if adding}
				<fieldset class="visitor">
					<legend>Add a visitor</legend>
					<div class="two">
						<div class="field"><label for="v-first">First name</label><input id="v-first" bind:value={vf.firstName} oninput={lookFor} autocomplete="off" /></div>
						<div class="field"><label for="v-last">Last name</label><input id="v-last" bind:value={vf.lastName} oninput={lookFor} autocomplete="off" /></div>
					</div>
					{#if matches.length}
						<div class="matches" aria-live="polite">
							<p class="small"><strong>Already in the church book?</strong> Tap them so they are not entered twice.</p>
							{#each matches as m (m.id)}<button class="btn small" type="button" disabled={busy} onclick={() => addVisitor({ personId: m.id })}>{m.name}{m.household ? ` (${m.household})` : ''}</button>{/each}
						</div>
					{/if}
					<div class="two">
						<div class="field"><label for="v-phone">Phone <span class="muted">(optional)</span></label><input id="v-phone" type="tel" bind:value={vf.phone} autocomplete="off" /></div>
						<div class="field"><label for="v-parent">Parent's name <span class="muted">(for a child)</span></label><input id="v-parent" bind:value={vf.parentName} autocomplete="off" /></div>
					</div>
					<div class="row"><button class="btn" type="button" onclick={() => { adding = false; matches = []; }}>Cancel</button><button class="btn primary" type="button" disabled={busy || !vf.firstName.trim() || !vf.lastName.trim()} onclick={() => addVisitor({ firstName: vf.firstName, lastName: vf.lastName, phone: vf.phone, parentName: vf.parentName })}>Add new visitor</button></div>
				</fieldset>
			{:else}
				<button class="btn" type="button" onclick={() => (adding = true)}><Icon name="userPlus" size={18} />Add a visitor</button>
			{/if}
		{/if}

		<div class="two nums">
			<div class="field"><label for="mc-bibles">Bibles brought</label><input id="mc-bibles" type="number" inputmode="numeric" min="0" max="10000" bind:value={bibles} disabled={!roll.canEdit} /></div>
			<div class="field"><label for="mc-offering">Class offering</label><input id="mc-offering" inputmode="decimal" placeholder="0.00" bind:value={offering} disabled={!roll.canEdit} aria-describedby="mc-offering-h" /><span class="hint" id="mc-offering-h">For the Sunday school report. The money is counted with the church offering.</span></div>
		</div>
		<div class="field wide"><label for="mc-note">Note <span class="muted">(optional)</span></label><textarea id="mc-note" rows="2" bind:value={note} disabled={!roll.canEdit}></textarea></div>
		{#if roll.canEdit}<button class="btn primary send" type="submit" disabled={busy}>Send the report</button>{/if}
	</form>

	{#if roll.missing.length}
		<section class="missing" aria-labelledby="mc-missing">
			<div class="spread">
				<h2 class="h" id="mc-missing">Missing lately <span class="small muted">absent the last {roll.absentWeeks} Sundays the class reported</span></h2>
				<!-- Only for a signed-in user who may send letters; a pass never can. -->
				{#if canAssign}<SendLetters small source="sunday_school" personIds={roll.missing.map((m) => m.personId)} />{/if}
			</div>
			<ul class="plain">
				{#each roll.missing as m (m.personId)}
					<li>
						<div><strong>{m.name}</strong><div class="small muted">{m.lastPresent ? `Last here ${fmtDate(m.lastPresent)}` : 'Not marked present yet'}{m.parentName ? ` · ${m.parentName}` : ''}{m.parentPhone ? ` · ${m.parentPhone}` : ''}</div></div>
						{#if m.followUp || assigned.has(m.personId)}<span class="chip good">Visit assigned</span>{:else if canAssign}<button class="btn small" type="button" onclick={() => assign(m.personId, m.name)}>Assign a visit<span class="sr-only"> to {m.name}</span></button>{/if}
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</div>

<style>
	.myclass { max-width: 40rem; display: flex; flex-direction: column; gap: 1rem; }
	.pick { display: flex; flex-wrap: wrap; gap: .75rem 1rem; }
	.pick .field { flex: 1 1 11rem; }
	.h { font-size: 1.25rem; margin: .5rem 0 .5rem; }
	.h3 { font-size: 1.0625rem; margin: 1rem 0 .5rem; }
	form { display: flex; flex-direction: column; gap: 1rem; }
	.roll { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .5rem; }
	.tap { width: 100%; display: flex; align-items: center; gap: .875rem; min-height: 3.5rem; padding: .5rem .875rem; border-radius: .875rem; border: 1.5px solid var(--fb); background: var(--sf); color: var(--tx); font: 700 1.125rem var(--font); text-align: left; cursor: pointer; }
	.tap[aria-pressed='true'] { background: var(--okb); border-color: var(--ok); }
	.tap .nm { flex: 1; min-width: 0; overflow-wrap: anywhere; }
	.tap:disabled { cursor: default; opacity: .85; }
	.box { width: 2rem; height: 2rem; border-radius: .5rem; border: 2px solid var(--fb); display: inline-flex; align-items: center; justify-content: center; flex: none; background: var(--sf); color: var(--ok); }
	.tap[aria-pressed='true'] .box { border-color: var(--ok); }
	.two { display: flex; flex-wrap: wrap; gap: .75rem 1rem; }
	.two > .field { flex: 1 1 12rem; }
	.visitor { border: 1.5px solid var(--fb); border-radius: var(--r-card); padding: 1rem; display: flex; flex-direction: column; gap: .875rem; }
	.visitor legend { font-weight: 800; padding: 0 .375rem; }
	.matches { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
	.matches p { flex-basis: 100%; margin: 0; }
	.send { min-height: 3.25rem; font-size: 1.125rem; }
	.missing .plain { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .625rem; }
	.missing li { display: flex; flex-wrap: wrap; gap: .5rem 1rem; align-items: center; justify-content: space-between; background: var(--sf2); border-radius: .875rem; padding: .625rem .875rem; }
</style>
