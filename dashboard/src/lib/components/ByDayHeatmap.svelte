<script lang="ts">
  import { formatDay, type Heatmap } from '../aggregate';

  let { heatmap }: { heatmap: Heatmap } = $props();

  const maxViews = $derived(
    Math.max(
      0,
      ...heatmap.rows.flatMap((row) =>
        heatmap.days.map((day) => row.cells[day]?.views ?? 0),
      ),
    ),
  );

  function cellStyle(views: number): string | undefined {
    if (views <= 0) return undefined;
    const ratio = maxViews > 0 ? views / maxViews : 0;
    const percent = Math.round(12 + ratio * 33);
    return `background-color: color-mix(in srgb, var(--color-accent) ${percent}%, transparent)`;
  }

  const rows = $derived(
    heatmap.rows.map((row) => ({
      article: row.article,
      cells: heatmap.days.map((day) => {
        const cell = row.cells[day];
        const views = cell?.views ?? 0;
        const reads = cell?.reads ?? 0;
        return {
          day,
          views,
          reads,
          title: `${row.article.title} — ${formatDay(day)}: ${views} views, ${reads} reads`,
          style: cellStyle(views),
        };
      }),
    })),
  );
</script>

{#if heatmap.rows.length === 0}
  <p class="empty">No activity in this range.</p>
{:else}
  <div class="heatmap-scroll">
    <table class="heatmap">
      <thead>
        <tr>
          <th scope="col" class="story-col">Story</th>
          {#each heatmap.days as day (day)}
            <th scope="col" title={formatDay(day)}>{day.slice(5)}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each rows as row (row.article.id)}
          <tr>
            <th scope="row" class="story-title">{row.article.title}</th>
            {#each row.cells as cell (cell.day)}
              <td
                data-article-id={row.article.id}
                data-day={cell.day}
                title={cell.title}
                style={cell.style}
              >{cell.views > 0 ? cell.views : ''}</td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

<style>
  .empty {
    margin: 0;
    color: var(--color-muted);
  }

  .heatmap-scroll {
    overflow-x: auto;
    border: 1px solid var(--color-border);
    border-radius: 0.625rem;
    background: var(--color-surface);
  }

  .heatmap {
    border-collapse: collapse;
    width: 100%;
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }

  th,
  td {
    padding: 0.4rem 0.5rem;
    border-bottom: 1px solid var(--color-border);
    text-align: center;
    white-space: nowrap;
  }

  tbody tr:last-child th,
  tbody tr:last-child td {
    border-bottom: none;
  }

  thead th {
    color: var(--color-muted);
    font-weight: 500;
  }

  .story-col,
  .story-title {
    position: sticky;
    left: 0;
    z-index: 1;
    min-width: 12rem;
    max-width: 18rem;
    padding-left: 0.75rem;
    background: var(--color-surface);
    text-align: left;
  }

  .story-title {
    font-weight: 500;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  td {
    min-width: 2.75rem;
    color: var(--color-text);
  }
</style>
