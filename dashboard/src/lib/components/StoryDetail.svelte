<script lang="ts">
  import { formatDay, type StorySummary } from '../aggregate';

  let { story }: { story: StorySummary } = $props();

  const WIDTH = 640;
  const HEIGHT = 160;
  const TOP = 8;
  const BOTTOM = 150;
  const PLOT_HEIGHT = BOTTOM - TOP;

  const headers = [
    'Day',
    'Views',
    'Reads',
    'Clappers',
    'Member views',
    'Non-member views',
    'Highlights',
    'Replies',
  ];

  const chart = $derived.by(() => {
    const series = story.series;
    const count = Math.max(series.length, 1);
    const slot = WIDTH / count;
    let max = 0;
    for (const point of series) {
      if (point.views > max) max = point.views;
      if (point.reads > max) max = point.reads;
    }
    const scale = max > 0 ? PLOT_HEIGHT / max : 0;

    const bars = series.map((point, index) => {
      const barWidth = slot * 0.68;
      const height = point.views * scale;
      return {
        x: index * slot + (slot - barWidth) / 2,
        y: BOTTOM - height,
        width: barWidth,
        height,
      };
    });

    const readPoints = series
      .map((point, index) => {
        const x = index * slot + slot / 2;
        const y = BOTTOM - point.reads * scale;
        return `${x.toFixed(2)},${y.toFixed(2)}`;
      })
      .join(' ');

    return { bars, readPoints };
  });
</script>

<section class="detail">
  <svg
    class="chart"
    role="img"
    aria-label={`Daily views and reads for ${story.article.title}`}
    viewBox="0 0 {WIDTH} {HEIGHT}"
    preserveAspectRatio="xMidYMid meet"
  >
    {#each chart.bars as bar, index (index)}
      <rect class="bar" x={bar.x} y={bar.y} width={bar.width} height={bar.height} />
    {/each}
    <polyline class="reads-line" points={chart.readPoints} />
  </svg>

  <p class="breakdown">
    Member views: {story.memberViews} · Non-member views: {story.nonMemberViews}
  </p>

  {#if story.days.length === 0}
    <p class="empty">No activity in this range.</p>
  {:else}
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            {#each headers as header (header)}
              <th scope="col">{header}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each story.days as day (day.day)}
            <tr>
              <td>{formatDay(day.day)}</td>
              <td>{day.views}</td>
              <td>{day.reads}</td>
              <td>{day.clappers}</td>
              <td>{day.memberViews}</td>
              <td>{day.nonMemberViews}</td>
              <td>{day.highlights}</td>
              <td>{day.replies}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>

<style>
  .detail {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.75rem 1rem 1rem;
    border-top: 1px solid var(--color-border);
  }

  .chart {
    display: block;
    width: 100%;
    height: auto;
    max-height: 12rem;
  }

  .bar {
    fill: var(--color-accent);
    opacity: 0.35;
  }

  .reads-line {
    fill: none;
    stroke: var(--color-accent);
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .breakdown,
  .empty {
    margin: 0;
    color: var(--color-muted);
    font-size: 0.875rem;
    font-variant-numeric: tabular-nums;
  }

  .table-wrap {
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.875rem;
  }

  th,
  td {
    padding: 0.375rem 0.625rem;
    border-bottom: 1px solid var(--color-border);
    text-align: right;
    white-space: nowrap;
  }

  th:first-child,
  td:first-child {
    padding-left: 0;
    text-align: left;
  }

  th {
    color: var(--color-muted);
    font-weight: 500;
  }

  td {
    font-variant-numeric: tabular-nums;
  }

  tbody tr:last-child td {
    border-bottom: none;
  }
</style>
