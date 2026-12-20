<script lang="ts" module>
	export interface CountFormData {
		date: string;
		today: string;
		services: { id: string; name: string; weekday: number; time: string; sundaySchool: boolean; active: boolean }[];
		defaultServiceId: string | null;
		counts: {
			id: string;
			serviceId: string | null;
			specialName: string | null;
			date: string;
			total: number;
			children: number | null;
			visitors: number | null;
			note: string | null;
			enteredBy: string | null;
			editedBy: string | null;
		}[];
		sundaySchool: { total: number; classes: number };
	}
</script>

<script lang="ts">
	/**
	 * The count form: an usher at the back of the room enters one number. Phone first (400px): the date
	 * (today), the service (the one nearest now), one big field for the total, and two smaller optional
	 * fields (children, visitors) and a note. Choosing a service that already has a count that day loads it
	 * for correcting. Sunday school shows the class reports' total instead, once any class has reported.
	 *
	 * Used by /attendance (signed in) and by an usher's pass: `loadUrl` and `saveUrl` say where to read and save.
	 */
	import { call, fieldError } from '#lib/api';
	import { fmtDateLong } from '#lib/format';
	import { fmtTime, WEEKDAYS } from '#lib/attendance';

	let { form: initial, loadUrl = '/api/v1/attendance', saveUrl = '/api/v1/attendance/counts' }: { form: CountFormData; loadUrl?: string; saveUrl?: string } = $props();

	const OTHER = 'other';
	// Writable deriveds: they follow the page's data, and the form changes them locally.
	let form = $derived<CountFormData>(initial);
	let date = $derived(initial.date);
	let service = $derived(initial.defaultServiceId ?? initial.services[0]?.id ?? OTHER);
	let special = $state('');
	let saved = $state('');
	let err = $state<unknown>(null);
	let busy = $state(false);

	const chosen = $derived(form.services.find((s) => s.id === service) ?? null);
	const existing = $derived(
		service === OTHER
			? form.counts.find((c) => !c.serviceId && special.trim() && c.specialName?.toLowerCase() === special.trim().toLowerCase())
			: form.counts.find((c) => c.serviceId === service)
	);
	// A service (or date) that already has a count loads it, so saving corrects it.
	let total = $derived(existing ? String(existing.total) : '');
	let children = $derived(existing?.children != null ? String(existing.children) : '');
	let visitors = $derived(existing?.visitors != null ? String(existing.visitors) : '');
	let note = $derived(existing?.note ?? '');
	const fromClasses = $derived(Boolean(chosen?.sundaySchool && form.sundaySchool.classes > 0));
	const label = (id: string | null, name: string | null) => (id ? (form.services.find((s) => s.id === id)?.name ?? 'A service') : (name ?? 'Other'));

	function pick(id: string) {
		service = id;
		saved = '';
		err = null;
	}
	async function changeDate() {
		saved = '';
		err = null;
		try {
			form = await call<CountFormData>('GET', `${loadUrl}?date=${encodeURIComponent(date)}`);
		} catch (e) {
			err = e;
		}
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		err = null;
		saved = '';
		try {
			const wasEdit = Boolean(existing);
			await call('POST', saveUrl, {
				date,
				serviceId: service === OTHER ? null : service,
				specialName: service === OTHER ? special : null,
				total,
				children,
				visitors,
				note
			});
			const what = service === OTHER ? special.trim() : chosen?.name;
			saved = `${wasEdit ? 'Changed' : 'Saved'}: ${total} at ${what}, ${fmtDateLong(date)}.`;
			form = await call<CountFormData>('GET', `${loadUrl}?date=${encodeURIComponent(date)}`);
		} catch (e2) {
			err = e2;
		} finally {
			busy = false;
		}
	}
	const message = $derived(err ? (err as Error).message : '');
</script>

