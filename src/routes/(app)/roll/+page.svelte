<script lang="ts">
	import { goto } from '$app/navigation';
	import { EVENT_SHORT } from '#lib/churchbook';
	import { fmtDate } from '#lib/format';
	let { data } = $props();
	let date = $derived(data.roll.asOf);
</script>

<svelte:head><title>Church roll · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Church roll</h1><p>Computed from the church book: everyone received and not dismissed as of the date.</p></div>
	<a class="btn" href="/reports#clerk">Clerk's report</a>
</div>
<form class="row" onsubmit={(e) => { e.preventDefault(); goto('/roll?date=' + date); }}>
	<label for="asof" style="font-weight: 600">As of</label>
	<input id="asof" type="date" bind:value={date} style="max-width: 200px" required />
	<button class="btn" type="submit">Show</button>
</form>
<div class="stat" style="max-width: 280px"><div class="lbl">On the roll, {fmtDate(data.roll.asOf)}</div><div class="v">{data.roll.count}</div></div>
<div class="table-wrap">
	<table class="t">
		<thead><tr><th scope="col">Name</th><th scope="col">Household</th><th scope="col">Received</th><th scope="col">How</th></tr></thead>
		<tbody>
			{#each data.roll.people as p (p.id)}
				<tr>
					<th scope="row"><a href="/members/{p.id}" style="text-decoration: none">{p.name}</a>{#if p.nonResident} <span class="chip info">Non-resident</span>{/if}</th>
					<td>{#if p.householdId}<a href="/households/{p.householdId}">{p.householdName}</a>{/if}</td>
					<td>{fmtDate(p.receivedDate)}</td>
					<td>{EVENT_SHORT[p.receivedType]}</td>
				</tr>
			{:else}<tr><td colspan="4" class="muted">Nobody was on the roll on that date.</td></tr>{/each}
		</tbody>
	</table>
</div>
