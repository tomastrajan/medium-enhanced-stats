<script lang="ts">
  let {
    totals,
  }: {
    totals: { views: number; reads: number; activeStories: number };
  } = $props();

  const formatter = new Intl.NumberFormat('en-US');

  function format(value: number): string {
    return formatter.format(Number.isFinite(value) ? value : 0);
  }
</script>

<dl class="summary-cards">
  <div class="card">
    <dt>Views</dt>
    <dd>{format(totals.views)}</dd>
  </div>
  <div class="card">
    <dt>Reads</dt>
    <dd>{format(totals.reads)}</dd>
  </div>
  <div class="card">
    <dt>Stories</dt>
    <dd>{format(totals.activeStories)}</dd>
  </div>
</dl>

<style>
  .summary-cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.75rem;
    margin: 0;
  }

  .card {
    padding: 1rem 1.25rem;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: 0.75rem;
  }

  dt {
    color: var(--color-muted);
    font-size: 0.875rem;
  }

  dd {
    margin: 0.25rem 0 0;
    font-size: 1.75rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }
</style>
