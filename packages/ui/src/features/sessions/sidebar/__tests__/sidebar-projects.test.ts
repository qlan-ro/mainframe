import { expect, it } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { mergeProjects, type ProjectPlace } from '../sidebar-projects';

const NO_LINKS = {
  confirmed: () => false,
  standsFor: () => false,
  cloudOf: () => undefined,
  sharedName: () => undefined,
};
const worker = (workerId: string, projects: Record<string, string>) => ({
  workerId,
  online: true,
  projects: Object.entries(projects).map(([id, name]) => ({ id, name, path: `/${id}` }) as Project),
});
const at = (place: ProjectPlace) => `${place.workerId}/${place.projectId}`;
/** Each row as its own id and its places. */
const rows = (...[workers, active, links]: Parameters<typeof mergeProjects>) =>
  mergeProjects(workers, active, links).map(({ id, places = [] }) => [id, places.map(at)]);

it('makes one row of a name that each worker has once, with the active worker’s id', () => {
  const workers = [worker('local', { a: 'Northwind' }), worker('studio', { b: ' northwind' })];
  expect(rows(workers, 'local', NO_LINKS)).toEqual([['a', ['local/a', 'studio/b']]]);
  expect(rows(workers, 'studio', NO_LINKS)).toEqual([['b', ['local/a', 'studio/b']]]);
});

it('keeps one name whichever worker is active: the shared one, else the first worker’s', () => {
  const workers = [worker('local', { a: 'Storefront redesign' }), worker('studio', { b: 'storefront' })];
  const names = (active: string, links: object) =>
    mergeProjects(workers, active, { ...NO_LINKS, confirmed: () => true, ...links }).map(({ id, name }) => [id, name]);
  expect(names('local', {})).toEqual([['a', 'Storefront redesign']]);
  expect(names('studio', {})).toEqual([['b', 'Storefront redesign']]);
  const shared = { cloudOf: () => 'cloud-1', sharedName: () => 'Storefront' };
  expect(names('studio', shared)).toEqual([['b', 'Storefront']]);
});

it('keeps projects apart when a name can mean more than one', () => {
  const workers = [worker('local', { a: 'Web', b: 'Web' }), worker('studio', { c: 'Web' })];
  expect(rows(workers, 'local', NO_LINKS)).toEqual([
    ['a', ['local/a']],
    ['b', ['local/b']],
    ['c', ['studio/c']],
  ]);
});

it('joins two names the person linked, by hand or to one Cloud project', () => {
  const workers = [worker('local', { a: 'Northwind' }), worker('studio', { b: 'nw-server' })];
  const joined = [['a', ['local/a', 'studio/b']]];
  const confirmed = (x: ProjectPlace, y: ProjectPlace) => at(x) === 'local/a' && at(y) === 'studio/b';
  expect(rows(workers, 'local', { ...NO_LINKS, confirmed })).toEqual(joined);
  expect(rows(workers, 'local', { ...NO_LINKS, cloudOf: () => 'cloud-1' })).toEqual(joined);
});

it('keeps one name apart when it is linked to two Cloud projects', () => {
  const workers = [worker('local', { a: 'Web' }), worker('studio', { b: 'Web' })];
  const cloudOf = ({ projectId }: ProjectPlace) => `cloud-${projectId}`;
  expect(rows(workers, 'local', { ...NO_LINKS, cloudOf })).toHaveLength(2);
});

it('keeps the name a project had before it was matched, whichever worker is active', () => {
  const workers = [worker('local', { a: 'docs' }), worker('studio', { b: 'Storefront' })];
  const names = (active: string, links: Partial<Parameters<typeof mergeProjects>[2]>) =>
    mergeProjects(workers, active, { ...NO_LINKS, confirmed: () => true, ...links }).map(({ name }) => name);
  const standsFor = (copy: ProjectPlace) => copy.workerId === 'local';
  for (const active of ['local', 'studio']) {
    expect(names(active, { standsFor })).toEqual(['Storefront']);
    expect(names(active, {})).toEqual(['docs']);
    expect(names(active, { standsFor: () => true })).toEqual(['docs']);
  }
});
