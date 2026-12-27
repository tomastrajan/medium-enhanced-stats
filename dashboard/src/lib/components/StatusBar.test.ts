import { render, screen } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import StatusBar from './StatusBar.svelte';

const base = {
  state: 'done', startedAt: 1, finishedAt: Date.UTC(2026, 0, 2), processed: 1, total: 1, currentTitle: null,
  errorCode: null, errorMessage: null, summary: { succeeded: 1, failed: 0, reconcileMismatch: 0 },
  storedViewer: null, currentViewer: null,
} as any;

describe('StatusBar', () => {
  it('shows the last successful sync time instead of a failed attempt time', () => {
    const lastSuccessfulAt = Date.UTC(2026, 0, 1);
    const failed = {
      ...base,
      state: 'error',
      finishedAt: Date.UTC(2026, 0, 2),
      errorCode: 'request-failed',
      errorMessage: 'Medium request failed',
      summary: null,
      lastSuccessfulAt,
    };
    render(StatusBar, { props: { viewer: { id: '1', username: 'ion', name: 'Ion' }, sync: failed, onSyncNow: vi.fn() } });
    expect(screen.getByText(`Last successful sync: ${new Date(lastSuccessfulAt).toLocaleString()}`)).toBeInTheDocument();
    expect(screen.getByText('Last sync failed')).toBeInTheDocument();
  });

  it('shows interrupted state for a running meta with no live sync', () => {
    const running = { ...base, state: 'running', finishedAt: null, summary: null };
    render(StatusBar, { props: { sync: running, interrupted: true, onSyncNow: vi.fn() } });
    expect(screen.getByText('Last sync interrupted')).toBeInTheDocument();
    expect(screen.getByText('Last successful sync: never')).toBeInTheDocument();
    expect(screen.queryByText(/Last sync: never/)).not.toBeInTheDocument();
  });
});
