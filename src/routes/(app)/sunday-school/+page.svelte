<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Modal from '#lib/components/Modal.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { call } from '#lib/api';
	import { fmtDate } from '#lib/format';
	import { AUDIENCE_LABEL, AUDIENCES, gradeLabel } from '#lib/sundaySchool';
	let { data } = $props();
	type Dep = (typeof data.departments)[number];
	let open = $state<'' | 'class' | 'departments' | 'department'>('');
	let error = $state('');
	let editing = $state<Partial<Dep> | null>(null);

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
	async function addClass(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			const g = await call<{ id: string }>('POST', '/api/v1/groups', { kind: 'class', name: String(fd.get('name')), departmentId: String(fd.get('department') ?? ''), room: String(fd.get('room') ?? ''), meetingDay: 'Sunday', meetingTime: String(fd.get('time') ?? '') });
			goto(`/sunday-school/classes/${g.id}`);
		} catch (err) {
			error = (err as Error).message;
		}
	}
	function saveDepartment(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const body = { name: String(fd.get('name')), audience: String(fd.get('audience')), ageMin: String(fd.get('ageMin') ?? ''), ageMax: String(fd.get('ageMax') ?? ''), gradeMin: String(fd.get('gradeMin') ?? ''), gradeMax: String(fd.get('gradeMax') ?? ''), active: fd.get('active') === 'on' };
		act(() => (editing?.id ? call('PATCH', `/api/v1/sunday-school/departments/${editing.id}`, body) : call('POST', '/api/v1/sunday-school/departments', body)), () => (open = 'departments'));
	}
	const range = (d: Dep) => (d.gradeMin !== null || d.gradeMax !== null ? [gradeLabel(d.gradeMin), gradeLabel(d.gradeMax)].filter(Boolean).join(' to ') : d.ageMin !== null || d.ageMax !== null ? `Ages ${d.ageMin ?? ''} to ${d.ageMax ?? ''}` : d.audience === 'adult' ? 'By choice' : '');
	let shown = $derived(data.departments.filter((d) => d.active || d.classes.length));
</script>

