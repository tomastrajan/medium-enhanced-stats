import { render, screen } from '@testing-library/svelte';
import { describe, it, expect } from 'vitest';
import ByDayHeatmap from './ByDayHeatmap.svelte';

const article = { id: 'a1', title: 'Story One' } as any;
const heatmap = {
  days: ['2026-12-21', '2026-12-22'],
  rows: [{ article, cells: { '2026-12-21': { views: 5, reads: 2 } } }],
};

it('renders heatmap cells with day/article attributes and tooltip counts', () => {
  const { container } = render(ByDayHeatmap, { props: { heatmap } });
  expect(screen.getByText('Story One')).toBeInTheDocument();
  const cell = container.querySelector('[data-article-id="a1"][data-day="2026-12-21"]')!;
  expect(cell.getAttribute('title')).toBe('Story One — Dec 21, 2026: 5 views, 2 reads');
  expect(cell.textContent?.trim()).toBe('5');
  const empty = container.querySelector('[data-article-id="a1"][data-day="2026-12-22"]')!;
  expect(empty.getAttribute('title')).toBe('Story One — Dec 22, 2026: 0 views, 0 reads');
});

it('shows empty message when there are no rows', () => {
  render(ByDayHeatmap, { props: { heatmap: { days: [], rows: [] } } });
  expect(screen.getByText('No activity in this range.')).toBeInTheDocument();
});
