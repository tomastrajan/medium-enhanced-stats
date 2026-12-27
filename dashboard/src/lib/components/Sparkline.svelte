<script lang="ts">
  import type { Metric } from '../aggregate';

  let {
    series,
    metric,
  }: {
    series: { day: string; views: number; reads: number }[];
    metric: Metric;
  } = $props();

  const WIDTH = 96;
  const HEIGHT = 24;
  const TOP = 2;
  const BOTTOM = 23;
  const SPAN = BOTTOM - TOP;

  const points = $derived.by(() => {
    if (series.length === 0) return '';
    const values = series.map((point) => (metric === 'views' ? point.views : point.reads));
    const max = Math.max(...values, 0);
    return values
      .map((value, index) => {
        const x = series.length === 1 ? WIDTH / 2 : (index / (series.length - 1)) * WIDTH;
        const y = max > 0 ? BOTTOM - (value / max) * SPAN : BOTTOM;
        return `${x.toFixed(2)},${y.toFixed(2)}`;
      })
      .join(' ');
  });
</script>

<svg
  class="sparkline"
  aria-hidden="true"
  width="96"
  height="24"
  viewBox="0 0 {WIDTH} {HEIGHT}"
>
  <polyline
    {points}
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>

<style>
  .sparkline {
    display: block;
    flex: none;
    color: var(--color-accent);
    overflow: visible;
  }
</style>
