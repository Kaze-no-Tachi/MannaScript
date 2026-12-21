<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Avatar from '#lib/components/Avatar.svelte';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import { EVENT_SHORT } from '#lib/churchbook';
	import { fmtDate, householdShort, monthName } from '#lib/format';
	import { call } from '#lib/api';
	import TagBar from '#lib/components/TagBar.svelte';
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import RowMenu from '#lib/components/RowMenu.svelte';
	import WriteLetter from '#lib/components/WriteLetter.svelte';
	import SendLetters from '#lib/components/SendLetters.svelte';
	let selected = $state<string[]>([]);
	/** Write a letter from a row's menu: one dialog for the page. */
	let lettering = $state<{ id: string; name: string }>({ id: '', name: '' });
	let writer: ReturnType<typeof WriteLetter> | undefined = $state();
	async function writeTo(id: string, name: string) {
		lettering = { id, name };
		await tick();
		writer?.start();
	}

	let { data } = $props();
	/** A column whose value is the same on every row says nothing: Status is hidden then (the church roll is all members). */
	let showStatus = $derived(new Set(data.people.map((p) => ('status' in p ? p.status : ''))).size > 1);
	const pills = [
		['roll', 'Church roll'],
		['non_resident', 'Non-resident'],
		['former', 'Former and deceased']
	] as const;
	let q = $state(page.url.searchParams.get('q') ?? '');
	let timer: ReturnType<typeof setTimeout>;
	// A search typed just before leaving must not pull the user back here after they've gone.
	onDestroy(() => clearTimeout(timer));
	let saveOpen = $state(false);
	let saveError = $state('');
	let current = $derived((data.filters.status as string) ?? 'roll');
	let moreOpen = $derived(Boolean(data.filters.gender || data.filters.birthdayMonth || data.filters.ageMin || data.filters.ageMax || data.filters.receivedFrom || data.filters.receivedTo || data.filters.customKey || data.filters.householdRole));

	function go(patch: Record<string, string | undefined>) {
		const u = new URL(page.url.href);
		for (const [k, v] of Object.entries(patch)) {
			if (v === undefined || v === '' || (k === 'status' && v === 'roll')) u.searchParams.delete(k);
			else u.searchParams.set(k, v);
		}
		goto(u.pathname + u.search, { reset: false, replace: true });
	}
	function search() {
		clearTimeout(timer);
		timer = setTimeout(() => go({ q }), 250);
	}
	function applyMore(e: SubmitEvent) {
		e.preventDefault();
		const f = Object.fromEntries(new FormData(e.currentTarget as HTMLFormElement)) as Record<string, string>;
		go(f);
	}
	async function saveList(e: SubmitEvent) {
		e.preventDefault();
		saveError = '';
		const name = String(new FormData(e.currentTarget as HTMLFormElement).get('name') ?? '');
		const filters = Object.fromEntries(Object.entries(data.filters).filter(([k, v]) => v !== '' && v !== undefined && k !== 'limit' && k !== 'sort' && k !== 'dir'));
		try {
			const row = await call('POST', '/api/v1/lists', { name, filters });
			saveOpen = false;
			await invalidateAll();
			go({ list: row.id });
		} catch (err) {
			saveError = (err as Error).message;
		}
	}
	type Row = Record<string, any>;
	const first = (p: Row) => p.preferredName ?? p.firstName;
	const sort = new TableSort<Row>(
		'members',
		{
			name: { label: 'Name', type: 'name', get: (p) => [p.lastName, first(p)] },
			household: { label: 'Household', type: 'text', get: (p) => (p.householdName ? householdShort(p.householdName) : null) },
			status: { label: 'Status', type: 'status', get: (p) => p.status ?? null },
			received: { label: 'Received', type: 'date', get: (p) => p.receivedDate ?? null },
			baptized: { label: 'Baptized', type: 'text', get: (p) => (p.baptized === 'yes' ? 'Yes' : p.baptized === 'yes_elsewhere' ? 'Yes (elsewhere)' : null) },
			phone: { label: 'Phone', type: 'text', get: (p) => p.mobilePhone ?? p.homePhone ?? null }
		},
		{ defaultKey: 'name' }
	);
	const namesSort = new TableSort<Row>(
		'members-names',
		{
			name: { label: 'Name', type: 'name', get: (p) => [p.lastName, first(p)] },
			envelope: { label: 'Envelope', type: 'text', get: (p) => p.envelopeNumber ?? null }
		},
		{ defaultKey: 'name' }
	);
	let rows = $derived(sort.rows(data.people as Row[]));
	let nameRows = $derived(namesSort.rows(data.people as Row[]));
	function received(p: Record<string, any>) {
		if ((p.status === 'former_member' || p.status === 'deceased') && p.dismissedDate) {
			return { main: fmtDate(p.receivedDate, 'Not recorded'), sub: `${EVENT_SHORT[p.dismissedType ?? ''] ?? 'Dismissed'}, ${fmtDate(p.dismissedDate)}`, muted: !p.receivedDate };
		}
		if (p.status === 'member' || p.status === 'non_resident_member') return { main: fmtDate(p.receivedDate), sub: EVENT_SHORT[p.receivedType ?? ''] ?? '', muted: false };
		const sub = p.savedDate ? `Saved ${fmtDate(p.savedDate)}` : p.firstVisitDate ? `First visit ${fmtDate(p.firstVisitDate)}` : '';
		return { main: 'Not a member', sub, muted: true };
	}
