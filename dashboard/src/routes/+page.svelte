<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    buildHeatmap,
    buildStorySummaries,
    getRangeDays,
    getRangeTotals,
    sortStorySummaries,
    type Article,
    type DailyRow,
    type HourlyRow,
    type Metric,
    type Range,
  } from '../lib/aggregate';
  import {
    getSyncStatus,
    loadDashboardData,
    replaceViewerData,
    syncNow,
    type SyncMeta,
    type SyncStatus,
    type Viewer,
  } from '../lib/dashboard-data';
  import { toDayKey } from '../../../src/shared/sync-helpers.js';
  import ByDayHeatmap from '../lib/components/ByDayHeatmap.svelte';
  import EmptyState from '../lib/components/EmptyState.svelte';
  import ErrorBanner from '../lib/components/ErrorBanner.svelte';
  import RangePicker from '../lib/components/RangePicker.svelte';
  import StatusBar from '../lib/components/StatusBar.svelte';
  import StoriesView from '../lib/components/StoriesView.svelte';
  import SummaryCards from '../lib/components/SummaryCards.svelte';

  const POLL_INTERVAL_MS = 1000;

  let articles = $state<Article[]>([]);
  let dailyStats = $state<DailyRow[]>([]);
  let hourlyStats = $state<HourlyRow[]>([]);
  let viewer = $state<Viewer | null>(null);
  let sync = $state<SyncMeta | null>(null);
  let syncStatus = $state<SyncStatus | null>(null);
  let running = $state(false);
  let interrupted = $state(false);
  let actionError = $state<string | null>(null);
  let processed = $state(0);
  let total = $state(0);
  let range = $state<Range>('30');
  let metric = $state<Metric>('views');
  let activeView = $state<'stories' | 'by-day'>('stories');
  let includeInactive = $state(false);
  let loading = $state(true);

  const todayDay = toDayKey(Date.now());

  const summaries = $derived(
    sortStorySummaries(
      buildStorySummaries(articles, dailyStats, {
        range,
        todayDay,
        includeInactive,
        hourlyRows: hourlyStats,
      }),
      metric,
    ),
  );
  const totals = $derived(getRangeTotals(summaries));
  const rangeDays = $derived(getRangeDays(range, todayDay));
  const heatmap = $derived(
    buildHeatmap(sortStorySummaries(summaries, 'views'), {
      limit: 15,
      startDay: rangeDays.startDay,
      endDay: rangeDays.endDay,
    }),
  );
  const reconcileCount = $derived(
    articles.filter((article) => article.reconcileMismatch === true).length,
  );

  let pollTimer: ReturnType<typeof setInterval> | null = null;

  function stopPolling() {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  async function readStatus(): Promise<SyncStatus | null> {
    try {
      const status = await getSyncStatus();
      if (!status) return null;
      syncStatus = status;
      interrupted = status.interrupted === true;
      processed = status.processed ?? 0;
      total = status.total ?? 0;
      if (status.meta) sync = status.meta;
      return status;
    } catch {
      return null;
    }
  }

  function toErrorMessage(error: unknown): string {
    if (error instanceof Error && error.message) return error.message;
    if (typeof error === 'string' && error) return error;
    return 'Sync failed.';
  }

  function isStatusRunning(status: SyncStatus | null): boolean {
    if (!status) return false;
    return typeof status.running === 'boolean'
      ? status.running
      : status.meta?.state === 'running';
  }

  async function reload() {
    try {
      const data = await loadDashboardData();
      articles = data.articles ?? [];
      dailyStats = data.dailyStats ?? [];
      hourlyStats = data.hourlyStats ?? [];
      viewer = data.viewer ?? null;
      sync = data.sync ?? sync;
    } catch {
      // Keep the last loaded data if IndexedDB cannot be read.
    }
  }

  async function runSyncAction(action: () => Promise<SyncMeta>) {
    if (running) return;
    running = true;
    actionError = null;
    processed = 0;
    total = 0;
    await readStatus();
    stopPolling();
    pollTimer = setInterval(() => {
      void readStatus();
    }, POLL_INTERVAL_MS);
    try {
      const result = await action();
      if (result) sync = result;
    } catch (error) {
      actionError = toErrorMessage(error);
    } finally {
      stopPolling();
      running = false;
      await reload();
      await readStatus();
    }
  }

  async function pollUntilComplete() {
    running = true;
    let lastStatus: SyncStatus | null = null;
    const tick = async () => {
      const status = await readStatus();
      lastStatus = status;
      if (isStatusRunning(status)) return;
      stopPolling();
      running = false;
      await reload();
      const finalMeta = lastStatus?.meta ?? sync;
      if (
        lastStatus?.interrupted ||
        (finalMeta && (finalMeta.state === 'running' || !finalMeta.finishedAt))
      ) {
        await runSyncAction(syncNow);
      }
    };
    await tick();
    if (!running) return;
    stopPolling();
    pollTimer = setInterval(() => {
      void tick();
    }, POLL_INTERVAL_MS);
  }

  function handleSyncNow() {
    void runSyncAction(syncNow);
  }

  function handleReplaceViewer() {
    if (!window.confirm('Replace local data with the currently logged in Medium account?')) return;
    void runSyncAction(replaceViewerData);
  }

  async function init() {
    let initialSync: SyncMeta | null = null;
    try {
      const data = await loadDashboardData();
      articles = data.articles ?? [];
      dailyStats = data.dailyStats ?? [];
      hourlyStats = data.hourlyStats ?? [];
      viewer = data.viewer ?? null;
      initialSync = data.sync ?? null;
      sync = initialSync;
    } catch {
      loading = false;
      return;
    }
    loading = false;

    const status = await readStatus();
    if (isStatusRunning(status)) {
      await pollUntilComplete();
      return;
    }
    const currentSync = status?.meta ?? initialSync;
    if (
      status?.interrupted ||
      currentSync?.state === 'running' ||
      !currentSync?.finishedAt
    ) {
      await runSyncAction(syncNow);
    }
  }

  onMount(() => {
    void init();
  });

  onDestroy(() => {
    stopPolling();
  });
</script>

<svelte:head>
  <title>Medium Enhanced Stats — Traffic Dashboard</title>
</svelte:head>

<main class="dashboard">
  <h1>Medium Enhanced Stats — Traffic Dashboard</h1>

  <StatusBar
    {viewer}
    {sync}
    {running}
    {interrupted}
    {processed}
    {total}
    onSyncNow={handleSyncNow}
  />

  <ErrorBanner
    {sync}
    {interrupted}
    {actionError}
    {reconcileCount}
    onReplaceViewer={handleReplaceViewer}
  />

  <div class="toolbar">
    <RangePicker value={range} onChange={(next) => (range = next)} />
  </div>

  <SummaryCards {totals} />

  {#if !loading}
    {#if articles.length === 0}
      <EmptyState onSync={handleSyncNow} />
    {:else}
      <div class="view-tabs" role="group" aria-label="View">
        <button
          type="button"
          aria-pressed={activeView === 'stories'}
          onclick={() => (activeView = 'stories')}
        >
          Stories
        </button>
        <button
          type="button"
          aria-pressed={activeView === 'by-day'}
          onclick={() => (activeView = 'by-day')}
        >
          By day
        </button>
      </div>
      {#if activeView === 'stories'}
        <StoriesView
          {summaries}
          {metric}
          {includeInactive}
          onMetricChange={(m) => (metric = m)}
          onIncludeInactiveChange={(v) => (includeInactive = v)}
        />
      {:else}
        <ByDayHeatmap {heatmap} />
      {/if}
    {/if}
  {/if}
</main>

<style>
  .dashboard {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  h1 {
    margin: 0;
    font-size: 1.5rem;
    line-height: 1.25;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .view-tabs {
    display: flex;
    gap: 0.375rem;
  }
</style>
