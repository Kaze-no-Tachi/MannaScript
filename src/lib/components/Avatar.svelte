<script lang="ts">
	/** A photo, or initials on one of the tint pairs (picked from the surname so a family shares a color). */
	let { photoKey = null, first = '', last = '', size = 'sm', alt = '' }: { photoKey?: string | null; first?: string; last?: string; size?: 'sm' | 'lg'; alt?: string } = $props();
	const tints = ['tint-nv', 'tint-gn', 'tint-gd', 'tint-gy'];
	let ini = $derived(`${first.charAt(0)}${last.charAt(0)}`.toUpperCase());
	let tint = $derived(tints[(last.charCodeAt(0) || 0) % tints.length]);
</script>

{#if photoKey}
	<img class="av" class:lg={size === 'lg'} src="/photos/{photoKey}?size={size === 'lg' ? 'full' : 'thumb'}" alt={alt} />
{:else}
	<span class="av {tint}" class:lg={size === 'lg'} aria-hidden={alt ? undefined : 'true'}>{ini}</span>
{/if}
