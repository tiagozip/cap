{#await import("../history/Timeline.svelte") then { default: Timeline }}
  <Timeline id="settings-history-title" description="Who changed what on this server and its keys, kept for 90 days." />
{/await}
