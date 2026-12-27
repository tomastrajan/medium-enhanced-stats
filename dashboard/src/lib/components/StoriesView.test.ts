import { render, screen, fireEvent, within } from '@testing-library/svelte';
import { describe, it, expect, vi } from 'vitest';
import StoriesView from './StoriesView.svelte';
import { buildStorySummaries } from '../aggregate';

const article = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id, title, slug: id, url: 'u', firstPublishedAt: 1797811200000, readingTime: 1, collection: null,
  lifetime: { presentations: 0, views: 0, reads: 0, claps: 0, fans: 0, responses: 0 },
  active: true, missingSince: null, lastDailyDay: '2026-12-21', lastSyncedAt: 1, lastError: null,
  needsFullSync: false, reconcileMismatch: false, updatedAt: 1, ...extra,
});
const rows = [
  { articleId: 'a1', day: '2026-12-21', membershipType: 'MEMBER', views: 5, reads: 2, clappers: 1, replies: 0, highlights: 1, follows: 0, reposts: 0, syncedAt: 1 },
  { articleId: 'a1', day: '2026-12-21', membershipType: 'NONMEMBER', views: 3, reads: 1, clappers: 0, replies: 0, highlights: 0, follows: 0, reposts: 0, syncedAt: 1 },
];
const summaries = buildStorySummaries(
  [article('a1', 'Deep Dive'), article('a2', 'Hidden Gem', { active: false })],
  rows, { range: '7', todayDay: '2026-12-27', includeInactive: true },
);

describe('StoriesView', () => {
  it('renders story rows, toggles detail and calls metric/inactive callbacks', async () => {
    const onMetricChange = vi.fn();
    const onIncludeInactiveChange = vi.fn();
    render(StoriesView, { props: { summaries, metric: 'views', includeInactive: true, onMetricChange, onIncludeInactiveChange } });
    expect(screen.getByText('Deep Dive')).toBeInTheDocument();
    expect(screen.getByText('Hidden Gem')).toBeInTheDocument();
    expect(screen.getByText('Inactive')).toBeInTheDocument();
    expect(screen.getByText('8 views')).toBeInTheDocument();
    expect(screen.getByText('3 reads')).toBeInTheDocument();

    await fireEvent.click(screen.getByRole('button', { name: 'Sort by reads' }));
    expect(onMetricChange).toHaveBeenCalledWith('reads');
    await fireEvent.click(screen.getByLabelText('Show inactive stories'));
    expect(onIncludeInactiveChange).toHaveBeenCalledWith(false);

    await fireEvent.click(screen.getByRole('button', { name: /Deep Dive/ }));
    const table = screen.getByRole('table');
    expect(within(table).getByText('Dec 21, 2026')).toBeInTheDocument();
    expect(screen.getByText('Member views: 5 · Non-member views: 3')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /daily views and reads for deep dive/i })).toBeInTheDocument();
  });

  it('shows the hourly views breakdown when a story is expanded', async () => {
    const hourlyRows = [
      { articleId: 'a1', hourStart: new Date(2026, 11, 23, 14, 15).getTime(), views: 6, internalReferrerViews: 0, syncedAt: 1 },
      { articleId: 'a1', hourStart: new Date(2026, 11, 23, 9, 0).getTime(), views: 2, internalReferrerViews: 0, syncedAt: 1 },
    ];
    const list = buildStorySummaries(
      [article('a1', 'Deep Dive'), article('a2', 'Quiet Story')],
      rows, { range: '7', todayDay: '2026-12-27', hourlyRows },
    );
    render(StoriesView, { props: { summaries: list, metric: 'views', includeInactive: true, onMetricChange: vi.fn(), onIncludeInactiveChange: vi.fn() } });
    await fireEvent.click(screen.getByRole('button', { name: /Deep Dive/ }));
    expect(screen.getByRole('heading', { name: 'Views by hour of day' })).toBeInTheDocument();
    expect(screen.getByText('Most views at 14:00 — 6 views')).toBeInTheDocument();
    expect(screen.getByText(/Hours in your local time zone/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Hourly views for Deep Dive' })).toBeInTheDocument();
    expect(screen.getByText('Hourly data from Medium covers views only; reads are available per day.')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Dec 21, 2026')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /daily views and reads for deep dive/i })).toBeInTheDocument();

    await fireEvent.click(screen.getByRole('button', { name: /Quiet Story/ }));
    expect(screen.getByText('No hourly data in this range.')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Hourly views for Quiet Story' })).not.toBeInTheDocument();
  });

  it('renders an unknown publish date instead of crashing on missing firstPublishedAt', () => {
    const undated = article('a3', 'Undated Story', { firstPublishedAt: null });
    const list = buildStorySummaries([undated], rows, {
      range: '7', todayDay: '2026-12-27', includeInactive: true,
    });
    render(StoriesView, { props: { summaries: list, metric: 'views', includeInactive: true, onMetricChange: vi.fn(), onIncludeInactiveChange: vi.fn() } });
    expect(screen.getByText('Undated Story')).toBeInTheDocument();
    expect(screen.getByText('Published date unknown')).toBeInTheDocument();
  });
});
