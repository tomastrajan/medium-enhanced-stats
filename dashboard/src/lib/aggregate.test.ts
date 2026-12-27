import { describe, it, expect } from 'vitest';
import {
  getRangeDays, formatDay, aggregateRowsByDay, buildStorySummaries,
  sortStorySummaries, getRangeTotals, buildHeatmap,
} from './aggregate';

const article = (id: string, extra: Record<string, unknown> = {}) => ({
  id, title: `Story ${id}`, slug: id, url: `https://medium.com/${id}`, firstPublishedAt: 1, readingTime: 1,
  collection: null, lifetime: { presentations: 0, views: 0, reads: 0, claps: 0, fans: 0, responses: 0 },
  active: true, missingSince: null, lastDailyDay: null, lastSyncedAt: null, lastError: null,
  needsFullSync: false, reconcileMismatch: false, updatedAt: 1, ...extra,
});
const row = (articleId: string, day: string, membershipType: string, views: number, reads: number) => ({
  articleId, day, membershipType, views, reads, clappers: 0, replies: 0, highlights: 0, follows: 0, reposts: 0, syncedAt: 1,
});

it('getRangeDays computes inclusive UTC-day windows', () => {
  expect(getRangeDays('7', '2026-12-27')).toEqual({ startDay: '2026-12-21', endDay: '2026-12-27' });
  expect(getRangeDays('30', '2026-12-27')).toEqual({ startDay: '2026-11-28', endDay: '2026-12-27' });
  expect(getRangeDays('90', '2026-12-27')).toEqual({ startDay: '2026-09-29', endDay: '2026-12-27' });
  expect(getRangeDays('all', '2026-12-27')).toEqual({ startDay: null, endDay: '2026-12-27' });
});

it('formatDay never shifts the day in any local timezone', () => {
  expect(formatDay('2026-12-21')).toBe('Dec 21, 2026');
  expect(formatDay('2022-01-10')).toBe('Jan 10, 2022');
});

it('aggregateRowsByDay sums all membership types including legacy UNKNOWN', () => {
  const days = aggregateRowsByDay([
    row('a1', '2026-12-22', 'MEMBER', 2, 0),
    row('a1', '2026-12-21', 'MEMBER', 5, 2),
    row('a1', '2026-12-21', 'NONMEMBER', 3, 1),
    row('a1', '2026-12-21', 'UNKNOWN', 1, 0),
  ]);
  expect(days).toEqual([
    { day: '2026-12-21', views: 9, reads: 3, clappers: 0, replies: 0, highlights: 0, memberViews: 5, nonMemberViews: 3 },
    { day: '2026-12-22', views: 2, reads: 0, clappers: 0, replies: 0, highlights: 0, memberViews: 2, nonMemberViews: 0 },
  ]);
});

it('buildStorySummaries filters range, hides inactive, zero-fills series', () => {
  const articles = [article('a1'), article('a2', { active: false }), article('a3')];
  const rows = [
    row('a1', '2026-12-21', 'MEMBER', 5, 2), row('a1', '2026-12-21', 'NONMEMBER', 3, 1),
    row('a1', '2026-12-22', 'MEMBER', 2, 0), row('a2', '2026-12-21', 'MEMBER', 9, 9),
    row('a1', '2026-11-01', 'MEMBER', 100, 50),
  ];
  const summaries = buildStorySummaries(articles, rows, { range: '7', todayDay: '2026-12-27' });
  expect(summaries.map((s) => s.article.id)).toEqual(['a1', 'a3']);
  const a1 = summaries[0];
  expect(a1.views).toBe(10); expect(a1.reads).toBe(3);
  expect(a1.memberViews).toBe(7); expect(a1.nonMemberViews).toBe(3);
  expect(a1.lastActiveDay).toBe('2026-12-22');
  expect(a1.series.map((p) => p.day)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
  expect(a1.series[0]).toEqual({ day: '2026-12-21', views: 8, reads: 3 });
  expect(a1.series[6]).toEqual({ day: '2026-12-27', views: 0, reads: 0 });
  expect(a1.days.map((d) => d.day)).toEqual(['2026-12-22', '2026-12-21']);
  expect(summaries[1].series.every((p) => p.views === 0)).toBe(true);

  const withInactive = buildStorySummaries(articles, rows, { range: '7', todayDay: '2026-12-27', includeInactive: true });
  expect(withInactive.map((s) => s.article.id)).toEqual(['a1', 'a2', 'a3']);

  const allRange = buildStorySummaries([article('a1')], rows, { range: 'all', todayDay: '2026-12-27' });
  expect(allRange[0].series.length).toBe(57); // Nov 1 .. Dec 27 inclusive
  expect(allRange[0].series[0].day).toBe('2026-11-01');
  expect(allRange[0].series[56].day).toBe('2026-12-27');
  expect(allRange[0].series.find((p) => p.day === '2026-12-21')!.views).toBe(8);
});

it('sortStorySummaries and getRangeTotals', () => {
  const summaries = buildStorySummaries(
    [article('a1'), article('a2')],
    [row('a1', '2026-12-21', 'MEMBER', 10, 1), row('a2', '2026-12-21', 'MEMBER', 5, 9)],
    { range: '7', todayDay: '2026-12-27' },
  );
  expect(sortStorySummaries(summaries, 'views').map((s) => s.article.id)).toEqual(['a1', 'a2']);
  expect(sortStorySummaries(summaries, 'reads').map((s) => s.article.id)).toEqual(['a2', 'a1']);
  expect(getRangeTotals(summaries)).toEqual({ views: 15, reads: 10, activeStories: 2 });
});

it('buildHeatmap caps stories and only includes active days cells', () => {
  const summaries = sortStorySummaries(buildStorySummaries(
    [article('a1'), article('a2'), article('a3')],
    [
      row('a1', '2026-12-21', 'MEMBER', 5, 2), row('a1', '2026-12-23', 'MEMBER', 2, 0),
      row('a2', '2026-12-22', 'MEMBER', 50, 10), row('a3', '2026-12-21', 'MEMBER', 1, 0),
    ],
    { range: '7', todayDay: '2026-12-27' },
  ), 'views');
  const heatmap = buildHeatmap(summaries, { limit: 2, startDay: '2026-12-21', endDay: '2026-12-27' });
  expect(heatmap.rows.map((r) => r.article.id)).toEqual(['a2', 'a1']);
  expect(heatmap.days.length).toBe(7);
  expect(heatmap.rows[1].cells).toEqual({ '2026-12-21': { views: 5, reads: 2 }, '2026-12-23': { views: 2, reads: 0 } });
});
