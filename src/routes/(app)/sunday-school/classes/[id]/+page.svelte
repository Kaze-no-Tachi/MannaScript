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
	import { fmtDate, fmtMoney, todayIso } from '#lib/format';
	import { gradeLabel } from '#lib/sundaySchool';
	let { data } = $props();
	const sort = new TableSort<(typeof data.reports)[number]>(
		'class-reports',
		{
			date: { label: 'Sunday', type: 'date', get: (x) => x.date },
			enrolled: { label: 'Enrolled', type: 'number', get: (x) => x.enrolled },
			present: { label: 'Present', type: 'number', get: (x) => x.present },
			visitors: { label: 'Visitors', type: 'number', get: (x) => x.visitors },
			bibles: { label: 'Bibles', type: 'number', get: (x) => x.bibles },
			offering: { label: 'Offering', type: 'number', get: (x) => x.offeringCents }
		},
		{ param: 'reports' }
	);
	let g = $derived(data.group);
	let dep = $derived(data.departments.find((d) => d.id === g.departmentId) ?? null);
	let open = $state<'' | 'edit' | 'add' | 'sub'>('');
	let error = $state('');
	let note = $state('');
	let addRole = $state<'leader' | 'assistant' | 'member'>('member');
	let query = $state('');
	let results = $state<{ id: string; firstName: string; lastName: string }[]>([]);
	let subFor = $state<{ id: string; name: string } | null>(null);
	let leaving = $state<{ id: string; name: string } | null>(null);
	const ROLE: Record<string, string> = { leader: 'Teacher', assistant: 'Helper', member: 'Student' };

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
		const v = (k: string) => String(fd.get(k) ?? '');
		act(
			() => call('PATCH', `/api/v1/groups/${g.id}`, { name: v('name'), departmentId: v('department'), room: v('room'), meetingTime: v('time'), gender: v('gender'), gradeMin: v('gradeMin'), gradeMax: v('gradeMax'), ageMin: v('ageMin'), ageMax: v('ageMax'), description: v('description'), active: fd.get('active') === 'on' }),
			() => (open = '')
		);
	}
	async function search() {
		if (query.trim().length < 2) {
			results = [];
			return;
		}
		results = await call('GET', `/api/v1/people?q=${encodeURIComponent(query)}&limit=12`);
	}
	function add(personId: string, name: string) {
		if (open === 'sub') {
			subFor = { id: personId, name };
			query = '';
			results = [];
			return;
		}
		act(() => call('POST', `/api/v1/groups/${g.id}/members`, { personId, role: addRole }), () => {
			query = '';
			results = [];
			open = '';
		});
	}
	function addSub(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('POST', `/api/v1/groups/${g.id}/members`, { personId: subFor!.id, role: 'assistant', substitute: true, joinedOn: String(fd.get('from')), leftOn: String(fd.get('to')) }), () => {
			subFor = null;
			open = '';
		});
	}
	function leave(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('PATCH', `/api/v1/group-members/${leaving!.id}`, { leftOn: String(fd.get('leftOn')) }), () => (leaving = null));
	}
	const setRole = (id: string, role: string) => act(() => call('PATCH', `/api/v1/group-members/${id}`, { role }));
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
		if (!confirm(`Remove ${g.name}? Its students, reports and attendance history are kept.`)) return;
		await act(() => call('DELETE', `/api/v1/groups/${g.id}`), () => goto('/sunday-school'));
	}
	const rules = $derived(
		[
			g.gradeMin !== null || g.gradeMax !== null ? [gradeLabel(g.gradeMin), gradeLabel(g.gradeMax)].filter(Boolean).join(' to ') : '',
			g.ageMin !== null || g.ageMax !== null ? `Ages ${g.ageMin ?? ''} to ${g.ageMax ?? ''}` : '',
			g.gender === 'male' ? 'Boys or men' : g.gender === 'female' ? 'Girls or ladies' : ''
		].filter(Boolean).join(', ')
	);
</script>

