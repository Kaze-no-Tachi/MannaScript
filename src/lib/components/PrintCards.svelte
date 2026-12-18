<script lang="ts">
	/**
	 * "Print visitor cards": asks one per 4 x 6 card or four per letter sheet (starting from the
	 * printer's last choice, which the server remembers) and opens the PDF.
	 */
	import { page } from '$app/state';
	import Modal from './Modal.svelte';
	import Icon from './Icon.svelte';
	let { people = [], query = '', label = 'Print visitor cards', small = false }: { people?: string[]; query?: string; label?: string; small?: boolean } = $props();
	let open = $state(false);
	let layout = $state<'card' | 'sheet'>((page.data.me?.cardLayout as 'card' | 'sheet' | undefined) ?? 'card');
	const href = $derived(`/api/v1/visitor-cards?${query || `people=${people.join(',')}`}&layout=${layout}`);
	const count = $derived(query ? null : people.length);
</script>

<button class="btn" class:small type="button" onclick={() => (open = true)} disabled={!query && !people.length}><Icon name="idCard" size={18} />{label}</button>
<Modal bind:open title="Print visitor cards" subtitle={count === null ? 'One card per stop, in the sheet order' : `${count} ${count === 1 ? 'card' : 'cards'}, front and back`} icon="idCard">
	<fieldset>
		<legend>Paper</legend>
		<div class="form-stack" style="gap: .5rem">
			<label class="choice"><input type="radio" name="layout" value="card" bind:group={layout} /> One per 4 × 6 card</label>
			<label class="choice"><input type="radio" name="layout" value="sheet" bind:group={layout} /> Four per letter sheet, with cut marks</label>
		</div>
	</fieldset>
	<p class="small muted" style="margin-top: .75rem">Print on both sides, flipping on the long edge. Cards carry addresses: the print is recorded in the audit log.</p>
	<div class="row foot">
		<button class="btn" type="button" onclick={() => (open = false)}>Cancel</button>
		<a class="btn primary" {href} target="_blank" rel="noopener" onclick={() => (open = false)}>Print</a>
	</div>
</Modal>
