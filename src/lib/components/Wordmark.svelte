<script lang="ts">
	/** The book mark and the Libre Caslon wordmark. "light" draws it white for the navy sidebar. */
	let { size = 34, subtitle = '', light = false }: { size?: number; subtitle?: string; light?: boolean } = $props();
</script>

<div class="wm" class:light>
	<svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
		<path d="M12 38c17-7 33-6 48 4v56c-15-10-31-11-48-4z" fill="none" stroke="currentColor" stroke-width="8" stroke-linejoin="round" />
		<path d="M108 38c-17-7-33-6-48 4v56c15-10 31-11 48-4z" fill="none" stroke="currentColor" stroke-width="8" stroke-linejoin="round" />
		<circle cx="60" cy="20" r="10" fill="var(--mark-gold)" />
	</svg>
	<div>
		<div class="name" style="font-size: {Math.round(size * 0.62)}px">Manna<em>Script</em></div>
		{#if subtitle}<div class="sub">{subtitle}</div>{/if}
	</div>
</div>

<style>
	.wm { display: flex; align-items: center; gap: 10px; color: var(--pr); }
	.name { font-family: var(--font-brand); color: var(--tx); line-height: 1.15; }
	em { font-style: italic; color: var(--pr); }
	.sub { font-size: .875rem; color: var(--mu); margin-top: 2px; }
	.light { color: var(--sbrand); }
	.light .name, .light em { color: var(--sbrand); }
	.light .sub { color: var(--stx); }
</style>