</script>

<svelte:head><title>Members · MannaScript</title></svelte:head>

<div class="spread page-head">
	<div>
		<h1>{data.list ? data.list.name : 'Members'}</h1>
		<p>{data.scope === 'class' ? 'The people in your Sunday school class.' : data.scope === 'names' ? 'Names and envelope numbers, for counting.' : 'The church roll. Visitors, prospects and attenders are on the Visitors page.'}</p>
	</div>
	{#if data.canEdit || (data.canLetter && data.people.length)}
		<div class="row">
			{#if data.canLetter && data.people.length}
				<SendLetters source={data.list ? 'list' : 'members'} personIds={rows.map((x) => x.id as string).filter((id) => !selected.length || selected.includes(id))} label={selected.length ? `Send a letter (${selected.length})` : 'Send a letter'} />
			{/if}
			{#if data.canEdit}<a class="btn primary" href="/members/new?joining=received_experience_baptism">Add member</a>{/if}
		</div>
	{/if}
</div>

{#if data.scope === 'names'}
	<div class="row">
		<label for="search" class="sr-only">Search names</label>
		<input id="search" type="search" placeholder="Search by name" bind:value={q} oninput={search} style="max-width: 420px" />
	</div>
	<SortBar sort={namesSort} />
	<div class="table-wrap">
		<table class="t">
			<thead><tr><SortTh sort={namesSort} key="name">Name</SortTh><SortTh sort={namesSort} key="envelope">Envelope</SortTh></tr></thead>
			<tbody>
				{#each nameRows as p (p.id)}
					<tr><th scope="row">{p.preferredName ?? p.firstName} {p.lastName}</th><td>{'envelopeNumber' in p ? (p.envelopeNumber ?? '') : ''}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<div class="row">
		<div class="searchbox">
			<label for="search" class="sr-only">Search people</label>
			<Icon name="search" size={18} />
			<input id="search" type="search" placeholder="Search by name, household or phone" bind:value={q} oninput={search} />
		</div>
		{#if data.scope === 'all'}
			<div role="group" aria-label="Status" class="row" style="gap: 8px">
				{#each pills as [k, label]}
					<button class="pill" aria-pressed={current === k} onclick={() => go({ status: k })}>{label}</button>
				{/each}
			</div>
		{/if}
	</div>

	{#if data.scope === 'all'}<TagBar kind="person" known={data.tags} bind:selected canEdit={data.canEdit} />{/if}

	{#if data.scope === 'all'}
		<details class="card subtle more" open={moreOpen}>
			<summary>More filters and saved lists</summary>
			<div class="row" style="margin: 12px 0">
				<label for="saved" class="small" style="font-weight:600">Saved list</label>
				<select id="saved" style="max-width: 280px" value={data.list?.id ?? ''} onchange={(e) => goto('/members' + ((e.target as HTMLSelectElement).value ? '?list=' + (e.target as HTMLSelectElement).value : ''))}>
					<option value="">None</option>
					{#each data.savedLists as l}<option value={l.id}>{l.name}</option>{/each}
				</select>
				<button class="btn small" type="button" onclick={() => (saveOpen = true)}>Save these filters as a list</button>
			</div>
			<form onsubmit={applyMore} class="form-grid">
				<div class="field"><label for="f-gender">Gender</label><select id="f-gender" name="gender" value={data.filters.gender ?? ''}><option value="">Any</option><option value="male">Male</option><option value="female">Female</option></select></div>
				<div class="field"><label for="f-role">Household role</label><select id="f-role" name="householdRole" value={data.filters.householdRole ?? ''}><option value="">Any</option><option value="head">Head</option><option value="spouse">Spouse</option><option value="child">Child</option><option value="other">Other</option></select></div>
				<div class="field"><label for="f-bm">Birthday month</label><select id="f-bm" name="birthdayMonth" value={data.filters.birthdayMonth ?? ''}><option value="">Any</option>{#each Array.from({ length: 12 }, (_, i) => i + 1) as m}<option value={String(m)}>{monthName(m)}</option>{/each}</select></div>
				<div class="field"><label for="f-amin">Age from</label><input id="f-amin" name="ageMin" type="number" min="0" value={data.filters.ageMin ?? ''} /></div>
				<div class="field"><label for="f-amax">Age to</label><input id="f-amax" name="ageMax" type="number" min="0" value={data.filters.ageMax ?? ''} /></div>
				<div class="field"><label for="f-rf">Received on or after</label><input id="f-rf" name="receivedFrom" type="date" value={data.filters.receivedFrom ?? ''} /></div>
				<div class="field"><label for="f-rt">Received on or before</label><input id="f-rt" name="receivedTo" type="date" value={data.filters.receivedTo ?? ''} /></div>
				{#if data.customFields.length}
					<div class="field"><label for="f-ck">Custom field</label><select id="f-ck" name="customKey" value={data.filters.customKey ?? ''}><option value="">None</option>{#each data.customFields as f}<option value={f.key}>{f.label}</option>{/each}</select></div>
					<div class="field"><label for="f-cv">Custom field value</label><input id="f-cv" name="customValue" value={data.filters.customValue ?? ''} /></div>
				{/if}
				<div class="row"><button class="btn primary" type="submit">Apply filters</button><a class="btn" href="/members">Clear</a></div>
			</form>
		</details>
	{/if}

	<SortBar {sort} stacked keys={['name', 'household', ...(showStatus ? ['status'] : []), 'received', ...(data.canSpiritual ? ['baptized'] : []), 'phone']} />
	<div class="table-wrap">
		<table class="t t-stack" style="min-width: 860px">
			<thead>
				<tr>
{#if data.canEdit && data.scope === 'all'}<th scope="col" style="width: 2.5rem"><input type="checkbox" aria-label="Select all" checked={selected.length > 0 && selected.length === data.people.length} onchange={(e) => (selected = (e.target as HTMLInputElement).checked ? data.people.map((x) => x.id) : [])} /></th>{/if}
					<SortTh {sort} key="name" style="width: 24%">Name</SortTh>
					<SortTh {sort} key="household" style="width: 16%">Household</SortTh>
					{#if showStatus}<SortTh {sort} key="status" style="width: 13%">Status</SortTh>{/if}
					<SortTh {sort} key="received" style="width: 22%">Received</SortTh>
					{#if data.canSpiritual}<SortTh {sort} key="baptized" style="width: 12%">Baptized</SortTh>{/if}
					<SortTh {sort} key="phone" style="width: 13%">Phone</SortTh>
					{#if data.canLetter}<th scope="col" style="width: 4rem"><span class="sr-only">Actions</span></th>{/if}
				</tr>
			</thead>
			<tbody>
				{#each rows as p (p.id)}
					{@const r = received(p)}
					<tr>
						{#if data.canEdit && data.scope === 'all'}<td class="c-check"><input type="checkbox" aria-label="Select {p.preferredName ?? p.firstName} {p.lastName}" bind:group={selected} value={p.id} /></td>{/if}
						<th scope="row" class="c-name">
							<div class="row" style="gap:10px; flex-wrap:nowrap">
								<Avatar photoKey={"photoKey" in p ? p.photoKey : null} first={p.preferredName ?? p.firstName} last={p.lastName} />
								<div><a href="/members/{p.id}" class="name">{p.preferredName ?? p.firstName} {p.lastName}</a>{#if 'tags' in p && p.tags.length}<div class="tagpills">{#each p.tags as t (t.id)}<a class="chip info" href="?tags={encodeURIComponent(t.name)}">{t.name}</a>{/each}</div>{/if}</div>
							</div>
						</th>
						<td class="c-house">{#if 'householdName' in p && p.householdName}{#if data.scope === 'all' && p.householdId}<a href="/households/{p.householdId}">{householdShort(p.householdName)}</a>{:else}{householdShort(p.householdName)}{/if}{/if}</td>
						{#if showStatus}<td class="c-status">{#if 'status' in p}<StatusChip status={p.status} />{/if}</td>{/if}
						<td class="c-hide"><div class:muted={r.muted}>{r.main}</div>{#if r.sub}<div class="sub">{r.sub}</div>{/if}</td>
						{#if data.canSpiritual}
							<td class="c-hide">
								{#if 'baptized' in p}
									{#if p.baptized === 'yes'}Yes{:else if p.baptized === 'yes_elsewhere'}Yes (elsewhere){:else}<span class="muted">Not recorded</span>{/if}
								{/if}
							</td>
						{/if}
						<td class="c-phone">{#if 'mobilePhone' in p && (p.mobilePhone ?? p.homePhone)}{p.mobilePhone ?? p.homePhone}{/if}</td>
						{#if data.canLetter}<td class="c-act"><RowMenu label="More for {p.preferredName ?? p.firstName} {p.lastName}"><button role="menuitem" type="button" onclick={() => writeTo(p.id, `${p.preferredName ?? p.firstName} ${p.lastName}`)}>Write a letter</button></RowMenu></td>{/if}
					</tr>
				{:else}
					<tr><td colspan="7" class="muted">Nobody matches. {#if data.canEdit}<a href="/members/new">Add someone</a>{#if !page.url.search}, or <a href="/settings/import?preset=servant-keeper-people">import from Servant Keeper</a>{/if}.{/if}</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
	<p class="small muted">{data.people.length} {data.people.length === 1 ? 'person' : 'people'}. Giving never appears in this list.</p>
{/if}

{#if data.canLetter && lettering.id}<WriteLetter bind:this={writer} button={false} personId={lettering.id} name={lettering.name} source="members" />{/if}

<Modal icon="list" tint="gy" bind:open={saveOpen} title="Save as a list">
	<form onsubmit={saveList}>
		<p class="muted">Saves the current search and filters under a name, so anyone with member access can open it again.</p>
		{#if saveError}<p class="alert error" role="alert">{saveError}</p>{/if}
		<div class="field"><label for="list-name">List name</label><input id="list-name" name="name" required placeholder="for example Shut-ins" /></div>
		<button class="btn primary" type="submit">Save list</button>
	</form>
</Modal>

<style>
	.searchbox { flex: 1 1 280px; max-width: 420px; display: flex; align-items: center; gap: 8px; color: var(--mu); background: var(--fbg); border: 1.5px solid var(--fb); border-radius: var(--r-ctl); padding: 0 14px; min-height: 3.125rem; }
	.searchbox input { border: none; outline: none; min-height: 38px; padding: 0; }
	.searchbox:focus-within { outline: 3px solid var(--pr); outline-offset: 2px; }
	.name { font-weight: 600; text-decoration: none; }
	.more summary { cursor: pointer; font-weight: 600; }
	.tagpills { display: flex; flex-wrap: wrap; gap: .25rem; margin-top: .25rem; }
	.tagpills .chip { font-size: .8125rem; padding: .125rem .5rem; text-decoration: none; }
</style>
