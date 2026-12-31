/** Where the parts of a chart stand. Pure. */
import type { ChartPoint } from '@qlan-ro/mainframe-types';

/** Characters of labels that fit side by side on a phone. */
const LABEL_ROOM = 52;
/** Past this many the values of two neighbours touch. */
const ROOMY = 12;

export const valueText = ({ value, text }: ChartPoint): string => text || value.toLocaleString();

/** Every how many points a label fits, counted back from the last. */
export function labelStep(points: readonly ChartPoint[]): number {
  const longest = Math.max(...points.map(({ label }) => label.length));
  const fit = Math.max(1, Math.floor(LABEL_ROOM / Math.max(1, longest)));
  return Math.ceil(points.length / fit);
}

/** The points whose value stands beside them: the last of a row of bars with the one before, the ends of a line. */
export function namesValue(index: number, count: number, line: boolean): boolean {
  if (index === count - 1) return true;
  return line ? index === 0 : count <= ROOMY && index === count - 2;
}

/** Heights from 0 to 1. Bars stand on zero; a line fills the space between its lowest and highest value. */
export function heights(points: readonly ChartPoint[], line: boolean): number[] {
  const values = points.map(({ value }) => value);
  const floor = line ? Math.min(...values) : 0;
  const span = Math.max(...values) - floor;
  return values.map((value) => (span > 0 ? (value - floor) / span : line ? 0.5 : 0));
}
