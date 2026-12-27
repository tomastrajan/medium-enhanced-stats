import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const loadDashboardData = vi.fn();
const syncNow = vi.fn();
const getSyncStatus = vi.fn();
const replaceViewerData = vi.fn();
vi.mock('../src/lib/dashboard-data', () => ({
  loadDashboardData: (...args: unknown[]) => loadDashboardData(...args),
  syncNow: (...args: unknown[]) => syncNow(...args),
  getSyncStatus: (...args: unknown[]) => getSyncStatus(...args),
  replaceViewerData: (...args: unknown[]) => replaceViewerData(...args),
}));

import Page from '../src/routes/+page.svelte';

const doneMeta = {
  state: 'done', startedAt: 1, finishedAt: 1798329600000, processed: 1, total: 1, currentTitle: null,
  errorCode: null, errorMessage: null, summary: { succeeded: 1, failed: 0, reconcileMismatch: 0 },
  storedViewer: null, currentViewer: null,
};
const todayDay = new Date().toISOString().slice(0, 10);
const article = {
  id: 'a1', title: 'Story One', slug: 'one', url: 'u', firstPublishedAt: Date.UTC(2026, 0, 1), readingTime: 1, collection: null,
  lifetime: { presentations: 0, views: 0, reads: 0, claps: 0, fans: 0, responses: 0 },
  active: true, missingSince: null, lastDailyDay: todayDay, lastSyncedAt: 1, lastError: null,
  needsFullSync: false, reconcileMismatch: false, updatedAt: 1,
};
const row = { articleId: 'a1', day: todayDay, membershipType: 'MEMBER', views: 5, reads: 2, clappers: 0, replies: 0, highlights: 0, follows: 0, reposts: 0, syncedAt: 1 };

beforeEach(() => {
  loadDashboardData.mockReset(); syncNow.mockReset(); getSyncStatus.mockReset(); replaceViewerData.mockReset();
});

describe('dashboard page', () => {
  it('auto-triggers a first sync when never synced and shows empty state', async () => {
    loadDashboardData.mockResolvedValue({ articles: [], dailyStats: [], viewer: { name: 'Ion Utale', username: 'ion-utale' }, sync: null });
    syncNow.mockResolvedValue(doneMeta);
    render(Page);
    expect(await screen.findByText('No stats synced yet')).toBeInTheDocument();
    await waitFor(() => expect(syncNow).toHaveBeenCalledOnce());
  });

  it('shows viewer name, summary, range selection and story list', async () => {
    loadDashboardData.mockResolvedValue({
      articles: [article], dailyStats: [row],
      viewer: { name: 'Ion Utale', username: 'ion-utale' }, sync: doneMeta,
    });
    syncNow.mockResolvedValue(doneMeta);
    render(Page);
    expect(await screen.findByText('Ion Utale')).toBeInTheDocument();
    expect(await screen.findByText('Story One')).toBeInTheDocument();
    expect(screen.getByText('Views').parentElement?.textContent).toContain('5');
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'false');
    await fireEvent.click(screen.getByRole('button', { name: '7 days' }));
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('switches to the by-day heatmap and shows story cell counts for today', async () => {
    loadDashboardData.mockResolvedValue({
      articles: [article], dailyStats: [row],
      viewer: { name: 'Ion Utale', username: 'ion-utale' }, sync: doneMeta,
    });
    syncNow.mockResolvedValue(doneMeta);
    const { container } = render(Page);
    expect(await screen.findByText('Story One')).toBeInTheDocument();
    await fireEvent.click(screen.getByRole('button', { name: 'By day' }));
    expect(screen.getByRole('button', { name: 'By day' })).toHaveAttribute('aria-pressed', 'true');
    const cell = container.querySelector(`[data-article-id="a1"][data-day="${todayDay}"]`);
    expect(cell).not.toBeNull();
    expect(cell?.getAttribute('title')).toContain('5 views, 2 reads');
    await fireEvent.click(screen.getByRole('button', { name: 'Stories' }));
    expect(container.querySelector(`[data-article-id="a1"][data-day="${todayDay}"]`)).toBeNull();
  });

  it('shows a request-failed sync error banner instead of treating the attempt as a sync', async () => {
    const failedMeta = { ...doneMeta, state: 'error', errorCode: 'request-failed', errorMessage: 'Medium request failed', summary: null };
    const data = { articles: [], dailyStats: [], viewer: { name: 'Ion Utale', username: 'ion-utale' }, sync: failedMeta };
    loadDashboardData.mockResolvedValue(data);
    getSyncStatus.mockResolvedValue({ running: false, interrupted: false, processed: 0, total: 0, currentTitle: null, meta: failedMeta });
    render(Page);
    expect(await screen.findByText('Medium request failed')).toBeInTheDocument();
    expect(screen.getByText('Last sync failed')).toBeInTheDocument();
    await waitFor(() => expect(syncNow).not.toHaveBeenCalled());
  });

  it('surfaces a rejected sync action as a visible error', async () => {
    loadDashboardData.mockResolvedValue({ articles: [], dailyStats: [], viewer: { name: 'Ion Utale', username: 'ion-utale' }, sync: null });
    getSyncStatus.mockResolvedValue(undefined);
    syncNow.mockRejectedValueOnce(new Error('Extension runtime is unavailable'));
    render(Page);
    expect(await screen.findByText('Extension runtime is unavailable')).toBeInTheDocument();
  });

  it('recovers an interrupted stored sync by starting a fresh sync', async () => {
    const runningMeta = { ...doneMeta, state: 'running', finishedAt: null, summary: null, processed: 0, total: 2 };
    const doneData = { articles: [article], dailyStats: [row], viewer: { name: 'Ion Utale', username: 'ion-utale' }, sync: doneMeta };
    const interruptedStatus = { running: false, interrupted: true, processed: 0, total: 2, currentTitle: null, meta: runningMeta };
    loadDashboardData
      .mockResolvedValueOnce({ articles: [], dailyStats: [], viewer: { name: 'Ion Utale', username: 'ion-utale' }, sync: runningMeta })
      .mockResolvedValue(doneData);
    getSyncStatus
      .mockResolvedValueOnce(interruptedStatus)
      .mockResolvedValueOnce(interruptedStatus)
      .mockResolvedValue({ running: false, interrupted: false, processed: 1, total: 1, currentTitle: null, meta: doneMeta });
    let resolveSync: (meta: typeof doneMeta) => void = () => {};
    syncNow.mockReturnValue(new Promise((resolve) => { resolveSync = resolve; }));
    render(Page);
    expect(await screen.findByText(/last sync was interrupted/i)).toBeInTheDocument();
    await waitFor(() => expect(syncNow).toHaveBeenCalledOnce());
    expect(screen.getByText(/Syncing… 0\/2/)).toBeInTheDocument();
    resolveSync(doneMeta);
    await waitFor(() => expect(screen.queryByText(/last sync was interrupted/i)).not.toBeInTheDocument());
    expect(await screen.findByText('Story One')).toBeInTheDocument();
  });
});
