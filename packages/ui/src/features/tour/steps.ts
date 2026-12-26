export interface TourStep {
  target: 'workspace' | 'search' | 'daemon';
  side: 'above' | 'below';
  title: string;
  body: string;
  action: string;
}

const TOUR_STEPS: readonly TourStep[] = [
  {
    target: 'workspace',
    side: 'below',
    title: 'See what the agent changed',
    body: 'Files, changes, terminals and your running app open here, beside the chat.',
    action: 'Open workspace',
  },
  {
    target: 'search',
    side: 'below',
    title: 'Find a session',
    body: 'Search by name or by something you remember from the conversation.',
    action: 'Open search',
  },
  {
    target: 'daemon',
    side: 'above',
    title: 'Account and workers',
    body: 'See which worker is running your session or add another worker.',
    action: 'Show workers',
  },
];
export const TOUR_STEP_COUNT = TOUR_STEPS.length;
export function resolveTourPlan(hasAnchor: (target: TourStep['target']) => boolean): TourStep[] {
  return TOUR_STEPS.filter((step) => hasAnchor(step.target));
}
