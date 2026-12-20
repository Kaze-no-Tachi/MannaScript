<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	let { data } = $props();
	let q = $state('');
	let shown = $derived(q ? data.households.filter((h) => (h.name + ' ' + h.people.map((p) => p.name).join(' ')).toLowerCase().includes(q.toLowerCase())) : data.households);
</script>

<svelte:head><title>Directory · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Directory</h1><p>Members, non-resident members and attenders, by household.</p></div>
	<div class="row">
		<!-- A toggle that shows its state, like the filter chips on Groups. -->
		<a class="pill" href={data.visitors ? '/directory' : '/directory?visitors=1'} role="switch" aria-checked={data.visitors ? 'true' : 'false'} data-testid="include-visitors">Include visitors</a>
		{#if data.canPdf}<a class="btn primary" href="/api/v1/pdf/directory" target="_blank" rel="noopener">Pictorial directory (PDF)</a>{/if}
	</div>
</div>
<label for="dq" class="sr-only">Filter the directory</label>
<input id="dq" type="search" placeholder="Filter by name" bind:value={q} style="max-width: 420px" />
<div class="dir">
	{#each shown as h (h.id)}
		<article class="card">
			{#if h.photoKey}<img class="hp" src="/photos/{h.photoKey}" alt={h.name} loading="lazy" />{/if}
			<h2 style="margin-bottom: 6px">{#if data.canPdf && !h.id.startsWith('p:')}<a href="/households/{h.id}" style="text-decoration: none">{h.name.replace(/ household$/i, '')}</a>{:else}{h.name.replace(/ household$/i, '')}{/if}</h2>
			<div class="stack" style="gap: 8px">
				{#each h.people as p}
					<div class="row" style="gap: 8px; flex-wrap: nowrap"><Avatar photoKey={p.photoKey} first={p.name} last={p.name.split(' ').at(-1)} /><div><a href="/members/{p.id}" style="font-weight: 600; text-decoration: none">{p.name}</a>{#if p.mobilePhone}<div class="small muted">{p.mobilePhone}</div>{/if}</div></div>
				{/each}
			</div>
			{#if h.tags?.length}<div class="row" style="gap: .25rem; margin-top: .5rem">{#each h.tags as t}<span class="chip info" style="font-size: .8125rem">{t}</span>{/each}</div>{/if}
			<!-- The street may wrap; "City, ST ZIP" (the last line) stays together. -->
			<div class="small muted addr" style="margin-top: 10px">{#each h.address as line, i (i)}<span class:keep={i === h.address.length - 1}>{line}</span>{#if i < h.address.length - 1}<br />{/if}{/each}{#if h.homePhone}<br />{h.homePhone}{/if}</div>
		</article>
	{/each}
</div>

<style>
	.dir { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
	.addr .keep { white-space: nowrap; }
	.hp { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 8px; margin-bottom: 10px; }
</style>