<svelte:head><title>Sunday school · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Sunday school</h1><p>Departments and classes. Adult classes are by choice; children and youth move up on promotion Sunday.</p></div>
	{#if data.can.edit}
		<div class="row">
			<button class="btn" type="button" onclick={() => (open = 'departments')}><Icon name="list" size={18} />Departments</button>
			<button class="btn primary" type="button" onclick={() => (open = 'class')}><Icon name="plus" size={18} />Add a class</button>
		</div>
	{/if}
</div>

<nav class="row notin" aria-label="Not in a class">
	<span class="muted">Not in a class:</span>
	{#each AUDIENCES as a}<a class="pill" href="/sunday-school/not-in-class?audience={a}">{AUDIENCE_LABEL[a]} ({data.notInClass[a]})</a>{/each}
	<a class="pill" href="/sunday-school/report">Sunday school report</a>
</nav>

{#each shown as d (d.id)}
	<section class="dep" aria-labelledby="dep-{d.id}">
		<h2 id="dep-{d.id}">{d.name} <span class="small muted">{range(d)}</span>{#if !d.active} <span class="chip neutral">Not active</span>{/if}</h2>
		<div class="cards">
			{#each d.classes as c (c.id)}
				<a class="card cls" href="/sunday-school/classes/{c.id}">
					<span class="nm">{c.name}</span>{#if !c.active} <span class="chip neutral">Inactive</span>{/if}
					<span class="small muted">{c.teachers ?? 'No teacher yet'}{c.room ? ` · ${c.room}` : ''}</span>
					<span class="nums"><span><strong>{c.enrolled}</strong> enrolled</span>{#if c.lastDate}<span><strong>{c.lastPresent}</strong> present {fmtDate(c.lastDate)}</span>{:else}<span class="muted">No report yet</span>{/if}</span>
				</a>
			{:else}<p class="muted">No classes in this department.</p>{/each}
		</div>
	</section>
{/each}
{#if data.unassigned.length}
	<section class="dep" aria-labelledby="dep-none">
		<h2 id="dep-none">No department</h2>
		<div class="cards">
			{#each data.unassigned as c (c.id)}
				<a class="card cls" href="/sunday-school/classes/{c.id}"><span class="nm">{c.name}</span><span class="small muted">{c.teachers ?? 'No teacher yet'}</span><span class="nums"><span><strong>{c.enrolled}</strong> enrolled</span></span></a>
			{/each}
		</div>
	</section>
{/if}

<Modal open={open === 'class'} onclose={() => (open = '')} title="Add a class" icon="book">
	<form onsubmit={addClass}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field wide"><label for="c-name">Name</label><input id="c-name" name="name" required placeholder="for example Primary girls" /></div>
		<div class="field mid"><label for="c-dep">Department</label><select id="c-dep" name="department">{#each data.departments.filter((x) => x.active) as d}<option value={d.id}>{d.name}</option>{/each}<option value="">No department</option></select></div>
		<div class="form-grid">
			<div class="field mid"><label for="c-room">Room</label><input id="c-room" name="room" placeholder="for example Room 4" /></div>
			<div class="field mid"><label for="c-time">At</label><input id="c-time" name="time" placeholder="for example 9:45 a.m." /></div>
		</div>
		<p class="small muted">Add the teacher and students on the class's page.</p>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (open = '')}>Cancel</button><button class="btn primary" type="submit">Add class</button></div>
	</form>
</Modal>

<Modal open={open === 'departments'} onclose={() => (open = '')} title="Departments" icon="list">
	<div class="form-stack">
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="table-wrap">
			<table class="t">
				<thead><tr><th>Department</th><th>For</th><th>Range</th><th><span class="sr-only">Change</span></th></tr></thead>
				<tbody>
					{#each data.departments as d (d.id)}<tr><th scope="row">{d.name}{#if !d.active} <span class="chip neutral">Not active</span>{/if}</th><td>{AUDIENCE_LABEL[d.audience as keyof typeof AUDIENCE_LABEL]}</td><td>{range(d)}</td><td><button class="linkbtn small" type="button" onclick={() => { editing = d; open = 'department'; }}>Edit<span class="sr-only"> {d.name}</span></button></td></tr>{/each}
				</tbody>
			</table>
		</div>
		<div class="row foot"><button class="btn" type="button" onclick={() => { editing = { audience: 'children', active: true }; open = 'department'; }}><Icon name="plus" size={18} />Add a department</button><button class="btn" type="button" data-close onclick={() => (open = '')}>Done</button></div>
	</div>
</Modal>

<Modal open={open === 'department'} onclose={() => (open = 'departments')} title={editing?.id ? `Edit ${editing.name}` : 'Add a department'} icon="list">
	{#if editing}
		<form onsubmit={saveDepartment}>
			{#if error}<p class="alert error" role="alert">{error}</p>{/if}
			<div class="field wide"><label for="d-name">Name</label><input id="d-name" name="name" required value={editing.name ?? ''} /></div>
			<div class="field mid"><label for="d-aud">For</label><select id="d-aud" name="audience" value={editing.audience}>{#each AUDIENCES as a}<option value={a}>{AUDIENCE_LABEL[a]}</option>{/each}</select></div>
			<p class="small muted">Promotion places children and youth by grade when a grade range is set, otherwise by age. Grade 0 is kindergarten. Adults are never placed or promoted.</p>
			<div class="form-grid">
				<div class="field narrow"><label for="d-gmin">Lowest grade</label><input id="d-gmin" name="gradeMin" type="number" min="-1" max="13" value={editing.gradeMin ?? ''} /></div>
				<div class="field narrow"><label for="d-gmax">Highest grade</label><input id="d-gmax" name="gradeMax" type="number" min="-1" max="13" value={editing.gradeMax ?? ''} /></div>
				<div class="field narrow"><label for="d-amin">Youngest age</label><input id="d-amin" name="ageMin" type="number" min="0" max="120" value={editing.ageMin ?? ''} /></div>
				<div class="field narrow"><label for="d-amax">Oldest age</label><input id="d-amax" name="ageMax" type="number" min="0" max="120" value={editing.ageMax ?? ''} /></div>
			</div>
			<label class="checkbox"><input type="checkbox" name="active" checked={editing.active ?? true} /> Active (shown on the Sunday school page)</label>
			<div class="row foot"><button class="btn" type="button" onclick={() => (open = 'departments')}>Cancel</button><button class="btn primary" type="submit">Save</button></div>
		</form>
	{/if}
</Modal>

<style>
	.notin { margin: .25rem 0 1.25rem; }
	.dep { margin-bottom: 1.75rem; }
	.dep h2 { font-size: 1.375rem; margin: 0 0 .75rem; }
	.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(16rem, 100%), 1fr)); gap: .875rem; }
	.cls { display: flex; flex-direction: column; gap: .375rem; text-decoration: none; color: var(--tx); }
	.cls .nm { font-weight: 800; font-size: 1.125rem; color: var(--lk); }
	.cls .nums { display: flex; flex-wrap: wrap; gap: .25rem 1rem; margin-top: .25rem; }
</style>
