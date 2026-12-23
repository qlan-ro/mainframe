/**
 * The first-run tour's steps, and the resolution that fits them to the screen.
 *
 * The tour arms in one deterministic state — at least one project, no sessions
 * yet (see use-first-run-tour.ts) — so every step below has a live anchor. It
 * stays anchor-driven anyway: `resolveTourPlan` drops a step whose `data-tut`
 * target isn't on screen, and the label counts what survives. A step the tour
 * can't point at is never counted, which is what kept the old 4-step tour
 * saying "Step 1 of 4" and then jumping to "Step 4 of 4".
 */

export interface TourStep {
  /** `data-tut` value of the element the spotlight rings. */
  target: string;
  side: 'left' | 'right' | 'above' | 'below';
  title: string;
  body: string;
}

const TOUR_STEPS: readonly TourStep[] = [
  {
    target: 'add-project',
    side: 'right',
    title: 'Create a project',
    body: 'Give a project a name and it lands in this list. Connect folders now or later, or start a session without a project.',
  },
  {
    target: 'new-session',
    side: 'right',
    title: 'Start a session',
    body: 'Opens an empty chat. Choose a project, send your first message, and the session joins that project in the list.',
  },
  {
    target: 'sessions-list',
    side: 'right',
    title: 'Projects and their sessions',
    body: 'A project opens its own page and folds out to its sessions. Right-click a session to pin it, or to open it beside the current one in the workspace.',
  },
  {
    target: 'session-rail',
    side: 'below',
    title: 'Session details',
    body: 'Opens the panel beside the chat: branch and context usage, pull requests, background activity, the run control, and the session’s tasks.',
  },
  {
    target: 'workspace',
    side: 'below',
    title: 'The workspace',
    body: 'Files, diffs, terminals, consoles and a live preview of your app — all tabs on one surface beside the chat, with the file tree docked on its right edge.',
  },
  {
    target: 'search',
    side: 'below',
    title: 'Search anything',
    body: 'One palette over sessions, files, symbols and commands. ⌘K from anywhere.',
  },
  {
    target: 'kanban',
    side: 'right',
    title: 'Tasks',
    body: 'Every project’s tasks in one list: what’s open, in progress and done, with the full board one click away.',
  },
  {
    target: 'automations',
    side: 'below',
    title: 'Automations',
    body: 'Agent runs that fire on their own. This menu opens the list: build an automation once, then put it on a schedule.',
  },
  {
    target: 'daemon',
    side: 'above',
    title: 'Account and workers',
    body: 'Sessions run on a worker: this computer, or another machine you add. Open your account here to add a worker or choose which one you see.',
  },
];

/** Steps the tour can show at most — the ceiling the resolved plan counts up to. */
export const TOUR_STEP_COUNT = TOUR_STEPS.length;

/**
 * Keeps the steps whose anchor is currently on screen. The result is both the
 * navigation order and the count the label reports.
 */
export function resolveTourPlan(hasAnchor: (target: string) => boolean): TourStep[] {
  return TOUR_STEPS.filter((step) => hasAnchor(step.target));
}
