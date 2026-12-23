import type { Comparator } from '../contract';

// A mapped type over the exact `Comparator` union (not `Record<string, string>`)
// so indexed access below stays `string`, never `string | undefined`.
export const COMPARATOR_LABELS: Record<Comparator, string> = {
  is: 'is',
  is_not: 'is not',
  contains: 'contains',
  starts_with: 'starts with',
  eq: '=',
  lt: '<',
  gt: '>',
  is_empty: 'is empty',
  not_empty: 'is not empty',
  is_one_of: 'is one of',
};
