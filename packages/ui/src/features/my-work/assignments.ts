import type { CloudIssue, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';

/** A shared issue assigned to this person, with the project it belongs to. */
export interface Assignment {
  project: CloudProject;
  issue: CloudIssue;
}
