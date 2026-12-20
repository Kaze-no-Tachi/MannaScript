<script lang="ts">
	import { untrack } from 'svelte';
	import { fmtDateTime } from '#lib/format';
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	type Row = { id: number; at: string | Date; userName: string | null; action: string; entity: string; entityId: string | null; before: unknown; after: unknown; meta: unknown; ip?: string | null };
	/** `server`: the list is paged (Settings › Audit log), so the sort goes to the server through the URL. */
	let { rows, showEntity = false, server = false }: { rows: Row[]; showEntity?: boolean; server?: boolean } = $props();
	const sort = new TableSort<Row>(
		'audit',
		{
			when: { label: 'When', type: 'date', get: (r) => r.at },
			who: { label: 'Who', type: 'text', get: (r) => r.userName },
			what: { label: 'What', type: 'text', get: (r) => r.action },
			record: { label: 'Record', type: 'text', get: (r) => r.entity }
		},
		{ defaultKey: 'when', defaultDir: 'desc', server: untrack(() => server), pageParams: ['before', 'offset'] }
	);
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

<SortBar {sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh {sort} key="when">When</SortTh><SortTh {sort} key="who">Who</SortTh><SortTh {sort} key="what">What</SortTh>{#if showEntity}<SortTh {sort} key="record">Record</SortTh>{/if}<th scope="col">Details</th></tr></thead>
		<tbody>
			{#each sort.rows(rows) as r (r.id)}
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
