<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { invalidateAll, goto } from '$app/navigation';
	import Section from '#lib/components/Section.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import { call } from '#lib/api';
	import { fmtDate, todayIso } from '#lib/format';
	let { data } = $props();
	const sort = new TableSort<(typeof data.attendance)[number]>(
		'group-attendance',
		{
			date: { label: 'Date', type: 'date', get: (x) => x.date },
			present: { label: 'Present', type: 'number', get: (x) => x.present }
		},
		{ param: 'attendance' }
	);
	let g = $derived(data.group);
	let open = $state<'' | 'edit' | 'add'>('');
	let error = $state('');
	let note = $state('');
	let addRole = $state('member');
	let query = $state('');
	let results = $state<{ id: string; firstName: string; lastName: string }[]>([]);
	let attDate = $state(todayIso());
	let att = $state<{ date: string; recorded: boolean; people: { personId: string; name: string; role: string; present: boolean }[] } | null>(null);
	let leaving = $state<{ id: string; name: string } | null>(null);

	const roleLabel = (r: string) => data.roleLabels[r as keyof typeof data.roleLabels] ?? r;
	async function act(fn: () => Promise<unknown>, done?: () => void) {
		error = '';
		try {
			await fn();
			done?.();
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	function save(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('PATCH', `/api/v1/groups/${g.id}`, { name: String(fd.get('name')), description: String(fd.get('description') ?? ''), meetingDay: String(fd.get('day') ?? ''), meetingTime: String(fd.get('time') ?? ''), takesAttendance: fd.get('att') === 'on', active: fd.get('active') === 'on' }), () => (open = ''));
	}
	async function search() {
		if (query.trim().length < 2) {
			results = [];
			return;
		}
		results = await call('GET', `/api/v1/people?q=${encodeURIComponent(query)}&limit=12`);
	}
	function add(personId: string) {
		act(() => call('POST', `/api/v1/groups/${g.id}/members`, { personId, role: addRole }), () => {
			query = '';
			results = [];
			open = '';
		});
	}
	function leave(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('PATCH', `/api/v1/group-members/${leaving!.id}`, { leftOn: String(fd.get('leftOn')) }), () => (leaving = null));
	}
	const setRole = (id: string, role: string) => act(() => call('PATCH', `/api/v1/group-members/${id}`, { role }));
	async function loadAttendance() {
		error = '';
		try {
			att = await call('GET', `/api/v1/groups/${g.id}/attendance?date=${attDate}`);
		} catch (e) {
			error = (e as Error).message;
		}
	}
	function saveAttendance() {
		if (!att) return;
		const present = att.people.filter((p) => p.present).map((p) => p.personId);
		act(() => call('PUT', `/api/v1/groups/${g.id}/attendance`, { date: att!.date, present }), () => {
			note = `Attendance for ${fmtDate(att!.date)} saved: ${present.length} of ${att!.people.length} present.`;
		});
	}
	async function copyEmails() {
		const r = await call<{ emails: string[]; without: string[] }>('GET', `/api/v1/groups/${g.id}/emails`);
		try {
			await navigator.clipboard.writeText(r.emails.join(', '));
			note = `${r.emails.length} email ${r.emails.length === 1 ? 'address' : 'addresses'} copied.${r.without.length ? ` No email on file for ${r.without.join(', ')}.` : ''}`;
		} catch {
			note = r.emails.join(', ');
		}
	}
	async function remove() {
		if (!confirm(`Remove ${g.name}? Its members and attendance history are kept.`)) return;
		await act(() => call('DELETE', `/api/v1/groups/${g.id}`), () => goto('/groups'));
	}
</script>

