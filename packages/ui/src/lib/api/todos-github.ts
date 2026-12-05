import { createTodosGithubApi } from '@qlan-ro/mainframe-client-core/api/todos-github';
import * as http from './http';
export type {
  Link,
  LinkInput,
  PairState,
  Pair,
  RemoteIssue,
  Failure,
  RunSummary,
  ReportRow,
  Report,
  WorkflowLabelSet,
  LinkStatus,
  ImportResult,
} from '@qlan-ro/mainframe-client-core/api/todos-github';

export const {
  getLink,
  linkRepo,
  unlinkRepo,
  listPairs,
  deletePair,
  listIssues,
  importIssues,
  publishTask,
  runSync,
  getReport,
} = createTodosGithubApi(http);
