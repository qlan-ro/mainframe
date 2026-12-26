import { it, expect } from 'vitest';
import { repositoryAddress } from '../clone-address';

it.each([
  'https://name:secret@example.org/team/repo',
  'https://key@example.org/team/repo',
  'https://example.org/repo?token=hidden',
  'ssh://git:secret@example.org/repo',
  'name@example.org:repo',
  'file:///path',
])('rejects credential-bearing and unsupported addresses before cloning (%#)', (input) => {
  expect(repositoryAddress(input)).toBeNull();
});
it.each([
  'https://example.org/team/project.git',
  'ssh://git@example.org/team/project.git',
  'git@example.org:team/project.git',
])('accepts a repository address without secrets (%#)', (input) => {
  expect(repositoryAddress(input)).toBe(input);
});
