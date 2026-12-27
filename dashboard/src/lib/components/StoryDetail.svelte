<script lang="ts">
  import { formatDay, getPeakHour, type StorySummary } from '../aggregate';

  let { story }: { story: StorySummary } = $props();

  const WIDTH = 640;
  const HEIGHT = 160;
  const TOP = 8;
  const BOTTOM = 150;
  const PLOT_HEIGHT = BOTTOM - TOP;

  const HOURLY_WIDTH = 640;
  const HOURLY_HEIGHT = 112;
  const HOURLY_TOP = 6;
  const HOURLY_BOTTOM = 100;
  const HOURLY_PLOT_HEIGHT = HOURLY_BOTTOM - HOURLY_TOP;
  const HOUR_TICKS = [0, 6, 12, 18, 23];

  function formatHour(hour: number): string {
    return `${String(hour).padStart(2, '0')}:00`;
  }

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

  const hourly = $derived.by(() => {
    const bins = story.hourly ?? [];
    const total = bins.reduce((sum, bin) => sum + bin.views, 0);
    const peak = getPeakHour(bins);
    let max = 0;
    for (const bin of bins) {
      if (bin.views > max) max = bin.views;
    }
    const slot = HOURLY_WIDTH / 24;
    const barWidth = slot * 0.68;
    const scale = max > 0 ? HOURLY_PLOT_HEIGHT / max : 0;
    const bars = bins.map((bin) => {
      const height = bin.views * scale;
      return {
        hour: bin.hour,
        views: bin.views,
        x: bin.hour * slot + (slot - barWidth) / 2,
        y: HOURLY_BOTTOM - height,
        width: barWidth,
        height,
      };
    });
    return { total, peak, peakHour: peak ? peak.hour : null, bars };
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

  <div class="hourly">
    <h3>Views by hour of day</h3>
    {#if hourly.total === 0 || !hourly.peak}
      <p class="empty">No hourly data in this range.</p>
    {:else}
      <p class="breakdown">
        Most views at {formatHour(hourly.peak.hour)} — {hourly.peak.views} views
      </p>
      <p class="breakdown">Hours in your local time zone.</p>
      <svg
        class="hourly-chart"
        role="img"
        aria-label={`Hourly views for ${story.article.title}`}
        viewBox="0 0 {HOURLY_WIDTH} {HOURLY_HEIGHT}"
        preserveAspectRatio="xMidYMid meet"
      >
        {#each hourly.bars as bar (bar.hour)}
          <rect
            class={bar.hour === hourly.peakHour ? 'hour-bar peak' : 'hour-bar'}
            x={bar.x}
            y={bar.y}
            width={bar.width}
            height={bar.height}
          >
            <title>{formatHour(bar.hour)} — {bar.views} views</title>
          </rect>
        {/each}
      </svg>
      <div class="hour-ticks" aria-hidden="true">
        {#each HOUR_TICKS as tick (tick)}
          <span>{tick}:00</span>
        {/each}
      </div>
    {/if}
    <p class="breakdown">
      Hourly data from Medium covers views only; reads are available per day.
    </p>
  </div>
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

  .hourly {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--color-border);
  }

  h3 {
    margin: 0;
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .hourly-chart {
    display: block;
    width: 100%;
    height: auto;
    max-height: 8rem;
  }

  .hour-bar {
    fill: var(--color-accent);
    opacity: 0.45;
  }

  .hour-bar.peak {
    opacity: 1;
  }

  .hour-ticks {
    display: flex;
    justify-content: space-between;
    color: var(--color-muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
</style>
