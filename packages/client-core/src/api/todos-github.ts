/**
 * GitHub sync client for the todos plugin.
 *
 * Plugin routes return RAW JSON bodies (NOT the `ApiResponse<T>` envelope) —
 * use `requestPlugin`/`requestPluginNoContent`, not `request`.
 *
 * Base: /api/plugins/todos/github
 */
import { expectField } from './http';
import type { createHttpClient } from './http';

export interface Link {
  projectId: string;
  owner: string;
  repo: string;
  remoteName: string;
  credentialLabel: string;
  lastSyncedAt: string | null;
}
export interface LinkInput {
  projectId: string;
  owner: string;
  repo: string;
  remoteName: string;
  credentialLabel: string;
}
export type PairState = 'clean' | 'overwritten' | 'errored' | 'remotely-unlinked';
export interface Pair {
  todoId: string;
  todoNumber: number;
  issueNumber: number;
  issueUrl: string;
  pairState: PairState;
  stateReason: string | null;
}
export interface RemoteIssue {
  number: number;
  title: string;
  labels: string[];
  pairedTodoNumber: number | null;
}
export interface Failure {
  kind: 'auth' | 'rate-limit' | 'network';
  message: string;
  reached: number;
  total: number;
}
export interface RunSummary {
  runId: string;
  finishedAt: string;
  pairsReconciled: number;
  overwrites: number;
  failure: Failure | null;
  reached: number;
  total: number;
}
export interface ReportRow {
  id: string;
  todoNumber: number;
  todoTitle: string;
  issueNumber: number;
  field: 'title' | 'body' | 'state';
  winner: 'github' | 'mainframe';
  rule: 'recency' | 'tie' | 'in-progress-close';
  /** Null whenever the decision did not compare that stamp (AC21). */
  localAt: string | null;
  remoteAt: string | null;
  remoteCoarse: boolean;
  winningValue: string;
  replacedValue: string;
}
export interface Report {
  runId: string;
  finishedAt: string;
  pairsReconciled: number;
  failure: Failure | null;
  rows: ReportRow[];
}
export interface WorkflowLabelSet {
  prefixes: string[];
  labels: string[];
}
export interface LinkStatus {
  link: Link | null;
  running: boolean;
  latestRunId: string | null;
  workflowLabels: WorkflowLabelSet;
}
export interface ImportResult {
  imported: { issueNumber: number; todoId: string; todoNumber: number }[];
  skipped: { issueNumber: number; reason: string }[];
}

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'requestPlugin' | 'requestPluginNoContent'>;

export function createTodosGithubApi(http: Http) {
  // ── Wire types (frozen contract — see the plan's "Wire contract" section) ──

  // ── URL helper ──

  const base = (port: number): string => `${http.apiBase(port)}/api/plugins/todos/github`;

  return { ...repositoryLink(http, base), ...issueSync(http, base) };
}

const projectQs = (projectId: string): string => `?projectId=${encodeURIComponent(projectId)}`;

function repositoryLink(http: Http, base: (port: number) => string) {
  // ── API functions ──

  const getLink = (port: number, projectId: string): Promise<LinkStatus> =>
    http.requestPlugin<LinkStatus>('GET', `${base(port)}/link${projectQs(projectId)}`);

  const linkRepo = async (port: number, input: LinkInput): Promise<Link> =>
    expectField<Link>(await http.requestPlugin('PUT', `${base(port)}/link`, input), 'link');

  const unlinkRepo = (port: number, projectId: string): Promise<void> =>
    http.requestPluginNoContent('DELETE', `${base(port)}/link${projectQs(projectId)}`);

  const listPairs = async (port: number, projectId: string): Promise<Pair[]> =>
    expectField<Pair[]>(await http.requestPlugin('GET', `${base(port)}/pairs${projectQs(projectId)}`), 'pairs');

  const deletePair = (port: number, todoId: string): Promise<void> =>
    http.requestPluginNoContent('DELETE', `${base(port)}/pairs/${encodeURIComponent(todoId)}`);

  return { getLink, linkRepo, unlinkRepo, listPairs, deletePair };
}

function issueSync(http: Http, base: (port: number) => string) {
  const listIssues = async (port: number, projectId: string): Promise<RemoteIssue[]> =>
    expectField<RemoteIssue[]>(
      await http.requestPlugin('GET', `${base(port)}/issues${projectQs(projectId)}`),
      'issues',
    );

  const importIssues = (port: number, projectId: string, issueNumbers: number[]): Promise<ImportResult> =>
    http.requestPlugin<ImportResult>('POST', `${base(port)}/import`, { projectId, issueNumbers });

  const publishTask = async (port: number, projectId: string, todoId: string): Promise<Pair> =>
    expectField<Pair>(await http.requestPlugin('POST', `${base(port)}/publish`, { projectId, todoId }), 'pair');

  const runSync = async (port: number, projectId: string): Promise<RunSummary> =>
    expectField<RunSummary>(await http.requestPlugin('POST', `${base(port)}/sync`, { projectId }), 'run');

  const getReport = async (port: number, projectId: string, runId?: string): Promise<Report | null> => {
    const suffix = runId ? `${projectQs(projectId)}&runId=${encodeURIComponent(runId)}` : projectQs(projectId);
    return expectField<Report | null>(await http.requestPlugin('GET', `${base(port)}/report${suffix}`), 'report');
  };

  return { listIssues, importIssues, publishTask, runSync, getReport };
}
