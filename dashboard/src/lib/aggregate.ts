import { subtractDays, toDayKey } from '../../../src/shared/sync-helpers.js';

export type Range = '7' | '30' | '90' | 'all';

export type Metric = 'views' | 'reads';

export interface DailyRow {
  articleId: string;
  day: string;
  membershipType: string;
  views: number;
  reads: number;
  clappers: number;
  replies: number;
  highlights: number;
  follows?: number;
  reposts?: number;
  syncedAt?: number;
}

export interface HourlyRow {
  articleId: string;
  hourStart: number;
  views: number;
  internalReferrerViews?: number;
  syncedAt?: number;
}

export interface HourBin {
  hour: number;
  views: number;
}

export interface Article {
  id: string;
  title: string;
  slug: string;
  url: string;
  firstPublishedAt: number;
  readingTime: number;
  collection: { id: string; name: string; slug: string } | null;
  lifetime: {
    presentations: number;
    views: number;
    reads: number;
    claps: number;
    fans: number;
    responses: number;
  };
  active: boolean;
  missingSince: number | null;
  lastDailyDay: string | null;
  lastHourlyAt?: number | null;
  lastSyncedAt: number | null;
  lastError: string | null;
  needsFullSync: boolean;
  reconcileMismatch: boolean;
  updatedAt: number;
}

export interface DayAggregate {
  day: string;
  views: number;
  reads: number;
  clappers: number;
  replies: number;
  highlights: number;
  memberViews: number;
  nonMemberViews: number;
}

interface SeriesPoint {
  day: string;
  views: number;
  reads: number;
}

export interface StorySummary {
  article: Article;
  views: number;
  reads: number;
  clappers: number;
  memberViews: number;
  nonMemberViews: number;
  lastActiveDay: string | null;
  series: SeriesPoint[];
  days: DayAggregate[];
  hourly: HourBin[];
}

interface HeatmapCell {
  views: number;
  reads: number;
}

interface HeatmapRow {
  article: Article;
  cells: Record<string, HeatmapCell>;
}

export interface Heatmap {
  days: string[];
  rows: HeatmapRow[];
}

const dayFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function enumerateDays(startDay: string, endDay: string): string[] {
  const days: string[] = [];
  if (startDay > endDay) return days;
  let day = startDay;
  while (day <= endDay) {
    days.push(day);
    day = subtractDays(day, -1);
  }
  return days;
}

export function getRangeDays(
  range: Range,
  todayDay: string,
): { startDay: string | null; endDay: string } {
  const endDay = todayDay;
  if (range === 'all') return { startDay: null, endDay };
  const span = range === '7' ? 7 : range === '30' ? 30 : 90;
  return { startDay: subtractDays(todayDay, span - 1), endDay };
}

export function formatDay(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return dayFormatter.format(new Date(Date.UTC(year, month - 1, date)));
}

export function aggregateRowsByDay(rows: DailyRow[]): DayAggregate[] {
  const byDay = new Map<string, DayAggregate>();
  for (const row of rows ?? []) {
    if (!row || typeof row.day !== 'string') continue;
    let entry = byDay.get(row.day);
    if (!entry) {
      entry = {
        day: row.day,
        views: 0,
        reads: 0,
        clappers: 0,
        replies: 0,
        highlights: 0,
        memberViews: 0,
        nonMemberViews: 0,
      };
      byDay.set(row.day, entry);
    }
    const views = num(row.views);
    entry.views += views;
    entry.reads += num(row.reads);
    entry.clappers += num(row.clappers);
    entry.replies += num(row.replies);
    entry.highlights += num(row.highlights);
    if (row.membershipType === 'MEMBER') entry.memberViews += views;
    else if (row.membershipType === 'NONMEMBER') entry.nonMemberViews += views;
  }
  return [...byDay.values()].sort((a, b) =>
    a.day < b.day ? -1 : a.day > b.day ? 1 : 0,
  );
}

export function buildHourOfDay(
  hourlyRows: HourlyRow[],
  { startDay, endDay }: { startDay: string | null; endDay: string },
): HourBin[] {
  const bins: HourBin[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    views: 0,
  }));
  for (const row of hourlyRows ?? []) {
    if (!row || !Number.isFinite(row.hourStart)) continue;
    const day = toDayKey(row.hourStart);
    const inRange =
      startDay !== null
        ? day >= startDay && day <= endDay
        : day <= endDay;
    if (!inRange) continue;
    const hour = new Date(row.hourStart).getHours();
    bins[hour].views += num(row.views);
  }
  return bins;
}

export function getPeakHour(bins: HourBin[]): HourBin | null {
  let peak: HourBin | null = null;
  for (const bin of bins ?? []) {
    if (!bin || !(bin.views > 0)) continue;
    if (peak === null || bin.views > peak.views) peak = bin;
  }
  return peak;
}

