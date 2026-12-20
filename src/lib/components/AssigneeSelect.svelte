<script lang="ts">
	/**
	 * Who follows up: a visitation team or a visitation worker. The value is "team:<id>", "person:<id>" or
	 * empty for nobody, as the API takes it.
	 */
	type Picker = { workers: { id: string; name: string }[]; teams: { id: string; name: string; members: { name: string }[] }[] };
	let { id, name = 'assignee', value = '', pickers, nobody = 'Nobody', big = false }: { id: string; name?: string; value?: string | null; pickers: Picker; nobody?: string; big?: boolean } = $props();
</script>

<select {id} {name} value={value ?? ''} class:big>
	<option value="">{nobody}</option>
	{#if pickers.teams.length}
		<optgroup label="Teams">
			{#each pickers.teams as t (t.id)}<option value="team:{t.id}">{t.name}{t.members.length ? ` (${t.members.map((m) => m.name.split(' ')[0]).join(', ')})` : ''}</option>{/each}
		</optgroup>
	{/if}
	<optgroup label="Workers">
		{#each pickers.workers as w (w.id)}<option value="person:{w.id}">{w.name}</option>{/each}
	</optgroup>
</select>
