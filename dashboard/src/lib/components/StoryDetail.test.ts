import { render, screen, within } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import StoryDetail from './StoryDetail.svelte';
import { buildStorySummaries } from '../aggregate';

const article = (id: string, title: string) => ({
  id, title, slug: id, url: 'u', firstPublishedAt: 1797811200000, readingTime: 1, collection: null,
  lifetime: { presentations: 0, views: 0, reads: 0, claps: 0, fans: 0, responses: 0 },
  active: true, missingSince: null, lastDailyDay: '2026-12-21', lastHourlyAt: null, lastSyncedAt: 1,
  lastError: null, needsFullSync: false, reconcileMismatch: false, updatedAt: 1,
});
const dailyRows = [
  { articleId: 'a1', day: '2026-12-23', membershipType: 'MEMBER', views: 5, reads: 2, clappers: 1, replies: 0, highlights: 1, follows: 0, reposts: 0, syncedAt: 1 },
];

function summaryFor(id: string, title: string, hourlyRows: Parameters<typeof buildStorySummaries>[2]['hourlyRows'] = []) {
  return buildStorySummaries([article(id, title)], id === 'a1' ? dailyRows : [], {
    range: '7', todayDay: '2026-12-27', hourlyRows,
  })[0];
}

describe('StoryDetail', () => {
  it('renders the hourly chart with peak, 24 bars, tooltips, ticks and note', () => {
    const hourlyRows = [
      { articleId: 'a1', hourStart: new Date(2026, 11, 23, 14, 15).getTime(), views: 6, internalReferrerViews: 0, syncedAt: 1 },
      { articleId: 'a1', hourStart: new Date(2026, 11, 23, 14, 45).getTime(), views: 1, internalReferrerViews: 0, syncedAt: 1 },
      { articleId: 'a1', hourStart: new Date(2026, 11, 23, 9, 0).getTime(), views: 2, internalReferrerViews: 0, syncedAt: 1 },
    ];
    const { container } = render(StoryDetail, {
      props: { story: summaryFor('a1', 'Deep Dive', hourlyRows) },
    });

    expect(screen.getByRole('heading', { name: 'Views by hour of day' })).toBeInTheDocument();
    expect(screen.getByText('Most views at 14:00 — 7 views')).toBeInTheDocument();
    expect(screen.getByText('Hours in your local time zone.')).toBeInTheDocument();
    const chart = screen.getByRole('img', { name: 'Hourly views for Deep Dive' });
    expect(chart).toBeInTheDocument();
    const bars = chart.querySelectorAll('rect.hour-bar');
    expect(bars).toHaveLength(24);
    expect(bars[14].classList.contains('peak')).toBe(true);
    expect(bars[14].querySelector('title')?.textContent).toBe('14:00 — 7 views');
    expect(bars[9].querySelector('title')?.textContent).toBe('09:00 — 2 views');
    expect(bars[0].querySelector('title')?.textContent).toBe('00:00 — 0 views');

    const ticks = container.querySelector('.hour-ticks');
    expect(Array.from(ticks?.querySelectorAll('span') ?? []).map((span) => span.textContent)).toEqual([
      '0:00', '6:00', '12:00', '18:00', '23:00',
    ]);
    expect(screen.getByText('Hourly data from Medium covers views only; reads are available per day.')).toBeInTheDocument();

    const table = screen.getByRole('table');
    expect(within(table).getByText('Dec 23, 2026')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Daily views and reads for Deep Dive' })).toBeInTheDocument();
  });

  it('shows the hourly empty state while keeping the daily table and note', () => {
    render(StoryDetail, { props: { story: summaryFor('a1', 'Deep Dive') } });
    expect(screen.getByRole('heading', { name: 'Views by hour of day' })).toBeInTheDocument();
    expect(screen.getByText('No hourly data in this range.')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Hourly views for Deep Dive' })).not.toBeInTheDocument();
    expect(screen.getByText('Hourly data from Medium covers views only; reads are available per day.')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Dec 23, 2026')).toBeInTheDocument();
  });
});
