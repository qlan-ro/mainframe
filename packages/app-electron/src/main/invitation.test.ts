import { expect, it } from 'vitest';
import { invitation } from './invitation';

const half = `${'Ab3_-'.repeat(8)}xyz`;
const secret = `${half}.${half}`;

it('passes on a well-formed invitation', () => {
  expect(invitation(`mainframe://invite#${secret}`)).toBe(`mainframe://invite#${secret}`);
  expect(invitation(`mainframe://invite/#${secret}`)).toBe(`mainframe://invite#${secret}`);
});

it.each([
  'mainframe://invite',
  'mainframe://invite#short',
  `mainframe://settings#${secret}`,
  `mainframe://invite/x#${secret}`,
  `mainframe://invite?next=1#${secret}`,
  `mainframe://me@invite#${secret}`,
  `mainframe://invite:80#${secret}`,
  `https://invite/#${secret}`,
  `mainframe://invite#${secret}%20`,
  `mainframe://invite#${half}`,
  `mainframe://invite#${half}.short`,
  `mainframe://invite#${secret}.${half}`,
  'nonsense',
])('ignores %s', (address) => {
  expect(invitation(address)).toBeNull();
});
