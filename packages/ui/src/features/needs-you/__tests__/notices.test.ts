// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { CloudArtifact, CloudArtifactReview } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { ownerProject, sampleIssue } from '../../cloud-team/__tests__/fixtures';
import type { Notice } from '../../cloud/notices';
import type { SharedLibrary } from '../../projects/page/shared-library';
import { describeNotice, noticeItems, type NoticeItem } from '../notices';

const library = (): SharedLibrary => ({
  project: ownerProject,
  artifacts: [{ id: 'a', title: 'Brand guide', latestVersion: 3 } as CloudArtifact],
  reviews: [{ id: 'r', artifactId: 'a', version: 2 } as CloudArtifactReview],
  members: [],
});
const from = { membershipId: 'mem-olivia', name: 'Olivia' };
const news = { id: 7, projectId: ownerProject.id, itemId: 'share', from, createdAt: '2026-12-22T00:00:00Z' };
const arrived = (notice: Partial<Notice>, known = {}) =>
  noticeItems([notice as Notice], {
    projects: [ownerProject],
    issues: [],
    libraries: [],
    sharesOf: () => undefined,
    ...known,
  });
const lost = { kind: 'ended', id: 'ended:old', itemId: 'old', projectName: 'Harbor' } as const;

it.each<[string, NoticeItem[], (string | undefined)[][]]>([
  [
    'a shared session by its title',
    arrived({ ...news, kind: 'session' }, { sharesOf: () => [{ id: 'share', title: 'Pricing copy' }] }),
    [['Pricing copy', 'Olivia shared it with you', 'Northwind']],
  ],
  [
    'a shared session whose title isn’t known',
    arrived({ ...news, kind: 'session' }),
    [['Shared session', 'Olivia shared it with you', 'Northwind']],
  ],
  ['no session they stopped sharing', arrived({ ...news, kind: 'session' }, { sharesOf: () => [] }), []],
  [
    'a published artifact by its title once that is known',
    arrived({ ...news, kind: 'artifact', itemId: 'a' }, { libraries: [library()] }),
    [['Brand guide', 'Olivia published it', 'Northwind']],
  ],
  ['no artifact that is gone', arrived({ ...news, kind: 'artifact', itemId: 'gone' }, { libraries: [library()] }), []],
  [
    'a task a teammate finished',
    arrived({ ...news, kind: 'done', itemId: sampleIssue.id }, { issues: [{ ...sampleIssue, status: 'done' }] }),
    [['Finalize launch brief', 'Olivia finished it', 'Northwind']],
  ],
  [
    'no finished task that is open again',
    arrived({ ...news, kind: 'done', itemId: sampleIssue.id }, { issues: [sampleIssue] }),
    [],
  ],
  [
    'a comment on a task',
    arrived({ ...news, kind: 'comment', itemId: sampleIssue.id }, { issues: [sampleIssue] }),
    [['Finalize launch brief', 'Olivia commented on it', 'Northwind']],
  ],
  [
    'a finished review, by the version it was about',
    arrived({ ...news, kind: 'review', itemId: 'r' }, { libraries: [library()] }),
    [['Brand guide v2', 'Olivia reviewed it', 'Northwind']],
  ],
  ['a project they lost', arrived(lost), [['Harbor', 'You no longer have access', undefined]]],
  ['no loss of a project they are back in', arrived({ ...lost, itemId: ownerProject.id }), []],
  ['no news from a project they lost', arrived({ ...news, kind: 'session' }, { projects: [] }), []],
])('tells the news of %s', (_, items, expected) => {
  expect(items.map((item) => Object.values(describeNotice(item)))).toEqual(expected);
});
