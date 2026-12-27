<script lang="ts">
  import type { Viewer, SyncMeta } from '../dashboard-data';

  let {
    viewer = null,
    sync = null,
    running = false,
    processed = 0,
    total = 0,
    onSyncNow,
  }: {
    viewer?: Viewer | null;
    sync?: SyncMeta | null;
    running?: boolean;
    processed?: number;
    total?: number;
    onSyncNow: () => void;
  } = $props();

  const lastSyncLabel = $derived(
    sync?.finishedAt ? new Date(sync.finishedAt).toLocaleString() : 'never',
  );
</script>

<header class="status-bar">
  <div class="identity">
    <span class="viewer">{viewer?.name ?? 'Medium account'}</span>
    <span class="last-sync">Last sync: {lastSyncLabel}</span>
  </div>
  <div class="actions">
    {#if running}
      <span class="progress" role="status">Syncing… {processed}/{total}</span>
    {/if}
    <button type="button" class="primary" onclick={onSyncNow} disabled={running}>
      Sync now
    </button>
  </div>
</header>

<style>
  .status-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem 1.5rem;
    padding: 1rem 1.25rem;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 0.75rem;
  }

  .identity {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    min-width: 0;
  }

  .viewer {
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .last-sync {
    color: var(--color-muted);
    font-size: 0.875rem;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .progress {
    color: var(--color-muted);
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }
</style>
