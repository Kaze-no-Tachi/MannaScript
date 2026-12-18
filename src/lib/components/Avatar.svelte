<script lang="ts">
	let { photoKey = null, first = '', last = '', size = 'sm', alt = '' }: { photoKey?: string | null; first?: string; last?: string; size?: 'sm' | 'lg'; alt?: string } = $props();
	const palettes = [
		['#E8EFF7', '#1F4E79'],
		['#EFE9F7', '#4E3A79'],
		['#F7EDE6', '#7A3E12'],
		['#E6F2E9', '#2F6B3F'],
		['#EEF0F3', '#3A4350']
	];
	let ini = $derived(`${first.charAt(0)}${last.charAt(0)}`.toUpperCase());
	let pal = $derived(palettes[(last.charCodeAt(0) || 0) % palettes.length]);
</script>

{#if photoKey}
	<img class="av" class:lg={size === 'lg'} src="/photos/{photoKey}?size={size === 'lg' ? 'full' : 'thumb'}" alt={alt} />
{:else}
	<span class="av" class:lg={size === 'lg'} style="background:{pal[0]};color:{pal[1]}" aria-hidden={alt ? undefined : 'true'}>{ini}</span>
{/if}
