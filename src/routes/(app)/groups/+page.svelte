<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { goto } from '$app/navigation';
	import Modal from '#lib/components/Modal.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { call } from '#lib/api';
	let { data } = $props();
	const sort = new TableSort<(typeof data.groups)[number]>(
		'groups',
		{
			name: { label: 'Group', type: 'text', get: (x) => x.name },
			kind: { label: 'Kind', type: 'text', get: (x) => data.kinds[x.kind as keyof typeof data.kinds] ?? x.kind },
			meets: { label: 'Meets', type: 'text', get: (x) => [x.meetingDay, x.meetingTime].filter(Boolean).join(', ') },
			leaders: { label: 'Leaders', type: 'text', get: (x) => x.leaders },
			members: { label: 'Members', type: 'number', get: (x) => x.members }
		}
	);
	let adding = $state(false);
	let error = $state('');
	const filter = (k: string) => goto(`/groups?${new URLSearchParams({ ...(k ? { kind: k } : {}), ...(data.q ? { q: data.q } : {}) })}`);
	async function add(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			const g = await call<{ id: string }>('POST', '/api/v1/groups', { name: String(fd.get('name')), kind: String(fd.get('kind')), meetingDay: String(fd.get('day') ?? ''), meetingTime: String(fd.get('time') ?? '') });
			goto(`/groups/${g.id}`);
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<svelte:head><title>Groups · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Groups</h1><p>Ministries, committees and teams. Sunday school classes are in <a href="/sunday-school">Sunday school</a>.</p></div>
	{#if data.canAdd}<button class="btn primary" type="button" onclick={() => (adding = true)}><Icon name="plus" size={18} />Add a group</button>{/if}
</div>
<div class="row">
	<form class="searchform" onsubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget as HTMLFormElement).get('q') ?? ''); goto(`/groups?${new URLSearchParams({ ...(data.kind ? { kind: data.kind } : {}), ...(v ? { q: v } : {}) })}`); }}>
		<label class="sr-only" for="gq">Search groups</label><input id="gq" name="q" type="search" value={data.q} placeholder="Search by name" />
	</form>
	<button class="pill" type="button" aria-pressed={!data.kind} onclick={() => filter('')}>All</button>
	{#each Object.entries(data.kinds) as [k, label]}<button class="pill" type="button" aria-pressed={data.kind === k} onclick={() => filter(k)}>{label}</button>{/each}
</div>
<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="name">Group</SortTh><SortTh sort={sort} key="kind">Kind</SortTh><SortTh sort={sort} key="meets">Meets</SortTh><SortTh sort={sort} key="leaders">Leaders</SortTh><SortTh sort={sort} key="members" class="num">Members</SortTh></tr></thead>
		<tbody>
			{#each sort.rows(data.groups) as g (g.id)}
				<tr>
					<th scope="row"><a href="/groups/{g.id}" style="text-decoration: none">{g.name}</a>{#if !g.active} <span class="chip neutral">Inactive</span>{/if}</th>
					<td>{data.kinds[g.kind as keyof typeof data.kinds] ?? g.kind}</td>
					<td>{[g.meetingDay, g.meetingTime].filter(Boolean).join(', ')}</td>
					<td>{g.leaders ?? ''}</td>
					<td class="num">{g.members}</td>
				</tr>
			{:else}<tr><td colspan="5" class="muted">No groups yet.</td></tr>{/each}
		</tbody>
	</table>
</div>

<Modal bind:open={adding} title="Add a group" icon="usersRound">
	<form onsubmit={add}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field wide"><label for="g-name">Name</label><input id="g-name" name="name" required placeholder="for example Adult choir" /></div>
		<div class="field mid">
			<label for="g-kind">Kind</label>
			<select id="g-kind" name="kind">{#each Object.entries(data.kinds) as [k, label]}<option value={k}>{label}</option>{/each}</select>
		</div>
		<div class="form-grid">
			<div class="field mid"><label for="g-day">Meets on</label><input id="g-day" name="day" placeholder="for example Sunday" /></div>
			<div class="field mid"><label for="g-time">At</label><input id="g-time" name="time" placeholder="for example 10:00 a.m." /></div>
		</div>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (adding = false)}>Cancel</button><button class="btn primary" type="submit">Add group</button></div>
	</form>
</Modal>

<style>
	.searchform { flex: 1 1 16rem; max-width: 24rem; }
</style>
