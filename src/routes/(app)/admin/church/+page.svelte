<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { call, formObject } from '$lib/api';
	let { data } = $props();
	let msg = $state('');
	let error = $state('');
	async function save(e: SubmitEvent) {
		e.preventDefault();
		msg = error = '';
		try {
			await call('PATCH', '/api/v1/settings/church', formObject(e.currentTarget as HTMLFormElement));
			msg = 'Saved.';
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
	const s = $derived(data.settings);
</script>

<svelte:head><title>Church settings · MannaScript</title></svelte:head>
<section class="card">
	<h2>Church</h2>
	<p class="muted" style="margin: -8px 0 14px">Printed on letters of transfer, the clerk's report and the directory.</p>
	{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}
	{#if error}<p class="alert error" role="alert">{error}</p>{/if}
	<form class="stack" onsubmit={save}>
		<div class="form-grid">
			<div class="field"><label for="cn">Church name</label><input id="cn" name="name" required value={s.name} /></div>
			<div class="field"><label for="ca">Street address</label><input id="ca" name="address" value={s.address} /></div>
			<div class="field"><label for="cc">City, state ZIP</label><input id="cc" name="city" value={s.city} /></div>
			<div class="field"><label for="cp">Phone</label><input id="cp" name="phone" value={s.phone} /></div>
			<div class="field"><label for="pn">Pastor</label><input id="pn" name="pastorName" value={s.pastorName} /></div>
			<div class="field"><label for="cl">Church clerk</label><input id="cl" name="clerkName" value={s.clerkName} /></div>
		</div>
		<div><button class="btn primary" type="submit">Save</button></div>
	</form>
</section>
