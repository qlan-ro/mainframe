import type { AdapterModel } from '@qlan-ro/mainframe-types';

export interface ModelReport {
  /** The model the next prompt goes out with. */
  next: AdapterModel | null;
  /** What the provider last reported, when that differs from `next`. */
  report: string | null;
  /** The menu's account of the report: `report`, or that a live session's could not be read. */
  reportDetail: string | null;
}

/**
 * A named model goes out with the next prompt, while the provider keeps reporting the model of its last
 * turn until one runs on the new choice. A chat that names none runs what the live session resolves.
 * Without a live session any report is stale.
 */
export function modelReport(
  model: AdapterModel | null,
  reported: AdapterModel | null,
  provider: string,
  reportExpected: boolean,
): ModelReport {
  const next = !model || model.id === 'default' ? (reported ?? model) : model;
  if (!reportExpected) return { next, report: null, reportDetail: null };
  const report = reported && reported.id !== next?.id ? `${provider} last reported: ${reported.label}` : null;
  return { next, report, reportDetail: report ?? (reported ? null : `${provider} last reported: unavailable`) };
}
