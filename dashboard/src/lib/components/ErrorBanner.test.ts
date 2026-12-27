import { render, screen, fireEvent } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import ErrorBanner from './ErrorBanner.svelte';

const base = {
  state: 'done', startedAt: 1, finishedAt: 2, processed: 1, total: 1, currentTitle: null,
  errorCode: null, errorMessage: null, summary: { succeeded: 1, failed: 0, reconcileMismatch: 0 },
  storedViewer: null, currentViewer: null,
} as any;

describe('ErrorBanner', () => {
  it('renders nothing when sync is clean', () => {
    const { container } = render(ErrorBanner, { props: { sync: base, onReplaceViewer: vi.fn() } });
    expect(container.textContent?.trim()).toBe('');
  });

  it('shows not-logged-in message', () => {
    render(ErrorBanner, { props: { sync: { ...base, state: 'error', errorCode: 'not-logged-in' }, onReplaceViewer: vi.fn() } });
    expect(screen.getByText(/not logged in to medium/i)).toBeInTheDocument();
  });

  it('shows viewer mismatch and calls onReplaceViewer', async () => {
    const onReplaceViewer = vi.fn();
    render(ErrorBanner, { props: { sync: { ...base, state: 'error', errorCode: 'viewer-mismatch', storedViewer: { id: '1', username: 'old' }, currentViewer: { id: '2', username: 'new' } }, onReplaceViewer } });
    expect(screen.getByText(/logged in as @new, saved data belongs to @old/i)).toBeInTheDocument();
    await fireEvent.click(screen.getByRole('button', { name: /replace local data with @new/i }));
    expect(onReplaceViewer).toHaveBeenCalledOnce();
  });

  it('shows partial failures and reconciliation warnings', () => {
    render(ErrorBanner, { props: { sync: { ...base, state: 'partial', summary: { succeeded: 1, failed: 2, reconcileMismatch: 1 } }, onReplaceViewer: vi.fn() } });
    expect(screen.getByText('2 stories failed to sync.')).toBeInTheDocument();
    expect(screen.getByText('1 story has incomplete daily history.')).toBeInTheDocument();
  });

  it('shows request-failed error messages', () => {
    render(ErrorBanner, { props: { sync: { ...base, state: 'error', errorCode: 'request-failed', errorMessage: 'Medium request failed: 503' }, onReplaceViewer: vi.fn() } });
    expect(screen.getByRole('alert')).toHaveTextContent('Medium request failed: 503');
  });

  it('shows a generic fallback for an error sync without a message', () => {
    render(ErrorBanner, { props: { sync: { ...base, state: 'error', errorCode: 'request-failed', errorMessage: null }, onReplaceViewer: vi.fn() } });
    expect(screen.getByRole('alert')).toHaveTextContent(/sync failed/i);
  });

  it('shows action rejections as errors', () => {
    render(ErrorBanner, { props: { sync: base, actionError: 'Extension runtime is unavailable', onReplaceViewer: vi.fn() } });
    expect(screen.getByRole('alert')).toHaveTextContent('Extension runtime is unavailable');
  });

  it('shows interrupted sync banner and keeps reconciliation warnings from articles', () => {
    render(ErrorBanner, {
      props: {
        sync: { ...base, state: 'running', finishedAt: null, summary: null },
        interrupted: true,
        reconcileCount: 2,
        onReplaceViewer: vi.fn(),
      },
    });
    expect(screen.getByText(/last sync was interrupted/i)).toBeInTheDocument();
    expect(screen.getByText('2 stories have incomplete daily history.')).toBeInTheDocument();
  });
});
