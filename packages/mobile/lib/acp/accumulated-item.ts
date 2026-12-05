import type {
  ContentBlock,
  ToolCallContent,
  ToolCallLocation,
  ToolCallStatus,
  ToolKind,
} from '@qlan-ro/mainframe-types';

export type AccumulatedItemRole = 'user' | 'agent';

export interface AccumulatedMessageItem {
  kind: 'message';
  id: string;
  origin: 'live' | 'replay';
  role: AccumulatedItemRole;
  content: ContentBlock[];
  meta?: Record<string, unknown>;
}

export interface AccumulatedThoughtItem {
  kind: 'thought';
  id: string;
  origin: 'live' | 'replay';
  content: ContentBlock[];
  meta?: Record<string, unknown>;
}

export interface AccumulatedToolCallItem {
  kind: 'tool-call';
  id: string;
  origin: 'live' | 'replay';
  title?: string;
  toolKind?: ToolKind;
  status?: ToolCallStatus;
  content: ToolCallContent[];
  locations?: ToolCallLocation[];
  rawInput?: unknown;
  rawOutput?: unknown;
  meta?: Record<string, unknown>;
}

export type AccumulatedItem = AccumulatedMessageItem | AccumulatedThoughtItem | AccumulatedToolCallItem;
