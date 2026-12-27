<script lang="ts">
  import type { SyncMeta } from '../dashboard-data';

  let {
    sync = null,
    interrupted = false,
    actionError = null,
    reconcileCount = null,
    onReplaceViewer,
  }: {
    sync?: SyncMeta | null;
    interrupted?: boolean;
    actionError?: string | null;
    reconcileCount?: number | null;
    onReplaceViewer: () => void;
  } = $props();

  const failedCount = $derived(sync?.summary?.failed ?? 0);
  const mismatchCount = $derived(
    reconcileCount ?? sync?.summary?.reconcileMismatch ?? 0,
  );
</script>

{#if actionError}
  <div class="banner error" role="alert">{actionError}</div>
{/if}

{#if sync?.errorCode === 'not-logged-in'}
  <div class="banner error" role="alert">
    Not logged in to Medium. Log in at medium.com and sync again.
  </div>
{:else if sync?.errorCode === 'viewer-mismatch' && sync.currentViewer && sync.storedViewer}
  <div class="banner error" role="alert">
    <p>
      Logged in as @{sync.currentViewer.username}, saved data belongs to @{sync.storedViewer.username}.
    </p>
    <button type="button" class="primary" onclick={onReplaceViewer}>
      Replace local data with @{sync.currentViewer.username}
    </button>
  </div>
{:else if sync?.state === 'error'}
  <div class="banner error" role="alert">
    {sync.errorMessage || 'Sync failed. Check your connection and try again.'}
  </div>
{/if}

{#if interrupted && sync?.state !== 'error'}
  <div class="banner error" role="alert">
    The last sync was interrupted. Sync again to finish updating your stats.
  </div>
{/if}

{#if sync?.state === 'partial'}
  <div class="banner warning" role="status">
    {failedCount} {failedCount === 1 ? 'story' : 'stories'} failed to sync.
  </div>
{/if}

{#if mismatchCount > 0}
  <div class="banner warning" role="status">
    {mismatchCount} {mismatchCount === 1 ? 'story has' : 'stories have'} incomplete daily history.
  </div>
{/if}

<style>
  .banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    border: 1px solid var(--color-border);
    border-radius: 0.75rem;
    font-size: 0.9375rem;
  }

  .banner p {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .error {
    background: color-mix(in srgb, #d93025 12%, var(--color-surface));
    border-color: color-mix(in srgb, #d93025 45%, var(--color-border));
  }

  .warning {
    background: color-mix(in srgb, #b06000 12%, var(--color-surface));
    border-color: color-mix(in srgb, #b06000 45%, var(--color-border));
  }
</style>
