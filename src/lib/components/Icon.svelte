<script lang="ts">
	/** A Lucide icon: decoration only (the text label always stays). */
	import { ICONS, type IconName } from '#lib/icons';
	let { name, size = 20 }: { name: IconName; size?: number } = $props();
	let C = $derived(ICONS[name]);
</script>

<C {size} strokeWidth={2} aria-hidden="true" focusable="false" />
