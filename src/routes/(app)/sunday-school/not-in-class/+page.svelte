<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { AUDIENCE_LABEL, AUDIENCES } from '#lib/sundaySchool';
	let { data } = $props();
	const sort = new TableSort<(typeof data.people)[number]>('ss-not-in-class', {
		name: { label: 'Name', type: 'text', get: (x) => x.name },
		age: { label: 'Age', type: 'number', get: (x) => x.age },
		grade: { label: 'Grade', type: 'text', get: (x) => x.grade },
		household: { label: 'Household', type: 'text', get: (x) => x.household },
		phone: { label: 'Phone', type: 'text', get: (x) => x.phone }
	});
</script>

<svelte:head><title>Not in a class · Sunday school · MannaScript</title></svelte:head>
<a class="back" href="/sunday-school">Back to Sunday school</a>
<div class="page-head">
	<h1>Not in a class: {AUDIENCE_LABEL[data.audience]}</h1>
	<p>Members and attenders who are not in any Sunday school class. {data.audience === 'adult' ? 'An outreach list: invite them to a class.' : 'Add a grade or birth date so promotion can place them.'}</p>
</div>
<div class="row" style="margin-bottom: 1rem">{#each AUDIENCES as a}<a class="pill" href="?audience={a}" aria-current={a === data.audience ? 'true' : undefined}>{AUDIENCE_LABEL[a]}</a>{/each}</div>
<SortBar {sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh {sort} key="name">Name</SortTh><SortTh {sort} key="age" class="num">Age</SortTh><SortTh {sort} key="grade">Grade</SortTh><SortTh {sort} key="household">Household</SortTh><SortTh {sort} key="phone">Phone</SortTh></tr></thead>
		<tbody>
			{#each sort.rows(data.people) as p (p.id)}
				<tr><th scope="row"><a href="/members/{p.id}">{p.name}</a></th><td class="num">{p.age ?? ''}</td><td>{p.grade}</td><td>{p.household ?? ''}</td><td>{p.phone ?? ''}</td></tr>
			{:else}<tr><td colspan="5" class="muted">Everyone here is in a class.</td></tr>{/each}
		</tbody>
	</table>
</div>
