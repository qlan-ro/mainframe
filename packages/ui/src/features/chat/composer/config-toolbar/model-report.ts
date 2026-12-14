import type { AdapterModel } from '@qlan-ro/mainframe-types';

export const MODEL_LOCKED_HINT = 'Model changes apply after this turn';

export interface ModelReport {
  /** What the provider last reported, when that differs from the next turn's model. */
  report: string | null;
  /** The menu's account of the report: `report`, or that a live session's could not be read. */
  reportDetail: string | null;
}

/**
 * The provider keeps reporting the model of its last turn until one runs on the next turn's model.
 * Without a live session any report is stale. An unresolved CLI setting never matches a report.
 */
export function modelReport(
  next: AdapterModel | null,
  reported: AdapterModel | null,
  provider: string,
  reportExpected: boolean,
): ModelReport {
  if (!reportExpected) return { report: null, reportDetail: null };
  const nextId = next?.id === 'default' ? next.resolvedModel : next?.id;
  const report = reported && reported.id !== nextId ? `${provider} last reported: ${reported.label}` : null;
  return { report, reportDetail: report ?? (reported ? null : `${provider} last reported: unavailable`) };
}

interface NextTurnModel {
  providerLabel: string;
  modelLabel: string;
  effortLabel: string | null;
  report: string | null;
}

/** The model control's account of the next turn, for its tooltip and accessible name. */
export function nextTurnNotes(
  { providerLabel, modelLabel, effortLabel, report }: NextTurnModel,
  locked: boolean,
): { label: string; notes: string[] } {
  const model = effortLabel != null ? `${modelLabel} ${effortLabel}` : modelLabel;
  const label = `${providerLabel} · ${model}`;
  return { label, notes: [`Next turn: ${label}`, ...(locked ? [MODEL_LOCKED_HINT] : []), ...(report ? [report] : [])] };
}