<svelte:head><title>{g.name} · Sunday school · MannaScript</title></svelte:head>
<a class="back" href="/sunday-school">Back to Sunday school</a>
<div class="head-card">
	<div class="mono" aria-hidden="true"><Icon name="book" size={40} /></div>
	<div class="who">
		<h1>{g.name}</h1>
		<div class="pills">
			{#if dep}<span class="chip info">{dep.name}</span>{/if}
			{#if g.room}<span class="chip neutral">{g.room}</span>{/if}
			{#if g.meetingTime}<span class="chip neutral">{[g.meetingDay, g.meetingTime].filter(Boolean).join(', ')}</span>{/if}
			<span class="chip neutral">{data.members.length} enrolled</span>
			{#if !g.active}<span class="chip warn">Inactive</span>{/if}
		</div>
	</div>
	<div class="acts">
		{#if data.canReport}<a class="btn primary" href="/sunday-school/my-class?class={g.id}"><Icon name="userCheck" size={18} />Take roll</a>{/if}
		{#if data.can.edit}<button class="btn" type="button" onclick={() => (open = 'edit')}><Icon name="pencil" size={18} />Edit</button>{/if}
		<a class="btn" href="/api/v1/groups/{g.id}/roster" target="_blank" rel="noopener"><Icon name="printer" size={18} />Roster</a>
		<button class="btn" type="button" onclick={copyEmails}><Icon name="mail" size={18} />Copy emails</button>
		<a class="btn" href="/api/v1/groups/{g.id}/export"><Icon name="upload" size={18} />Export CSV</a>
	</div>
</div>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}
{#if note}<p class="alert ok" role="status">{note}</p>{/if}

<div class="cols">
	<div class="main">
		<Section title="Students" subtitle="{data.members.length} enrolled" icon="people" tint="nv">
			{#snippet actions()}{#if data.can.edit}<button class="btn small" type="button" onclick={() => { addRole = 'member'; open = 'add'; }}><Icon name="plus" size={18} />Add</button>{/if}{/snippet}
			<div class="stack" style="gap: .5rem">
				{#each data.members as m (m.id)}
					<div class="rowcard">
						<Avatar photoKey={m.photoKey} first={m.name} last={m.lastName} />
						<div style="flex: 1; min-width: 0">{#if m.personId}<a class="nm" href="/members/{m.personId}" style="text-decoration: none">{m.name}</a>{:else}<span class="nm">{m.name}</span>{/if}<div class="small muted">{m.household ?? ''}{m.joinedOn ? ` · since ${fmtDate(m.joinedOn)}` : ''}</div></div>
						{#if data.can.edit}<button class="linkbtn small" type="button" onclick={() => (leaving = { id: m.id, name: m.name })}>Remove</button>{/if}
					</div>
				{:else}<p class="muted">No students yet.</p>{/each}
			</div>
		</Section>
		<Section title="Reports" subtitle={data.reports.length ? `Last sent ${fmtDate(data.reports[0].date)}` : 'None yet'} icon="calendar" tint="gn">
			{#if data.reports.length}
				<SortBar {sort} />
				<div class="table-wrap">
					<table class="t">
						<thead><tr><SortTh {sort} key="date">Sunday</SortTh><SortTh {sort} key="enrolled" class="num">Enrolled</SortTh><SortTh {sort} key="present" class="num">Present</SortTh><SortTh {sort} key="visitors" class="num">Visitors</SortTh><SortTh {sort} key="bibles" class="num">Bibles</SortTh><SortTh {sort} key="offering" class="num">Offering</SortTh></tr></thead>
						<tbody>{#each sort.rows(data.reports) as r (r.date)}<tr><th scope="row">{fmtDate(r.date)}</th><td class="num">{r.enrolled}</td><td class="num">{r.present}</td><td class="num">{r.visitors}</td><td class="num">{r.bibles ?? ''}</td><td class="num">{r.offeringCents === null ? '' : fmtMoney(r.offeringCents)}</td></tr>{/each}</tbody>
					</table>
				</div>
			{:else}<p class="muted">The teacher sends a report each Sunday from My class.</p>{/if}
		</Section>
	</div>
	<div class="side">
		<Section title="Teachers" subtitle="Teachers and helpers take the roll and send the report" icon="person" tint="nv">
			{#snippet actions()}{#if data.can.edit}<button class="btn small" type="button" onclick={() => { addRole = 'leader'; open = 'add'; }}><Icon name="plus" size={18} />Add</button>{/if}{/snippet}
			<div class="stack" style="gap: .5rem">
				{#each data.leaders as m (m.id)}
					<div class="rowcard">
						<Avatar photoKey={m.photoKey} first={m.name} last={m.lastName} />
						<div style="flex: 1; min-width: 0">{#if m.personId && data.canSeePeople}<a class="nm" href="/members/{m.personId}" style="text-decoration: none">{m.name}</a>{:else}<span class="nm">{m.name}</span>{/if}<div class="small muted">{ROLE[m.role]}</div></div>
						{#if data.can.edit}
							{#if m.role === 'leader'}<button class="linkbtn small" type="button" onclick={() => setRole(m.id, 'assistant')}>Make helper</button>{:else}<button class="linkbtn small" type="button" onclick={() => setRole(m.id, 'leader')}>Make teacher</button>{/if}
							<button class="linkbtn small" type="button" onclick={() => (leaving = { id: m.id, name: m.name })}>Remove</button>
						{/if}
					</div>
				{:else}<p class="muted">No teacher yet.</p>{/each}
			</div>
		</Section>
		<Section title="Substitutes" subtitle="Fill in for the dates given, then drop off" icon="clock" tint="gy">
			{#snippet actions()}{#if data.can.edit}<button class="btn small" type="button" onclick={() => { subFor = null; open = 'sub'; }}><Icon name="plus" size={18} />Add</button>{/if}{/snippet}
			{#each data.substitutes as m (m.id)}
				<div class="rowcard" style="margin-bottom: .5rem"><div style="flex: 1; min-width: 0"><span class="nm">{m.name}</span><div class="small muted">{fmtDate(m.joinedOn)} to {fmtDate(m.leftOn)}</div></div>{#if data.can.edit}<button class="linkbtn small" type="button" onclick={() => (leaving = { id: m.id, name: m.name })}>End</button>{/if}</div>
			{:else}<p class="muted">No substitute scheduled.</p>{/each}
		</Section>
		<Section title="About" icon="list" tint="gy">
			<div class="kv"><div class="k">Department</div><div class="v">{dep?.name ?? 'None'}</div></div>
			<div class="kv"><div class="k">Promotion</div><div class="v">{rules || (dep?.audience === 'adult' ? 'Adults choose their class; never promoted' : 'Uses the department’s range')}</div></div>
			{#if g.description}<p style="white-space: pre-wrap">{g.description}</p>{/if}
		</Section>
		<Section title="History" subtitle="{data.former.length} former" icon="clock" tint="gy" open={false}>
			{#each data.former as m (m.id)}<div class="kv"><div class="v">{m.name}</div><div class="k">{m.substitute ? 'Substitute' : ROLE[m.role]}{m.joinedOn ? `, ${fmtDate(m.joinedOn)}` : ''} to {fmtDate(m.leftOn)}</div></div>{:else}<p class="muted">No one has left this class.</p>{/each}
		</Section>
		{#if data.can.edit}
			<Section title="Remove this class" subtitle="Students, reports and attendance history are kept" icon="lock" tint="rk" open={false}>
				<button class="btn danger" type="button" onclick={remove}><Icon name="ban" size={18} />Remove class</button>
			</Section>
		{/if}
	</div>
</div>

<Modal open={open === 'edit'} onclose={() => (open = '')} title="Edit class" icon="book">
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field wide"><label for="e-name">Name</label><input id="e-name" name="name" required value={g.name} /></div>
		<div class="form-grid">
			<div class="field mid"><label for="e-dep">Department</label><select id="e-dep" name="department" value={g.departmentId ?? ''}>{#each data.departments as d}<option value={d.id}>{d.name}</option>{/each}<option value="">No department</option></select></div>
			<div class="field mid"><label for="e-room">Room</label><input id="e-room" name="room" value={g.room ?? ''} /></div>
			<div class="field mid"><label for="e-time">At</label><input id="e-time" name="time" value={g.meetingTime ?? ''} /></div>
		</div>
		<fieldset>
			<legend>Who belongs (for promotion)</legend>
			<p class="small muted">Leave blank to use the department's range. Grade 0 is kindergarten.</p>
			<div class="form-grid">
				<div class="field narrow"><label for="e-gmin">Lowest grade</label><input id="e-gmin" name="gradeMin" type="number" min="-1" max="13" value={g.gradeMin ?? ''} /></div>
				<div class="field narrow"><label for="e-gmax">Highest grade</label><input id="e-gmax" name="gradeMax" type="number" min="-1" max="13" value={g.gradeMax ?? ''} /></div>
				<div class="field narrow"><label for="e-amin">Youngest age</label><input id="e-amin" name="ageMin" type="number" min="0" max="120" value={g.ageMin ?? ''} /></div>
				<div class="field narrow"><label for="e-amax">Oldest age</label><input id="e-amax" name="ageMax" type="number" min="0" max="120" value={g.ageMax ?? ''} /></div>
				<div class="field mid"><label for="e-gender">Boys or girls</label><select id="e-gender" name="gender" value={g.gender ?? ''}><option value="">Both</option><option value="male">Boys or men</option><option value="female">Girls or ladies</option></select></div>
			</div>
		</fieldset>
		<div class="field wide"><label for="e-desc">Description</label><textarea id="e-desc" name="description">{g.description ?? ''}</textarea></div>
		<label class="checkbox"><input type="checkbox" name="active" checked={g.active} /> Active</label>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (open = '')}>Cancel</button><button class="btn primary" type="submit">Save</button></div>
	</form>
</Modal>

<Modal open={open === 'add' || open === 'sub'} onclose={() => { open = ''; subFor = null; }} title={open === 'sub' ? 'Add a substitute' : `Add to ${g.name}`} icon="userPlus">
	{#if open === 'sub' && subFor}
		<form onsubmit={addSub}>
			{#if error}<p class="alert error" role="alert">{error}</p>{/if}
			<p><strong>{subFor.name}</strong> fills in from the first Sunday to the last, then drops off this class.</p>
			<div class="form-grid">
				<div class="field mid"><label for="s-from">First Sunday</label><input id="s-from" name="from" type="date" required value={todayIso()} /></div>
				<div class="field mid"><label for="s-to">Last Sunday</label><input id="s-to" name="to" type="date" required value={todayIso()} /></div>
			</div>
			<div class="row foot"><button class="btn" type="button" onclick={() => (subFor = null)}>Back</button><button class="btn primary" type="submit">Add substitute</button></div>
		</form>
	{:else}
		<div class="form-stack">
			{#if error}<p class="alert error" role="alert">{error}</p>{/if}
			{#if open === 'add'}<div class="field mid"><label for="a-role">As</label><select id="a-role" bind:value={addRole}><option value="member">Student</option><option value="leader">Teacher</option><option value="assistant">Helper</option></select></div>{/if}
			<div class="field wide"><label for="a-q">Find the person</label><input id="a-q" bind:value={query} oninput={search} autocomplete="off" placeholder="for example Sampleton" /></div>
			<ul class="results">{#each results as r (r.id)}<li><button class="pickrow" type="button" onclick={() => add(r.id, `${r.firstName} ${r.lastName}`)}>{r.firstName} {r.lastName}</button></li>{/each}</ul>
		</div>
	{/if}
</Modal>

<Modal open={leaving !== null} onclose={() => (leaving = null)} title="Remove {leaving?.name ?? ''} from the class" icon="ban" tint="rk">
	<form onsubmit={leave}>
		<p class="muted">They stay in the class's history with the date they left.</p>
		<div class="field mid"><label for="l-date">Left on</label><input id="l-date" name="leftOn" type="date" required value={todayIso()} /></div>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (leaving = null)}>Cancel</button><button class="btn danger" type="submit">Remove</button></div>
	</form>
</Modal>

<style>
	.results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .375rem; }
	.pickrow { width: 100%; text-align: left; min-height: 2.75rem; padding: .375rem .75rem; border-radius: .75rem; border: 1.5px solid var(--fb); background: var(--sf); color: var(--tx); font: 600 1rem var(--font); cursor: pointer; }
</style>
