/**
 * What an assistant proposes to do with automations (`automation_propose`), and what the person decides on its card.
 * Nothing changes until they accept.
 */
import { z } from 'zod';
import type { AutomationCreateInput, AutomationSummary } from './automation.js';
import { parseToolResultObject } from './mcp-tool-result.js';

/** The tool's name as both adapters report it in the transcript. */
export const AUTOMATION_PROPOSE_TOOL = 'mcp__mainframe__automation_propose';

export type AutomationProposalAction = 'create' | 'change' | 'turn_on' | 'turn_off' | 'delete';
/** `withdrawn`: a newer proposal for the same automation replaced it. */
export type AutomationProposalStatus = 'pending' | 'accepted' | 'declined' | 'withdrawn';

export interface AutomationProposal {
  id: string;
  action: AutomationProposalAction;
  /** For `create`, the id the automation gets. */
  automationId: string;
  name: string;
  /** What `create` and `change` save. */
  input?: AutomationCreateInput;
  /** What `change` replaces. */
  before?: AutomationCreateInput;
  status: AutomationProposalStatus;
  createdAt: string;
  /** It waits, but the automation has changed since or is gone. It can only be declined. */
  changed: boolean;
  /** The automation as it is now. */
  automation?: AutomationSummary;
  /** The name of the project it runs in. */
  project?: string;
}

/** A run that found nothing new. It is one line in the assistant's chat, and no turn. */
export interface AutomationQuietRun {
  runId: string;
  automationId: string;
  name: string;
  /** When it ended, in epoch milliseconds. */
  at: number;
}

/** GET /api/chats/:id/automation-proposals. Both lists are oldest first. */
export interface AssistantAutomations {
  proposals: AutomationProposal[];
  quietRuns: AutomationQuietRun[];
}

const ProposeResultSchema = z.object({ proposalId: z.string().min(1) });

/** The proposal an `automation_propose` call recorded, or undefined for a refused one. */
export const proposedAutomationId = (text: string): string | undefined =>
  parseToolResultObject(text, ProposeResultSchema)?.proposalId;
