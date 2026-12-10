/**
 * The first-run tour. It may only count and show steps whose anchor is on
 * screen: the old one said "Step 1 of 4" and then jumped to "Step 4 of 4".
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useTutorialStore } from '@/store/tutorial';
import { computeLabelStyle, TutorialOverlay } from '../TutorialOverlay';

/** Every step in the state the tour arms in: its anchor, its title, and the second place its affordance shows. */
const STEPS = [
  ['add-project', 'Add a project'],
  ['new-session', 'Start a session', 'new-session-tab'],
  ['sessions-list', 'Sessions and their tabs', 'session-tabs'],
  ['session-rail', 'Session details'],
  ['workspace', 'The workspace'],
  ['search', 'Search anything'],
  ['kanban', 'Tasks'],
  ['automations', 'Automations'],
  ['daemon', 'Which machine you’re on'],
] as const;
const ALL_ANCHORS = STEPS.flatMap(([anchor, , also]) => (also ? [anchor, also] : [anchor]));

const anchorEl = (target: string) => document.querySelector<HTMLElement>(`[data-tut="${target}"]`)!;
/** The anchors, each at its own height so a ring says which one it is drawn around. */
function insertAnchors(targets: readonly string[]) {
  targets.forEach((target, i) => {
    document.body.insertAdjacentHTML('beforeend', `<div data-tut="${target}"></div>`);
    const rect = { top: 100 * (i + 1), left: 50, width: 120, height: 30 } as DOMRect;
    anchorEl(target).getBoundingClientRect = () => rect;
  });
}

const RING_PAD = 6;
const ringTop = (target: string) => `${anchorEl(target).getBoundingClientRect().top - RING_PAD}px`;
const overlay = () => screen.queryByTestId('tour-overlay');
const next = () => screen.getByTestId('tour-next-btn');
/** Past the settle that re-measures a step and skips it if its anchor is gone. */
const settle = (ms = 50) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  document.body.innerHTML = '';
  vi.useFakeTimers();
  useTutorialStore.setState({ completed: false, step: 0 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('walks every step of the armed workspace around its own anchor, and completes on Done', () => {
  insertAnchors(ALL_ANCHORS);
  render(<TutorialOverlay />);

  STEPS.forEach(([anchor, title, also], i) => {
    settle();
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText(`Step ${i + 1} of 9`)).toBeInTheDocument();
    expect(screen.getAllByTestId(/^tour-step-dot-/)).toHaveLength(9);
    expect(screen.queryByTestId('tour-back-btn') !== null, `Back on ${title}`).toBe(i > 0);
    // The scrim is the primary ring's own shadow: a second one would cover the first cut-out.
    const spotlight = screen.getByTestId('tour-spotlight').style;
    expect(spotlight.top).toBe(ringTop(anchor));
    expect(spotlight.boxShadow).toContain('9999px');
    expect(screen.queryAllByTestId(/^tour-spotlight-also-/).map(({ style }) => [style.top, style.boxShadow])).toEqual(
      also ? [[ringTop(also), '']] : [],
    );
    expect(next()).toHaveTextContent(i === 8 ? 'Done' : 'Next');
    fireEvent.click(next());
  });

  expect(useTutorialStore.getState().completed).toBe(true);
  expect(overlay()).toBeNull();
});

it.each([
  ['opens at the first', 0, 'Step 1 of 2', 'Add a project'],
  ['clamps a persisted step past the end', 8, 'Step 2 of 2', 'Which machine you’re on'],
])('counts only the steps it can show, and %s', (_name, step, label, title) => {
  useTutorialStore.setState({ step });
  insertAnchors(['add-project', 'daemon']);
  render(<TutorialOverlay />);
  settle();
  expect(screen.getByText(label)).toBeInTheDocument();
  expect(screen.getByText(title)).toBeInTheDocument();
  expect(screen.getAllByTestId(/^tour-step-dot-/)).toHaveLength(2);
});

it('skips a step whose anchor went away mid-tour, in the direction of travel', () => {
  insertAnchors(ALL_ANCHORS);
  render(<TutorialOverlay />);
  anchorEl('new-session').remove();

  fireEvent.click(next());
  settle();
  expect(screen.getByText('Sessions and their tabs')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('tour-back-btn'));
  settle();
  expect(screen.getByText('Add a project')).toBeInTheDocument();
});

// Its click-catcher would otherwise block the whole app behind an invisible layer.
it('renders nothing once completed, or when nothing on screen can be pointed at', () => {
  const { unmount } = render(<TutorialOverlay />);
  settle(200); // past the one retry
  expect(overlay()).toBeNull();
  unmount();

  useTutorialStore.setState({ completed: true });
  insertAnchors(ALL_ANCHORS);
  render(<TutorialOverlay />);
  settle(200);
  expect(overlay()).toBeNull();
});

// The card is 268px wide and keeps 8px from each edge of the window.
it.each([
  ['below, clamped at the right edge', 'below', 1280, [40, 1240, 32, 28], { top: 92, left: 1004 }],
  ['below, clamped at the right edge of a wider window', 'below', 1728, [40, 1688, 32, 28], { top: 92, left: 1452 }],
  ['above, clamped at the right edge', 'above', 1440, [200, 1400, 32, 28], { top: 176, left: 1164 }],
  ['to the right, clamped at the right edge', 'right', 1440, [200, 1420, 12, 12], { top: 194, left: 1164 }],
  ['to the right, with room to spare', 'right', 1440, [200, 100, 32, 28], { top: 194, left: 156 }],
  ['below, clamped at the left edge', 'below', 1440, [40, 100, 32, 28], { top: 92, left: 8 }],
  ['at the left edge of a window narrower than the card', 'below', 200, [40, 160, 32, 28], { top: 92, left: 8 }],
] as const)('places the label card %s', (_name, side, innerWidth, [top, left, width, height], expected) => {
  vi.stubGlobal('innerWidth', innerWidth);
  expect(computeLabelStyle({ top, left, width, height }, side)).toMatchObject(expected);
});
