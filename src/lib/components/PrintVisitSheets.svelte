<script lang="ts">
	/**
	 * "Print visit sheets": one stop per half-letter sheet, two to a page, one side only. Each sheet's QR
	 * code is a visit link that works without signing in until the time chosen here (11:59 pm tonight by
	 * default, at most 7 days). Printing makes those links, so it needs visitation.log. Each print is
	 * recorded in the audit log.
	 */
	import { page } from '$app/state';
	import Icon from './Icon.svelte';
	import Modal from './Modal.svelte';
	let { people = [], query = '', label = 'Print visit sheets', small = false }: { people?: string[]; query?: string; label?: string; small?: boolean } = $props();
	let open = $state(false);
	const allowed = $derived(((page.data.me?.perms as string[] | undefined) ?? []).includes('visitation.log'));
	const empty = $derived(!query && !people.length);
	const fields = $derived(query ? [...new URLSearchParams(query).entries()] : [['people', people.join(',')] as [string, string]]);

	const local = (d: Date) => {
		const p = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
	};
	const tonight = () => {
		const d = new Date();
		d.setHours(23, 59, 0, 0);
		return d;
	};
	let until = $state(local(tonight()));
	const max = $derived(local(new Date(Date.now() + 7 * 86_400_000)));
	let iso = $derived(until ? new Date(until).toISOString() : '');
</script>

{#if allowed}
	<button class="btn" class:small type="button" disabled={empty} onclick={() => { until = local(tonight()); open = true; }}><Icon name="printer" size={18} />{label}</button>
	<Modal bind:open title="Print visit sheets" subtitle="One stop per half sheet, two to a page, one side" icon="printer">
		<form method="POST" action="/api/v1/visit-sheets" target="_blank" onsubmit={() => setTimeout(() => (open = false), 0)}>
			{#each fields as [k, v] (k)}<input type="hidden" name={k} value={v} />{/each}
			<input type="hidden" name="expiresAt" value={iso} />
			<div class="field">
				<label for="pvs-until">QR codes work until</label>
				<input id="pvs-until" type="datetime-local" bind:value={until} max={max} required aria-describedby="pvs-h" />
				<span class="hint" id="pvs-h">Anyone with the sheet can report the visit by scanning it, without signing in, until then. At most 7 days.</span>
			</div>
			<p class="small muted">Sheets carry addresses; the print is recorded in the audit log.</p>
			<div class="row foot"><button class="btn" type="button" data-close onclick={() => (open = false)}>Cancel</button><button class="btn primary" type="submit">Print</button></div>
		</form>
	</Modal>
{/if}
