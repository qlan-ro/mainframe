import { it, expect } from 'vitest';
import { repositoryAddress } from '../clone-address';

it.each([
  'https://name:secret@example.org/team/repo',
  'https://ghp_16C7e42F292c6912E7710c838347Ae178B4a@github.com/team/repo',
  'https://glpat-ab_cd-ef@gitlab.example.org/team/repo',
  'https://abcdefghijklmnopqrstuvwxyz234567abcdefghijklmnopqrst@dev.azure.com/team/app/_git/repo',
  'https://9f8e7d6c5b4a39281706@example.org/team/repo',
  'https://example.org/repo?token=hidden',
  'ssh://git:secret@example.org/repo',
  'me:secret@example.org:repo',
  'file:///path',
])('rejects credential-bearing and unsupported addresses before cloning (%#)', (input) => {
  expect(repositoryAddress(input)).toBeNull();
});
it.each([
  'https://example.org/team/project.git',
  'ssh://git@example.org/team/project.git',
  'git@example.org:team/project.git',
  'name@example.org:repo',
  'ssh://dev@example.org/~user/repo',
  'https://dev.azure.com/team/Some%20Project/_git/repo',
])('accepts a repository address without secrets (%#)', (input) => {
  expect(repositoryAddress(input)).toBe(input);
});

it.each([
  ['https://team@dev.azure.com/team/Project/_git/repo', 'https://dev.azure.com/team/Project/_git/repo'],
  ['https://dana@bitbucket.org/shop/cart.git', 'https://bitbucket.org/shop/cart.git'],
  ['https://dana.smith-2024%40example.org@git.example.org/shop/cart', 'https://git.example.org/shop/cart'],
])('removes a plain username from %s', (input, url) => {
  expect(repositoryAddress(input)).toBe(url);
});
