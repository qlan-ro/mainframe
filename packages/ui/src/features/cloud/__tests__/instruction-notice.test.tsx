import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createMockCloudApi, jamesMember, oliviaMember, ownerProject } from '../../cloud-team/__tests__/fixtures';
import { InstructionNotice } from '../TeamInstructions';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function open(authorId: string) {
  const api = createMockCloudApi({ members: vi.fn().mockResolvedValue([jamesMember, oliviaMember]) });
  const account = { api, profile: jamesMember, signal: new AbortController().signal, transport: vi.fn() };
  const value = { instructions: 'Write in plain words.', revision: 2, authorId, updatedAt: null, entries: [] };
  render(<InstructionNotice access={{ account, project: ownerProject, value }} />);
}

it('tells a member that someone else changed the instructions', async () => {
  open(oliviaMember.membershipId!);
  expect(await screen.findByText(/^Olivia.* updated the project instructions/)).toBeVisible();
});

it('says nothing to the person who changed them', () => {
  open(ownerProject.membershipId);
  expect(screen.queryByTestId('instruction-changes')).toBeNull();
});
