<script lang="ts">
	/**
	 * The "Soon" mark on a planned feature's menu link or landing card: an outline pill, never the filled
	 * count-badge color, so it cannot be read as "something needs attention". The pill is hidden from
	 * screen readers: the link it sits in carries aria-label "Attendance, coming soon" (a flex link would
	 * otherwise read "Attendance , coming soon").
	 */
</script>

<span class="soon-pill" aria-hidden="true">Soon</span>

<style>
	.soon-pill { flex: none; display: inline-flex; align-items: center; height: 1.25rem; padding: 0 .4375rem; border-radius: 999px; border: 1px solid currentColor; background: transparent; color: inherit; font-size: .75rem; font-weight: 700; letter-spacing: .02em; line-height: 1; }
</style>
