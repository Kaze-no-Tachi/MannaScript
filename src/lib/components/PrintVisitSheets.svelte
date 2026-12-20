<script lang="ts">
	/**
	 * "Print visit sheets": opens the PDF, one stop per half-letter sheet, two to a page, one side only.
	 * Sheets carry addresses: each print is recorded in the audit log.
	 */
	import Icon from './Icon.svelte';
	let { people = [], query = '', label = 'Print visit sheets', small = false }: { people?: string[]; query?: string; label?: string; small?: boolean } = $props();
	const href = $derived(`/api/v1/visit-sheets?${query || `people=${people.join(',')}`}`);
	const empty = $derived(!query && !people.length);
</script>

{#if empty}
	<button class="btn" class:small type="button" disabled><Icon name="printer" size={18} />{label}</button>
{:else}
	<a class="btn" class:small {href} target="_blank" rel="noopener" title="One stop per half sheet, two to a page, one side"><Icon name="printer" size={18} />{label}</a>
{/if}
