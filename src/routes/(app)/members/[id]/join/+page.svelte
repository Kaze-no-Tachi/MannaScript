<script lang="ts">
	import { goto } from '$app/navigation';
	import { call, fieldError } from '#lib/api';
	import { fmtDate } from '#lib/format';
	let { data } = $props();
	const p = $derived(data.person);
	const todayIso = (() => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	})();
	let joining = $derived(data.canBaptize ? 'received_experience_baptism' : 'received_letter');
	let receivedDate = $state(todayIso);
	let error = $state('');
	let err: unknown = $state(null);
	let saving = $state(false);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		err = null;
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const s = (k: string) => String(fd.get(k) ?? '').trim();
		saving = true;
		try {
			await call('POST', `/api/v1/people/${p.id}/join`, { joining, receivedDate, businessMeetingDate: s('businessMeetingDate'), church: s('church'), baptismDate: s('baptismDate'), baptizedBy: s('baptizedBy') });
			await goto(`/members/${p.id}`, { invalidateAll: true });
		} catch (e2) {
			err = e2;
			error = (e2 as Error).message;
			saving = false;
		}
	}
</script>

<svelte:head><title>Join {p.firstName} {p.lastName} · MannaScript</title></svelte:head>
<a class="back" href="/members/{p.id}">Back to {p.preferredName ?? p.firstName} {p.lastName}</a>
<div class="page-head"><h1>Receive {p.preferredName ?? p.firstName} {p.lastName} into membership</h1><p>Everything already recorded about them stays: their visits, salvation and household.</p></div>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}
<form class="stack card" onsubmit={submit} novalidate data-guard>
	<div class="field" style="max-width: 420px">
		<label for="joining">How are they being received?</label>
		<select id="joining" bind:value={joining}>
			{#if data.canBaptize}<option value="received_experience_baptism">Received by experience and baptism</option>{/if}
			<option value="received_letter">Received by letter</option>
			<option value="received_statement">Received by statement</option>
		</select>
	</div>
	<div class="form-grid">
		<div class="field"><label for="recv">Date received</label><input id="recv" type="date" bind:value={receivedDate} required /><span class="err">{fieldError(err, 'receivedDate')}</span></div>
		<div class="field"><label for="meeting">Business meeting date (optional)</label><input id="meeting" name="businessMeetingDate" type="date" /></div>
		{#if joining === 'received_letter'}<div class="field"><label for="church">From which church</label><input id="church" name="church" placeholder="for example Calvary Baptist Church, Henderson, KY" /></div>{/if}
		{#if joining === 'received_experience_baptism' && data.baptism}
			<p class="field">Baptized here {fmtDate(data.baptism.eventDate, '(date not known)')}{data.baptism.byWhom ? ` by ${data.baptism.byWhom}` : ''}. That baptism is used; no second one is recorded.</p>
		{:else if joining === 'received_experience_baptism'}
			<div class="field"><label for="bdate">Baptism date</label><input id="bdate" name="baptismDate" type="date" /><span class="hint">Leave blank if baptized the day they were received.</span></div>
			<div class="field"><label for="bby">Baptized by</label><input id="bby" name="baptizedBy" /></div>
		{/if}
	</div>
	<div class="row"><button class="btn primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Receive into membership'}</button><a class="btn" href="/members/{p.id}">Cancel</a></div>
</form>

<style>
	.err { min-height: 1em; font-size: .75rem; color: var(--rk); }
</style>
