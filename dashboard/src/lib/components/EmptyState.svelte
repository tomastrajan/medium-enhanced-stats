<script lang="ts">
  let { onSync }: { onSync: () => void } = $props();
</script>

<section class="empty-state">
  <h2>No stats synced yet</h2>
  <p>Run a sync to fetch your Medium story traffic for the selected range.</p>
  <button type="button" class="primary" onclick={onSync}>Run first sync</button>
</section>

<style>
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 3rem 1.5rem;
    text-align: center;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 0.75rem;
  }

  h2 {
    margin: 0;
    font-size: 1.25rem;
  }

  p {
    margin: 0 0 0.75rem;
    max-width: 32rem;
    color: var(--color-muted);
  }
</style>