<svelte:head><title>{g.name} · Groups · MannaScript</title></svelte:head>
<a class="back" href="/groups">Back to Groups</a>
<div class="head-card">
	<div class="mono" aria-hidden="true"><Icon name="usersRound" size={40} /></div>
	<div class="who">
		<h1>{g.name}</h1>
		<div class="pills">
			<span class="chip info">{data.kindLabel}</span>
			{#if g.meetingDay || g.meetingTime}<span class="chip neutral">Meets {[g.meetingDay, g.meetingTime].filter(Boolean).join(', ')}</span>{/if}
			<span class="chip neutral">{data.members.length} {data.members.length === 1 ? 'member' : 'members'}</span>
			{#if !g.active}<span class="chip warn">Inactive</span>{/if}
		</div>
	</div>
	<div class="acts">
		{#if data.can.edit}<button class="btn" type="button" onclick={() => (open = 'edit')}><Icon name="pencil" size={18} />Edit</button>{/if}
		<a class="btn" href="/api/v1/groups/{g.id}/roster" target="_blank" rel="noopener"><Icon name="printer" size={18} />Roster</a>
		<a class="btn" href="/api/v1/groups/{g.id}/roster?photos=1" target="_blank" rel="noopener"><Icon name="printer" size={18} />Roster with photos</a>
		<button class="btn" type="button" onclick={copyEmails}><Icon name="mail" size={18} />Copy emails</button>
		<a class="btn" href="/api/v1/groups/{g.id}/export"><Icon name="upload" size={18} />Export CSV</a>
	</div>
</div>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}
{#if note}<p class="alert ok" role="status">{note}</p>{/if}

<div class="cols">
	<div class="main">
		<Section title={roleLabel('member') + 's'} subtitle="{data.members.length} now" icon="people" tint="nv">
			{#snippet actions()}{#if data.can.edit}<button class="btn small" type="button" onclick={() => { addRole = 'member'; open = 'add'; }}><Icon name="plus" size={18} />Add</button>{/if}{/snippet}
			<div class="stack" style="gap: .5rem">
				{#each data.members as m (m.id)}
					<div class="rowcard">
						<Avatar photoKey={m.photoKey} first={m.name} last={m.lastName} />
						<div style="flex: 1; min-width: 0">{#if m.personId}<a class="nm" href="/members/{m.personId}" style="text-decoration: none">{m.name}</a>{:else}<span class="nm">{m.name}</span>{/if}<div class="small muted">{m.household ?? ''}{m.joinedOn ? ` · since ${fmtDate(m.joinedOn)}` : ''}</div></div>
						{#if data.can.edit}<button class="linkbtn small" type="button" onclick={() => (leaving = { id: m.id, name: m.name })}>Remove</button>{/if}
					</div>
				{:else}<p class="muted">No members yet.</p>{/each}
			</div>
		</Section>
		{#if g.takesAttendance}
			<Section title="Attendance" subtitle={data.attendance.length ? `Last taken ${fmtDate(data.attendance[0].date)}` : 'Not taken yet'} icon="calendar" tint="gn">
				{#if data.can.attendance}
					<div class="form-grid" style="align-items: flex-end">
						<div class="field mid"><label for="att-date">Meeting date</label><input id="att-date" type="date" bind:value={attDate} /></div>
						<button class="btn" type="button" onclick={loadAttendance}>Take attendance</button>
					</div>
					{#if att}
						<fieldset style="margin-top: 1rem">
							<legend>Present on {fmtDate(att.date)}{att.recorded ? ' (already taken; saving replaces it)' : ''}</legend>
							<div class="choices">
								{#each att.people as p (p.personId)}<label class="choice"><input type="checkbox" bind:checked={p.present} /> {p.name}{p.role !== 'member' ? ` (${roleLabel(p.role)})` : ''}</label>{/each}
							</div>
						</fieldset>
						<div class="row" style="margin-top: 1rem"><button class="btn primary" type="button" onclick={saveAttendance}>Save attendance</button></div>
					{/if}
				{/if}
				{#if data.attendance.length}
					<SortBar sort={sort} />
					<table class="t" style="margin-top: 1rem; max-width: 24rem"><thead><tr><SortTh sort={sort} key="date">Date</SortTh><SortTh sort={sort} key="present" class="num">Present</SortTh></tr></thead><tbody>{#each sort.rows(data.attendance) as d}<tr><td>{fmtDate(d.date)}</td><td class="num">{d.present}</td></tr>{/each}</tbody></table>
				{/if}
			</Section>
		{/if}
	</div>
	<div class="side">
		<Section title="About" icon="list" tint="gy">
			{#if g.description}<p style="white-space: pre-wrap">{g.description}</p>{:else}<p class="muted">No description.</p>{/if}
			<div class="kv" style="margin-top: 1rem"><div class="k">Kind</div><div class="v">{data.kindLabel}</div></div>
			<div class="kv"><div class="k">Attendance</div><div class="v">{g.takesAttendance ? 'Taken at each meeting' : 'Not taken'}</div></div>
		</Section>
		<Section title="{roleLabel('leader')}s" subtitle="Leaders and assistants see this group and take its attendance" icon="person" tint="nv">
			{#snippet actions()}{#if data.can.edit}<button class="btn small" type="button" onclick={() => { addRole = 'leader'; open = 'add'; }}><Icon name="plus" size={18} />Add</button>{/if}{/snippet}
			<div class="stack" style="gap: .5rem">
				{#each data.leaders as m (m.id)}
					<div class="rowcard">
						<Avatar photoKey={m.photoKey} first={m.name} last={m.lastName} />
						<div style="flex: 1; min-width: 0">{#if m.personId}<a class="nm" href="/members/{m.personId}" style="text-decoration: none">{m.name}</a>{:else}<span class="nm">{m.name}</span>{/if}<div class="small muted">{roleLabel(m.role)}</div></div>
						{#if data.can.edit}
							{#if m.role === 'leader'}<button class="linkbtn small" type="button" onclick={() => setRole(m.id, 'assistant')}>Make {roleLabel('assistant').toLowerCase()}</button>{:else}<button class="linkbtn small" type="button" onclick={() => setRole(m.id, 'leader')}>Make {roleLabel('leader').toLowerCase()}</button>{/if}
							<button class="linkbtn small" type="button" onclick={() => (leaving = { id: m.id, name: m.name })}>Remove</button>
						{/if}
					</div>
				{:else}<p class="muted">No leaders yet.</p>{/each}
			</div>
		</Section>
		<Section title="History" subtitle="{data.former.length} former" icon="clock" tint="gy" open={false}>
			{#each data.former as m (m.id)}<div class="kv"><div class="v">{m.name}</div><div class="k">{roleLabel(m.role)}{m.joinedOn ? `, ${fmtDate(m.joinedOn)}` : ''} to {fmtDate(m.leftOn)}</div></div>{:else}<p class="muted">No one has left this group.</p>{/each}
		</Section>
		{#if data.can.edit}
			<Section title="Remove this group" subtitle="Members and attendance history are kept" icon="lock" tint="rk" open={false}>
				<button class="btn danger" type="button" onclick={remove}><Icon name="ban" size={18} />Remove group</button>
			</Section>
		{/if}
	</div>
</div>

<Modal open={open === 'edit'} onclose={() => (open = '')} title="Edit group" icon="usersRound">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field wide"><label for="e-name">Name</label><input id="e-name" name="name" required value={g.name} /></div>
		<div class="field wide"><label for="e-desc">Description</label><textarea id="e-desc" name="description">{g.description ?? ''}</textarea></div>
		<div class="form-grid">
			<div class="field mid"><label for="e-day">Meets on</label><input id="e-day" name="day" value={g.meetingDay ?? ''} /></div>
			<div class="field mid"><label for="e-time">At</label><input id="e-time" name="time" value={g.meetingTime ?? ''} /></div>
		</div>
		<label class="checkbox"><input type="checkbox" name="att" checked={g.takesAttendance} /> Take attendance at each meeting</label>
		<label class="checkbox"><input type="checkbox" name="active" checked={g.active} /> Active</label>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (open = '')}>Cancel</button><button class="btn primary" type="submit">Save</button></div>
	</form>
</Modal>

<Modal open={open === 'add'} onclose={() => (open = '')} title="Add to {g.name}" icon="userPlus">
	<div class="form-stack">
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field mid"><label for="a-role">As</label><select id="a-role" bind:value={addRole}>{#each ['leader', 'assistant', 'member'] as r}<option value={r}>{roleLabel(r)}</option>{/each}</select></div>
		<div class="field wide"><label for="a-q">Find the person</label><input id="a-q" bind:value={query} oninput={search} autocomplete="off" placeholder="for example Sampleton" /></div>
		<ul class="results">{#each results as r (r.id)}<li><button class="pickrow" type="button" onclick={() => add(r.id)}>{r.firstName} {r.lastName}</button></li>{/each}</ul>
	</div>
</Modal>

<Modal open={leaving !== null} onclose={() => (leaving = null)} title="Remove {leaving?.name ?? ''} from the group" icon="ban" tint="rk">
	<form onsubmit={leave}>
		<p class="muted">They stay in the group's history with the date they left.</p>
		<div class="field mid"><label for="l-date">Left on</label><input id="l-date" name="leftOn" type="date" required value={todayIso()} /></div>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (leaving = null)}>Cancel</button><button class="btn danger" type="submit">Remove</button></div>
	</form>
</Modal>

<style>
	.choices { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: .5rem; }
	.results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .375rem; }
	.pickrow { width: 100%; text-align: left; min-height: 2.75rem; padding: .375rem .75rem; border-radius: .75rem; border: 1.5px solid var(--fb); background: var(--sf); color: var(--tx); font: 600 1rem var(--font); cursor: pointer; }
</style>
