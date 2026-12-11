/**
 * SetupAdvisorSheet driven by props: tabs, payload wording and the sparse and
 * empty states. Loading, errors and copying run in AdvisorSurface.test.tsx.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { AutomationRecommendation, SetupAdvisorReport } from '@qlan-ro/mainframe-types';
import { SetupAdvisorSheet } from '../SetupAdvisorSheet';
import { makeRec, makeReport } from './fixtures';

const MCP = makeRec({
  id: 'supabase',
  signal: '@supabase/supabase-js in package.json',
  why: 'Query your database from Claude Code.',
  command: 'claude mcp add supabase\nclaude mcp list',
});
const HOOKS = makeRec({
  id: 'block-edits',
  category: 'hooks',
  command: '{\n  "hooks": {}\n}',
  targetPath: '.claude/settings.json',
});
const SUBAGENTS = makeRec({
  id: 'security-reviewer',
  category: 'subagents',
  command: '---\nname: security-reviewer\n---',
  targetPath: '.claude/agents/security-reviewer.md',
});
const SKILL_COMMAND = makeRec({ id: 'storybook', category: 'skills', command: 'npx skills add storybook' });
const SKILL_FILE = makeRec({
  id: 'conventions',
  category: 'skills',
  command: '---\nname: conventions\n---',
  targetPath: '.claude/skills/conventions/SKILL.md',
});
const PLUGINS = makeRec({ id: 'frontend-design', category: 'plugins', command: '/plugin install frontend-design' });

function renderSheet(report: SetupAdvisorReport) {
  const idle = { loading: false, error: null, copiedIds: new Set<string>(), copiedCount: 0 };
  return render(<SetupAdvisorSheet report={report} {...idle} onCopy={vi.fn()} onRetry={vi.fn()} />);
}

// Radix TabsTrigger activates on mouse-down, not click.
const openTab = (category: string) => fireEvent.mouseDown(screen.getByTestId(`automation-recommender-tab-${category}`));

describe('SetupAdvisorSheet', () => {
  it('counts each present category in canonical order and opens on the first', () => {
    renderSheet(makeReport([PLUGINS, MCP, makeRec({ id: 'github' }), SKILL_COMMAND]));

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['MCP2', 'Skills1', 'Plugins1']);
    expect(tabs.map((tab) => tab.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON']);
    expect(screen.getByText('Title of supabase')).toBeVisible();
    expect(screen.getByText('@supabase/supabase-js in package.json')).toBeVisible();
    expect(screen.getByText('— Query your database from Claude Code.')).toBeVisible();
    expect(screen.queryByText('Title of storybook')).toBeNull();

    openTab('skills');
    expect(screen.getByText('Title of storybook')).toBeVisible();
    expect(screen.queryByText('Title of supabase')).toBeNull();
  });

  it.each([
    {
      tab: 'mcp',
      shows: ['claude mcp add supabase', '+1 more line'],
      hides: 'claude mcp list',
      footer: 'Read-only — nothing runs until you paste it in your terminal.',
    },
    {
      tab: 'skills',
      shows: ['npx skills add storybook', '.claude/skills/conventions/SKILL.md'],
      hides: '---',
      footer: 'Read-only — nothing is applied until you paste it.',
    },
    {
      tab: 'hooks',
      shows: ['Paste into', '.claude/settings.json'],
      hides: '{',
      footer: 'Read-only — nothing is written until you paste it into your project.',
    },
    {
      tab: 'subagents',
      shows: ['Paste into', '.claude/agents/security-reviewer.md'],
      hides: '---',
      footer: 'Read-only — nothing is written until you paste it into your project.',
    },
    {
      tab: 'plugins',
      shows: ['/plugin install frontend-design'],
      hides: 'Paste into',
      footer: 'Read-only — nothing runs until you paste it into Claude Code.',
    },
  ])('says what copying hands over on the $tab tab', ({ tab, shows, hides, footer }) => {
    renderSheet(makeReport([MCP, SKILL_COMMAND, SKILL_FILE, HOOKS, SUBAGENTS, PLUGINS]));
    openTab(tab);

    for (const text of shows) expect(screen.getByText(text)).toBeVisible();
    expect(screen.queryByText(hides)).toBeNull();
    expect(screen.getByText(/^Read-only/).textContent).toBe(footer);
    expect(screen.getByText('0 of 6 copied')).toBeVisible();
  });

  it('expands to one chip per detected signal', () => {
    renderSheet(makeReport([MCP]));
    const toggle = screen.getByTestId('automation-recommender-evidence-toggle');
    expect(screen.getByRole('button', { name: 'What we detected (3)' })).toBe(toggle);
    expect(screen.queryByText('PostgreSQL')).toBeNull();

    fireEvent.click(toggle);

    for (const signal of ['TypeScript', 'React', 'PostgreSQL']) expect(screen.getByText(signal)).toBeVisible();
  });

  it.each<[string, string[], AutomationRecommendation[], { thin: boolean; empty: boolean }]>([
    ['three signals', ['TypeScript', 'React', 'PostgreSQL'], [MCP], { thin: false, empty: false }],
    ['two signals', ['TypeScript', 'React'], [MCP], { thin: true, empty: false }],
    ['nothing to recommend', ['TypeScript', 'React', 'PostgreSQL'], [], { thin: false, empty: true }],
    ['few signals and nothing to recommend', ['TypeScript'], [], { thin: true, empty: true }],
  ])('explains a short or empty list — %s', (_case, signals, recommendations, { thin, empty }) => {
    renderSheet(makeReport(recommendations, signals));
    const shown = (text: string | RegExp) => screen.queryAllByText(text).length;

    expect(shown('We detected only a few signals here, so the list is short.')).toBe(thin ? 1 : 0);
    expect(shown('No recommendations for this project yet.')).toBe(empty ? 1 : 0);
    expect(shown(/copied$/)).toBe(empty ? 0 : 1);
    expect(screen.queryAllByRole('tab')).toHaveLength(empty ? 0 : 1);
  });
});
