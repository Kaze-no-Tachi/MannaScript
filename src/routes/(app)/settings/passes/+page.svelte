<script lang="ts">
	/**
	 * Settings › Passes: every phone set up for an usher or teacher, with last use, and flags for unusual
	 * use. Revoke stops a phone on its next request. The service-hours window is a church setting.
	 */
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import { fmtDateTime } from '#lib/format';
	let { data } = $props();
	type Row = (typeof data.devices)[number];
	const sort = new TableSort<Row>('passes', {
		person: { label: 'Person', type: 'text', get: (x) => x.person },
		device: { label: 'Device', type: 'text', get: (x) => x.label },
		created: { label: 'Set up', type: 'date', get: (x) => new Date(x.createdAt).toISOString() },
		used: { label: 'Last used', type: 'date', get: (x) => (x.lastUsedAt ? new Date(x.lastUsedAt).toISOString() : null) },
		ip: { label: 'Address', type: 'text', get: (x) => x.lastIp },
		flags: { label: 'Look into', type: 'number', get: (x) => x.flags.length }
	});
	let error = $state('');
	let saved = $state(false);
	async function revoke(d: Row) {
		if (!confirm(`Stop the pass on ${d.person}'s ${d.label}? It stops working at once.`)) return;
		error = '';
		try {
			await call('DELETE', `/api/v1/passes/${d.id}`);
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	async function saveWindow(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		error = '';
		saved = false;
		try {
			await call('PATCH', '/api/v1/settings/passes', { minutesBefore: Number(fd.get('minutesBefore')), minutesAfter: Number(fd.get('minutesAfter')) });
			saved = true;
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<p class="muted">Ushers and teachers set up their own phone at <strong>{data.home}</strong> with a link sent to the email on their church record. A pass only does their job (the head count, or their class), only around service times, and puts their name on every change. To set up a phone for someone with no email, open their page and choose Set up a phone in person.</p>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}

<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t t-stack">
		<thead><tr><SortTh sort={sort} key="person">Person</SortTh><SortTh sort={sort} key="device">Device</SortTh><SortTh sort={sort} key="created">Set up</SortTh><SortTh sort={sort} key="used">Last used</SortTh><SortTh sort={sort} key="ip">Address</SortTh><SortTh sort={sort} key="flags">Look into</SortTh><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
		<tbody>
			{#each sort.rows(data.devices) as d (d.id)}
				<tr data-testid="pass-device">
					<th scope="row" data-label="Person"><a href="/members/{d.personId}">{d.person}</a></th>
					<td data-label="Device">{d.label}{#if d.createdBy}<div class="small muted">Set up in person</div>{/if}</td>
					<td data-label="Set up">{fmtDateTime(d.createdAt)}</td>
					<td data-label="Last used">{d.lastUsedAt ? fmtDateTime(d.lastUsedAt) : 'Not yet'}</td>
					<td data-label="Address">{d.lastIp ?? ''}</td>
					<td data-label="Look into">{#each d.flags as f}<span class="chip warn">{f}</span> {/each}</td>
					<td><button class="btn small" type="button" onclick={() => revoke(d)}>Revoke</button></td>
				</tr>
			{:else}<tr><td colspan="7" class="muted">No phones are set up yet.</td></tr>{/each}
		</tbody>
	</table>
</div>

<section class="window">
	<h2>Service hours</h2>
	<p class="muted">Passes work only from this long before each service in the services list to this long after it. Outside those times a pass says when it opens next and accepts nothing.</p>
	{#if data.canSettings}
		<form class="row" onsubmit={saveWindow}>
			<div class="field"><label for="pw-before">Minutes before</label><input id="pw-before" name="minutesBefore" type="number" min="0" max="720" required value={data.settings.minutesBefore} /></div>
			<div class="field"><label for="pw-after">Minutes after</label><input id="pw-after" name="minutesAfter" type="number" min="0" max="720" required value={data.settings.minutesAfter} /></div>
			<button class="btn primary" type="submit">Save</button>{#if saved}<span class="small ok" role="status">Saved</span>{/if}
		</form>
	{:else}
		<p>From {data.settings.minutesBefore} minutes before each service to {data.settings.minutesAfter} minutes after.</p>
	{/if}
</section>

<style>
	.window { margin-top: 2rem; }
	.window h2 { font-size: 1.125rem; margin: 0 0 .25rem; }
	.window form { align-items: flex-end; gap: .75rem; flex-wrap: wrap; }
</style>
