<script lang="ts">
	/** Household fields, stacked: name, address (city, state and ZIP share a row), phone, notes. */
	let { h = {} }: { h?: Record<string, any> } = $props();
	const v = (k: string) => h[k] ?? '';
</script>

<div class="form-stack">
	<div class="field"><label for="h-name">Household name</label><input id="h-name" name="name" required value={v('name')} placeholder="for example Smith household" /></div>
	<div class="field wide"><label for="h-a1">Street</label><input id="h-a1" name="address1" value={v('address1')} /></div>
	<div class="field wide"><label for="h-a2">Apartment, unit</label><input id="h-a2" name="address2" value={v('address2')} /></div>
	<div class="form-grid">
		<div class="field"><label for="h-city">City</label><input id="h-city" name="city" value={v('city')} /></div>
		<div class="field narrow"><label for="h-state">State</label><input id="h-state" name="state" value={v('state')} maxlength="2" /></div>
		<div class="field narrow"><label for="h-zip">ZIP</label><input id="h-zip" name="postalCode" value={v('postalCode')} inputmode="numeric" /></div>
	</div>
	<div class="field mid"><label for="h-phone">Home phone</label><input id="h-phone" name="homePhone" type="tel" value={v('homePhone')} /></div>
	<div class="field wide"><label for="h-notes">Notes</label><textarea id="h-notes" name="notes">{v('notes')}</textarea></div>
</div>
