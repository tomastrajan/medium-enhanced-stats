<script lang="ts">
  import type { StorySummary } from '../aggregate';

  let { summaries }: { summaries: StorySummary[] } = $props();

  const formatter = new Intl.NumberFormat('en-US');
</script>

{#if summaries.length === 0}
  <p class="empty">No stories to show for this range.</p>
{:else}
  <ul class="stories">
    {#each summaries as summary (summary.article.id)}
      <li class="story">
        <span class="title">{summary.article.title}</span>
        <span class="stats">
          {formatter.format(summary.views)} views, {formatter.format(summary.reads)} reads
        </span>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .empty {
    margin: 0;
    color: var(--color-muted);
  }

  .stories {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .story {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem 1rem;
    padding: 0.75rem 1rem;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 0.625rem;
  }

  .title {
    font-weight: 500;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .stats {
    color: var(--color-muted);
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
</style>