<form class="count card" onsubmit={save} aria-label="Record a count" data-guard>
	{#if saved}<p class="alert ok" role="status">{saved}</p>{/if}
	{#if message}<p class="alert error" role="alert">{message}</p>{/if}

	<div class="field">
		<label for="ct-date">Date</label>
		<input id="ct-date" type="date" bind:value={date} max={form.today} required onchange={changeDate} />
	</div>

	<fieldset>
		<legend>Service</legend>
		<div class="choices">
			{#each form.services as s (s.id)}
				<label class="choice" class:on={service === s.id}>
					<input type="radio" name="service" value={s.id} checked={service === s.id} onchange={() => pick(s.id)} />
					<span><strong>{s.name}</strong><span class="small muted">{WEEKDAYS[s.weekday]} {fmtTime(s.time)}{form.counts.some((c) => c.serviceId === s.id) ? ' · counted' : ''}</span></span>
				</label>
			{/each}
			<label class="choice" class:on={service === OTHER}>
				<input type="radio" name="service" value={OTHER} checked={service === OTHER} onchange={() => pick(OTHER)} />
				<span><strong>Other</strong><span class="small muted">A special meeting: a revival night, a fellowship</span></span>
			</label>
		</div>
	</fieldset>

	{#if service === OTHER}
		<div class="field">
			<label for="ct-special">Name of the meeting</label>
			<input id="ct-special" bind:value={special} maxlength="80" required />
			{#if fieldError(err, 'specialName', 'serviceId')}<span class="err">{fieldError(err, 'specialName', 'serviceId')}</span>{/if}
		</div>
	{/if}

	{#if fromClasses}
		<div class="from-classes" data-testid="ss-reported">
			<div class="lbl">Sunday school, from the class reports</div>
			<div class="v">{form.sundaySchool.total}</div>
			<p class="small muted">{form.sundaySchool.classes} {form.sundaySchool.classes === 1 ? 'class has' : 'classes have'} reported, so there is nothing to count here.</p>
		</div>
	{:else}
		<div class="field">
			<label for="ct-total">Total here</label>
			<input id="ct-total" class="big" type="number" inputmode="numeric" min="0" max="100000" step="1" bind:value={total} required aria-describedby="ct-total-h" />
			<span class="hint" id="ct-total-h">Everyone in the room, children and visitors included</span>
			{#if fieldError(err, 'total')}<span class="err">{fieldError(err, 'total')}</span>{/if}
		</div>
		<div class="pair">
			<div class="field">
				<label for="ct-children">Children <span class="muted small">(optional)</span></label>
				<input id="ct-children" type="number" inputmode="numeric" min="0" step="1" bind:value={children} />
				{#if fieldError(err, 'children')}<span class="err">{fieldError(err, 'children')}</span>{/if}
			</div>
			<div class="field">
				<label for="ct-visitors">Visitors <span class="muted small">(optional)</span></label>
				<input id="ct-visitors" type="number" inputmode="numeric" min="0" step="1" bind:value={visitors} />
				{#if fieldError(err, 'visitors')}<span class="err">{fieldError(err, 'visitors')}</span>{/if}
			</div>
		</div>
		<div class="field">
			<label for="ct-note">Note <span class="muted small">(optional)</span></label>
			<input id="ct-note" bind:value={note} maxlength="500" placeholder="For example: snow, county fair weekend" />
		</div>
		{#if existing}<p class="small muted">Already counted: {existing.total}{existing.enteredBy ? `, entered by ${existing.enteredBy}` : ''}{existing.editedBy ? `, changed by ${existing.editedBy}` : ''}. Saving changes it; the old number stays in the history.</p>{/if}
		<button class="btn primary save" type="submit" disabled={busy}>{existing ? 'Save the change' : 'Save the count'}</button>
	{/if}
</form>

<section class="day" aria-labelledby="ct-day-h">
	<h2 id="ct-day-h">Counts for {fmtDateLong(form.date)}</h2>
	{#if form.counts.length || form.sundaySchool.classes}
		<ul class="plain">
			{#if form.sundaySchool.classes}<li><span>Sunday school <span class="small muted">(class reports)</span></span><strong>{form.sundaySchool.total}</strong></li>{/if}
			{#each form.counts as c (c.id)}
				<li data-testid="day-count"><span>{label(c.serviceId, c.specialName)}{#if c.children != null || c.visitors != null}<span class="small muted">{' · '}{[c.children != null ? `${c.children} children` : '', c.visitors != null ? `${c.visitors} visitors` : ''].filter(Boolean).join(', ')}</span>{/if}</span><strong>{c.total}</strong></li>
			{/each}
		</ul>
	{:else}<p class="muted">Nothing counted yet.</p>{/if}
</section>

<style>
	.count { display: grid; gap: 1.125rem; max-width: 34rem; }
	fieldset { border: 0; padding: 0; margin: 0; }
	legend { font-weight: 700; margin-bottom: .5rem; }
	.choices { display: grid; gap: .5rem; }
	.choice { display: flex; gap: .75rem; align-items: center; padding: .75rem .875rem; border: 1px solid var(--ln); border-radius: var(--r-ctl); background: var(--sf); cursor: pointer; min-height: 3rem; }
	.choice.on { border-color: var(--pr); box-shadow: inset 0 0 0 1px var(--pr); }
	.choice input { width: 1.25rem; height: 1.25rem; flex: none; }
	.choice > span { display: flex; flex-direction: column; }
	.big { font-size: 2.25rem; font-weight: 800; height: 4rem; text-align: center; font-variant-numeric: tabular-nums; max-width: 14rem; }
	.pair { display: grid; grid-template-columns: 1fr 1fr; gap: .75rem; }
	.save { min-height: 3.25rem; font-size: 1.125rem; }
	.from-classes { background: var(--sf2); border-radius: var(--r-card); padding: 1rem 1.125rem; }
	.from-classes .lbl { font-weight: 600; color: var(--mu); }
	.from-classes .v { font-size: 2.25rem; font-weight: 800; font-variant-numeric: tabular-nums; }
	.day { margin-top: 1.5rem; max-width: 34rem; }
	.day h2 { font-size: 1.125rem; }
	.plain { list-style: none; padding: 0; margin: 0; display: grid; gap: .25rem; }
	.plain li { display: flex; justify-content: space-between; gap: 1rem; padding: .5rem 0; border-bottom: 1px solid var(--ln); }
	.plain li strong { font-variant-numeric: tabular-nums; }
</style>
