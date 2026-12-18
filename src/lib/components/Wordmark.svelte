<script lang="ts">
	let { size = 34, subtitle = '' }: { size?: number; subtitle?: string } = $props();
</script>

<div class="wm">
	<svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true">
		<path d="M12 38c17-7 33-6 48 4v56c-15-10-31-11-48-4z" fill="none" stroke="#1F4E79" stroke-width="8" stroke-linejoin="round" />
		<path d="M108 38c-17-7-33-6-48 4v56c15-10 31-11 48-4z" fill="none" stroke="#1F4E79" stroke-width="8" stroke-linejoin="round" />
		<circle cx="60" cy="20" r="10" fill="#B07A1F" />
	</svg>
	<div>
		<div class="name" style="font-size: {Math.round(size * 0.56)}px">Manna<em>Script</em></div>
		{#if subtitle}<div class="sub">{subtitle}</div>{/if}
	</div>
</div>

<style>
	.wm { display: flex; align-items: center; gap: 10px; }
	.name { font-family: var(--ms-font-brand); color: var(--ms-deep-ink); line-height: 1.15; }
	em { font-style: italic; color: var(--ms-ink-blue); }
	.sub { font-size: .75rem; color: var(--ms-muted); }
</style>
