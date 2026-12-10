import { describe, expect, it } from 'vitest';
import type { SessionContext } from '@qlan-ro/mainframe-types';
import { deriveContextFiles } from '../context-groups';

const context = (over: Partial<SessionContext> = {}): SessionContext => ({
  globalFiles: [],
  projectFiles: [],
  mentions: [],
  attachments: [],
  modifiedFiles: [],
  skillFiles: [],
  ...over,
});

describe('deriveContextFiles', () => {
  it('returns nothing for a null context', () => {
    expect(deriveContextFiles(null)).toEqual([]);
  });

  it('renders globals before project files', () => {
    const rows = deriveContextFiles(
      context({
        globalFiles: [{ path: '/Users/me/.claude/CLAUDE.md', content: 'x'.repeat(400), source: 'global' }],
        projectFiles: [{ path: 'CLAUDE.md', content: 'y'.repeat(800), source: 'project' }],
      }),
    );
    expect(rows).toEqual([
      { path: '/Users/me/.claude/CLAUDE.md', label: 'CLAUDE.md', scope: 'global', tokens: 100 },
      { path: 'CLAUDE.md', label: 'CLAUDE.md', scope: 'project', tokens: 200 },
    ]);
  });
});