export function buildStorySummaries(
  articles: Article[],
  rows: DailyRow[],
  {
    range,
    todayDay,
    includeInactive = false,
    hourlyRows = [],
  }: {
    range: Range;
    todayDay: string;
    includeInactive?: boolean;
    hourlyRows?: HourlyRow[];
  },
): StorySummary[] {
  const { startDay, endDay } = getRangeDays(range, todayDay);
  const rowsByArticle = new Map<string, DailyRow[]>();
  for (const row of rows ?? []) {
    if (!row || typeof row.day !== 'string') continue;
    const inRange =
      startDay !== null
        ? row.day >= startDay && row.day <= endDay
        : row.day <= endDay;
    if (!inRange) continue;
    let list = rowsByArticle.get(row.articleId);
    if (!list) {
      list = [];
      rowsByArticle.set(row.articleId, list);
    }
    list.push(row);
  }
  const hourlyByArticle = new Map<string, HourlyRow[]>();
  for (const row of hourlyRows ?? []) {
    if (!row || !Number.isFinite(row.hourStart)) continue;
    let list = hourlyByArticle.get(row.articleId);
    if (!list) {
      list = [];
      hourlyByArticle.set(row.articleId, list);
    }
    list.push(row);
  }

  const summaries: StorySummary[] = [];
  for (const article of articles ?? []) {
    if (!includeInactive && article.active === false) continue;

    const aggregated = aggregateRowsByDay(rowsByArticle.get(article.id) ?? []);
    const byDay = new Map<string, DayAggregate>();
    let views = 0;
    let reads = 0;
    let clappers = 0;
    let memberViews = 0;
    let nonMemberViews = 0;
    let lastActiveDay: string | null = null;
    for (const day of aggregated) {
      byDay.set(day.day, day);
      views += day.views;
      reads += day.reads;
      clappers += day.clappers;
      memberViews += day.memberViews;
      nonMemberViews += day.nonMemberViews;
      if (day.views > 0 || day.reads > 0) lastActiveDay = day.day;
    }

    let seriesDays: string[];
    if (startDay !== null) {
      seriesDays = enumerateDays(startDay, endDay);
    } else if (aggregated.length > 0) {
      seriesDays = enumerateDays(aggregated[0].day, endDay);
    } else {
      seriesDays = [];
    }
    const series = seriesDays.map((day) => {
      const aggregate = byDay.get(day);
      return {
        day,
        views: aggregate ? aggregate.views : 0,
        reads: aggregate ? aggregate.reads : 0,
      };
    });

    summaries.push({
      article,
      views,
      reads,
      clappers,
      memberViews,
      nonMemberViews,
      lastActiveDay,
      series,
      days: [...aggregated].reverse(),
      hourly: buildHourOfDay(hourlyByArticle.get(article.id) ?? [], {
        startDay,
        endDay,
      }),
    });
  }
  return summaries;
}

export function sortStorySummaries(
  summaries: StorySummary[],
  metric: Metric,
): StorySummary[] {
  return [...summaries].sort((a, b) => {
    const diff = b[metric] - a[metric];
    if (diff !== 0) return diff;
    return a.article.title.localeCompare(b.article.title);
  });
}

export function getRangeTotals(
  summaries: StorySummary[],
): { views: number; reads: number; activeStories: number } {
  let views = 0;
  let reads = 0;
  let activeStories = 0;
  for (const summary of summaries ?? []) {
    views += num(summary.views);
    reads += num(summary.reads);
    if (summary.views > 0 || summary.reads > 0) activeStories++;
  }
  return { views, reads, activeStories };
}

export function buildHeatmap(
  summaries: StorySummary[],
  { limit = 15, startDay, endDay }: { limit?: number; startDay: string | null; endDay: string },
): Heatmap {
  const active = (summaries ?? [])
    .filter((summary) => summary.views > 0 || summary.reads > 0)
    .slice(0, Math.max(0, limit));

  let days: string[];
  if (startDay !== null) {
    days = enumerateDays(startDay, endDay);
  } else {
    let earliest: string | null = null;
    for (const summary of active) {
      for (const day of summary.days) {
        if (day.views > 0 || day.reads > 0) {
          if (earliest === null || day.day < earliest) earliest = day.day;
        }
      }
    }
    days = earliest === null ? [] : enumerateDays(earliest, endDay);
  }

  const daySet = new Set(days);
  const rows: HeatmapRow[] = active.map((summary) => {
    const cells: Record<string, HeatmapCell> = {};
    for (const day of summary.days) {
      if (daySet.has(day.day)) {
        cells[day.day] = { views: day.views, reads: day.reads };
      }
    }
    return { article: summary.article, cells };
  });

  return { days, rows };
}
