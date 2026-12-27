<script lang="ts">
  import { formatDay, type Metric, type StorySummary } from '../aggregate';
  import Sparkline from './Sparkline.svelte';
  import StoryDetail from './StoryDetail.svelte';

  let {
    summaries,
    metric,
    includeInactive,
    onMetricChange,
    onIncludeInactiveChange,
  }: {
    summaries: StorySummary[];
    metric: Metric;
    includeInactive: boolean;
    onMetricChange: (metric: Metric) => void;
    onIncludeInactiveChange: (includeInactive: boolean) => void;
  } = $props();

  let expandedId = $state<string | null>(null);

  function toggle(id: string) {
    expandedId = expandedId === id ? null : id;
  }

  function publishedDay(firstPublishedAt: number | null | undefined): string | null {
    if (typeof firstPublishedAt !== 'number' || !Number.isFinite(firstPublishedAt)) {
      return null;
    }
    const date = new Date(firstPublishedAt);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString().slice(0, 10);
  }

  function publishedLabel(firstPublishedAt: number | null | undefined): string {
    const day = publishedDay(firstPublishedAt);
    return day ? `Published ${formatDay(day)}` : 'Published date unknown';
  }
</script>

<div class="stories-view">
  <div class="toolbar">
    <div class="sort" role="group" aria-label="Sort stories">
      <button
        type="button"
        aria-pressed={metric === 'views'}
        onclick={() => onMetricChange('views')}
      >
        Sort by views
      </button>
      <button
        type="button"
        aria-pressed={metric === 'reads'}
        onclick={() => onMetricChange('reads')}
      >
        Sort by reads
      </button>
    </div>
    <label class="inactive-toggle">
      <input
        type="checkbox"
        checked={includeInactive}
        onchange={(event) => onIncludeInactiveChange(event.currentTarget.checked)}
      />
      Show inactive stories
    </label>
  </div>

  {#if summaries.length === 0}
    <p class="empty">No stories to show for this range.</p>
  {:else}
    <ul class="stories">
      {#each summaries as summary (summary.article.id)}
        <li class="story">
          <button
            type="button"
            class="row"
            aria-expanded={expandedId === summary.article.id}
            onclick={() => toggle(summary.article.id)}
          >
            <span class="row-top">
              <span class="title">{summary.article.title}</span>
              {#if summary.article.active === false}
                <span class="badge">Inactive</span>
              {/if}
            </span>
            <span class="spark">
              <Sparkline series={summary.series} {metric} />
            </span>
            <span class="row-meta">
              <span>{publishedLabel(summary.article.firstPublishedAt)}</span>
              <span>{summary.views} views</span>
              <span>{summary.reads} reads</span>
              <span>
                {#if summary.lastActiveDay}
                  Last active: {formatDay(summary.lastActiveDay)}
                {:else}
                  Last active: never
                {/if}
              </span>
            </span>
          </button>
          {#if expandedId === summary.article.id}
            <StoryDetail story={summary} />
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .stories-view {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .sort {
    display: inline-flex;
    gap: 0.375rem;
  }

  .inactive-toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .inactive-toggle input {
    accent-color: var(--color-accent);
  }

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
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 0.625rem;
  }

  .story:hover {
    border-color: var(--color-accent);
  }

  .row {
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
      'top spark'
      'meta spark';
    align-items: center;
    gap: 0.25rem 1rem;
    padding: 0.75rem 1rem;
    background: transparent;
    border: none;
    border-radius: 0.625rem;
    text-align: left;
  }

  .row-top {
    grid-area: top;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .title {
    font-weight: 500;
    overflow-wrap: anywhere;
  }

  .badge {
    padding: 0.05rem 0.45rem;
    border: 1px solid var(--color-border);
    border-radius: 999px;
    color: var(--color-muted);
    font-size: 0.75rem;
    font-weight: 500;
    line-height: 1.4;
  }

  .spark {
    grid-area: spark;
    display: flex;
  }

  .row-meta {
    grid-area: meta;
    display: flex;
    flex-wrap: wrap;
    gap: 0.125rem 0.75rem;
    color: var(--color-muted);
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }
</style>
