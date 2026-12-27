import {
  getAllArticles,
  getAllDailyStats,
  getAllHourlyStats,
  getMeta,
  openStatsDb,
} from '../../../src/shared/stats-db.js';
import type { Article, DailyRow, HourlyRow } from './aggregate';

export interface Viewer {
  id: string;
  username: string;
  name: string;
  imageId?: string | null;
  followers?: number;
  isMember?: boolean;
}

export interface SyncMeta {
  state: 'idle' | 'running' | 'done' | 'partial' | 'error';
  startedAt: number | null;
  finishedAt: number | null;
  processed: number;
  total: number;
  currentTitle: string | null;
  errorCode: 'not-logged-in' | 'viewer-mismatch' | 'request-failed' | null;
  errorMessage: string | null;
  summary: { succeeded: number; failed: number; reconcileMismatch: number } | null;
  storedViewer: { id: string; username: string } | null;
  currentViewer: { id: string; username: string } | null;
  lastSuccessfulAt?: number | null;
}

export interface SyncStatus {
  running: boolean;
  interrupted?: boolean;
  processed: number;
  total: number;
  currentTitle: string | null;
  meta: SyncMeta | null;
}

export interface DashboardData {
  articles: Article[];
  dailyStats: DailyRow[];
  hourlyStats: HourlyRow[];
  viewer: Viewer | null;
  sync: SyncMeta | null;
}

interface RuntimeLike {
  sendMessage(message: unknown, callback: (response: unknown) => void): void;
  lastError?: { message?: string } | null;
}

function getRuntime(): RuntimeLike | null {
  const chrome = (globalThis as { chrome?: { runtime?: RuntimeLike } }).chrome;
  return chrome?.runtime ?? null;
}

export async function loadDashboardData(): Promise<DashboardData> {
  await openStatsDb();
  const [articles, dailyStats, hourlyStats, viewer, sync] = await Promise.all([
    getAllArticles(),
    getAllDailyStats(),
    getAllHourlyStats(),
    getMeta('viewer'),
    getMeta('sync'),
  ]);
  return {
    articles: (articles ?? []) as Article[],
    dailyStats: (dailyStats ?? []) as DailyRow[],
    hourlyStats: (hourlyStats ?? []) as HourlyRow[],
    viewer: (viewer as Viewer | undefined) ?? null,
    sync: (sync as SyncMeta | undefined) ?? null,
  };
}

export function sendRuntimeMessage<T = unknown>(message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const runtime = getRuntime();
    if (!runtime) {
      reject(new Error('Extension runtime is unavailable'));
      return;
    }
    try {
      runtime.sendMessage(message, (response) => {
        const lastError = runtime.lastError;
        if (lastError) {
          reject(new Error(lastError.message ?? 'Extension message failed'));
          return;
        }
        if (
          response &&
          typeof response === 'object' &&
          typeof (response as { error?: unknown }).error === 'string'
        ) {
          reject(new Error((response as { error: string }).error));
          return;
        }
        resolve(response as T);
      });
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export function syncNow(): Promise<SyncMeta> {
  return sendRuntimeMessage<SyncMeta>({ type: 'SYNC_NOW' });
}

export function getSyncStatus(): Promise<SyncStatus> {
  return sendRuntimeMessage<SyncStatus>({ type: 'GET_SYNC_STATUS' });
}

export function replaceViewerData(): Promise<SyncMeta> {
  return sendRuntimeMessage<SyncMeta>({ type: 'REPLACE_VIEWER' });
}
