<script lang="ts">
	import { fmtDateTime } from '#lib/format';
	type Row = { id: number; at: string | Date; userName: string | null; action: string; entity: string; entityId: string | null; before: unknown; after: unknown; meta: unknown; ip?: string | null };
	let { rows, showEntity = false }: { rows: Row[]; showEntity?: boolean } = $props();
	const SKIP = new Set(['updatedAt', 'createdAt', 'deletedAt', 'id']);
	function changes(r: Row) {
		const b = (r.before ?? {}) as Record<string, unknown>;
		const a = (r.after ?? {}) as Record<string, unknown>;
		const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
		const out: string[] = [];
		for (const k of keys) {
			if (SKIP.has(k)) continue;
			const bv = JSON.stringify(b[k] ?? null);
			const av = JSON.stringify(a[k] ?? null);
			if (bv !== av) out.push(r.before ? `${k}: ${bv} → ${av}` : `${k}: ${av}`);
		}
		return out;
	}
</script>

<div class="table-wrap">
	<table class="t">
		<thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th>{#if showEntity}<th scope="col">Record</th>{/if}<th scope="col">Details</th></tr></thead>
		<tbody>
			{#each rows as r (r.id)}
				{@const c = changes(r)}
				<tr>
					<td style="white-space: nowrap">{fmtDateTime(r.at)}</td>
					<td>{r.userName ?? 'System'}{#if r.ip}<div class="sub">{r.ip}</div>{/if}</td>
					<td>{r.action.replaceAll('_', ' ')}</td>
					{#if showEntity}<td>{r.entity.replaceAll('_', ' ')}<div class="sub">{r.entityId ?? ''}</div></td>{/if}
					<td class="small">
						{#if c.length}<details><summary>{c.length} field{c.length === 1 ? '' : 's'}</summary>{#each c as line}<div class="mono">{line}</div>{/each}</details>{:else if r.meta}<span class="mono">{JSON.stringify(r.meta).slice(0, 160)}</span>{/if}
					</td>
				</tr>
			{:else}
				<tr><td colspan="5" class="muted">Nothing yet.</td></tr>
			{/each}
		</tbody>
	</table>
</div>

<style>
	.mono { font-family: ui-monospace, Consolas, monospace; font-size: .75rem; word-break: break-word; }
</style>
