<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Avatar from '$lib/components/Avatar.svelte';
	import StatusChip from '$lib/components/StatusChip.svelte';
	import { fmtDate } from '$lib/format';
	let { data } = $props();
	let q = $state(data.q);
	let timer: ReturnType<typeof setTimeout>;
	const pills = [
		['nonmembers', 'All'],
		['visitors', 'Visitors'],
		['attenders', 'Attenders'],
		['prospects', 'Prospects']
	] as const;
	function go(patch: Record<string, string>) {
		const u = new URL(page.url.href);
		for (const [k, v] of Object.entries(patch)) {
			if (!v || (k === 'status' && v === 'nonmembers')) u.searchParams.delete(k);
			else u.searchParams.set(k, v);
		}
		goto(u.pathname + u.search, { reset: false, replace: true });
	}
</script>

<svelte:head><title>Visitors · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Visitors</h1><p>Visitors, prospects and attenders, newest first visit first. Join them from here when they are received.</p></div>
	{#if data.canEdit}<a class="btn primary" href="/members/new?joining=visitor">Add a visitor</a>{/if}
</div>
<div class="row">
	<div class="field" style="flex: 1 1 280px; max-width: 420px">
		<label for="vq" class="sr-only">Search visitors</label>
		<input id="vq" type="search" placeholder="Search by name, household or phone" bind:value={q} oninput={() => { clearTimeout(timer); timer = setTimeout(() => go({ q }), 250); }} />
	</div>
	<div role="group" aria-label="Status" class="row" style="gap: 8px">
		{#each pills as [k, label]}<button class="pill" aria-pressed={data.status === k} onclick={() => go({ status: k })}>{label}</button>{/each}
	</div>
</div>
<div class="table-wrap">
	<table class="t" style="min-width: 900px">
		<thead>
			<tr>
				<th scope="col">Name</th>
				<th scope="col">Household</th>
				<th scope="col">Status</th>
				<th scope="col">First visit</th>
				<th scope="col">Phone</th>
				<th scope="col">Last contact</th>
				<th scope="col">Assigned to</th>
				<th scope="col">Next step</th>
				{#if data.canEdit}<th scope="col"><span class="sr-only">Actions</span></th>{/if}
			</tr>
		</thead>
		<tbody>
			{#each data.people as p (p.id)}
				{#if 'status' in p}
					<tr>
						<th scope="row"><div class="row" style="gap: 10px; flex-wrap: nowrap"><Avatar photoKey={p.photoKey} first={p.preferredName ?? p.firstName} last={p.lastName} /><a href="/members/{p.id}" style="font-weight: 600; text-decoration: none">{p.preferredName ?? p.firstName} {p.lastName}</a></div></th>
						<td>{#if p.householdId && p.householdName}<a href="/households/{p.householdId}">{p.householdName}</a>{/if}</td>
						<td><StatusChip status={p.status} /></td>
						<td>{fmtDate(p.firstVisitDate)}</td>
						<td>{p.mobilePhone ?? p.homePhone ?? ''}</td>
						<td></td>
						<td></td>
						<td></td>
						{#if data.canEdit}<td><a class="linkbtn small" href="/members/{p.id}/join">Join</a></td>{/if}
					</tr>
				{/if}
			{:else}
				<tr><td colspan="9" class="muted">Nobody here yet.{#if data.canEdit}{' '}<a href="/members/new?joining=visitor">Add a visitor</a>{/if}</td></tr>
			{/each}
		</tbody>
	</table>
</div>
<p class="small muted">{data.people.length} {data.people.length === 1 ? 'person' : 'people'}.</p>
