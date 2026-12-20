<script lang="ts">
	/**
	 * Settings › Church details › Services: the church's regular services, for the head count form and the
	 * attendance report. Services are never deleted (their counts stay); turn one off instead. A special
	 * meeting is counted under Other on the count form, without changing this list.
	 */
	import { invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import Section from './Section.svelte';
	import { fmtTime, WEEKDAYS } from '#lib/attendance';

	type Service = { id: string; name: string; weekday: number; time: string; active: boolean; sundaySchool: boolean };
	let { services }: { services: Service[] } = $props();
	let msg = $state('');
	let err = $state('');
	let busy = $state(false);
	let editing = $state<string | null>(null);

	async function run(fn: () => Promise<unknown>, ok = 'Saved.') {
		msg = '';
		err = '';
		busy = true;
		try {
			await fn();
			msg = ok;
			editing = null;
			await invalidateAll();
		} catch (e) {
			err = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	function fields(form: HTMLFormElement) {
		const fd = new FormData(form);
		return { name: String(fd.get('name') ?? ''), weekday: Number(fd.get('weekday')), time: String(fd.get('time') ?? '') };
	}
	function add(e: SubmitEvent) {
		e.preventDefault();
		const form = e.currentTarget as HTMLFormElement;
		run(async () => {
			await call('POST', '/api/v1/services', fields(form));
			form.reset();
		}, 'Service added.');
	}
	function save(e: SubmitEvent, id: string) {
		e.preventDefault();
		run(() => call('PATCH', `/api/v1/services/${id}`, fields(e.currentTarget as HTMLFormElement)));
	}
	const patch = (id: string, body: Record<string, unknown>, ok = 'Saved.') => run(() => call('PATCH', `/api/v1/services/${id}`, body), ok);
</script>

{#snippet serviceFields(s: Service | null, idp: string)}
	<div class="field"><label for="{idp}-name">Name</label><input id="{idp}-name" name="name" value={s?.name ?? ''} maxlength="60" required /></div>
	<div class="field narrow">
		<label for="{idp}-day">Day</label>
		<select id="{idp}-day" name="weekday" value={String(s?.weekday ?? 0)}>{#each WEEKDAYS as d, i (d)}<option value={String(i)}>{d}</option>{/each}</select>
	</div>
	<div class="field narrow"><label for="{idp}-time">Time</label><input id="{idp}-time" name="time" type="time" value={s?.time ?? ''} required /></div>
{/snippet}

<Section title="Services" subtitle="For the head count at each service and the attendance report" icon="calendar" tint="nv" id="services">
	{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}
	{#if err}<p class="alert error" role="alert">{err}</p>{/if}
	<ul class="svc-list" aria-label="Services">
		{#each services as s, i (s.id)}
			<li class:off={!s.active} data-testid="service">
				{#if editing === s.id}
					<form class="form-grid" onsubmit={(e) => save(e, s.id)} aria-label="Change {s.name}">
						{@render serviceFields(s, `sv-${s.id}`)}
						<div class="row end"><button class="btn primary small" type="submit" disabled={busy}>Save</button><button class="btn small" type="button" onclick={() => (editing = null)}>Cancel</button></div>
					</form>
				{:else}
					<div class="what">
						<strong>{s.name}</strong>
						<span class="small muted">{WEEKDAYS[s.weekday]} {fmtTime(s.time)}{s.sundaySchool ? ' · its number comes from the class reports' : ''}{s.active ? '' : ' · turned off'}</span>
					</div>
					<div class="row">
						<button class="btn small" type="button" onclick={() => (editing = s.id)} aria-label="Change {s.name}">Change</button>
						<button class="btn small" type="button" disabled={busy || i === 0} onclick={() => patch(s.id, { move: 'up' }, 'Moved.')} aria-label="Move {s.name} up">Up</button>
						<button class="btn small" type="button" disabled={busy || i === services.length - 1} onclick={() => patch(s.id, { move: 'down' }, 'Moved.')} aria-label="Move {s.name} down">Down</button>
						<button class="btn small" type="button" disabled={busy} onclick={() => patch(s.id, { active: !s.active }, s.active ? `${s.name} is turned off.` : `${s.name} is turned on.`)}>{s.active ? 'Turn off' : 'Turn on'}</button>
					</div>
				{/if}
			</li>
		{:else}<li class="muted">No services yet.</li>{/each}
	</ul>
	<form class="form-grid add" onsubmit={add} aria-label="Add a service">
		{@render serviceFields(null, 'sv-new')}
		<div class="row end"><button class="btn" type="submit" disabled={busy}>Add a service</button></div>
	</form>
	<p class="small muted">Turning a service off keeps its counts in the report. A revival night or a fellowship is counted under Other on the count form.</p>
</Section>

<style>
	.svc-list { list-style: none; padding: 0; margin: 0 0 1rem; display: grid; gap: .5rem; }
	.svc-list li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: .75rem; padding: .625rem .75rem; background: var(--sf2); border-radius: .875rem; }
	.svc-list li.off .what strong { color: var(--mu); }
	.what { display: flex; flex-direction: column; }
	.add { padding-top: 1rem; border-top: 1px solid var(--ln); }
	.end { align-self: flex-end; }
</style>
