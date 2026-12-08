import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { getCommands, getSkills, getAgents, searchFiles, resolveSessionTranscripts } from '../lib/api';
import type { CustomCommand, Skill, AgentConfig } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../store/chats';
import { useProjectsStore } from '../store/projects';
import { MV_ADAPTERS } from '../theme/tokens';
import { withoutTaskChats } from '@qlan-ro/mainframe-client-core/sessions/view-model/task-chats';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { formatFileMention, matchAtTrigger, replaceAtTrigger } from '../lib/mention-token';
import {
  expandSessionMentions,
  nextFreeLabel,
  prependSessionReferences,
  sanitizeReferenceLabel,
} from '../lib/session-reference';

export type PickerItem =
  | {
      type: 'skill';
      name: string;
      displayName: string;
      invocationName: string;
      description: string;
      scope: string;
      source: string;
    }
  | { type: 'command'; name: string; description: string; source: string }
  | { type: 'file'; name: string; path: string }
  | { type: 'agent'; name: string; description: string; scope: string }
  | { type: 'chat'; name: string; chatId: string; path: string; description: string };

export type FilterMode = 'skills' | 'agents-files' | null;

interface UseContextPickerOptions {
  text: string;
  chatId: string;
  projectId: string | undefined;
  projectPath: string | undefined;
  adapterId: string | undefined;
}

interface UseContextPickerResult {
  isOpen: boolean;
  items: PickerItem[];
  filterMode: FilterMode;
  triggerQuery: string;
  selectItem: (item: PickerItem) => string;
  close: () => void;
  resolveCommand: (name: string) => { name: string; source: string } | null;
  /** Draft text → wire text: chat mentions become `@session[label]` plus their transcript reference lines. */
  expandSessionReferences: (text: string) => string;
}

/** Chat results offered per query; each one costs a transcript lookup on the daemon. */
const MAX_CHAT_RESULTS = 5;

export function useContextPicker({
  text,
  chatId,
  projectId,
  projectPath,
  adapterId,
}: UseContextPickerOptions): UseContextPickerResult {
  const [commands, setCommands] = useState<CustomCommand[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [agents, setAgents] = useState<AgentConfig[]>([]);
  const [fileResults, setFileResults] = useState<{ name: string; path: string }[]>([]);
  const [dismissed, setDismissed] = useState(false);
  const chats = useChatsStore((s) => s.chats);
  const projects = useProjectsStore((s) => s.projects);
  const projectNames = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const [transcriptPaths, setTranscriptPaths] = useState<ReadonlyMap<string, string>>(new Map());
  /** Chats the daemon was already asked about, so a keystroke never repeats a lookup. */
  const askedRef = useRef(new Set<string>());
  /** Daemons without the resolve route answer once; after that chat results are simply absent. */
  const resolveUnsupportedRef = useRef(false);
  /** label → transcript path for the chat mentions in the current draft. */
  const refsRef = useRef(new Map<string, string>());
  const fetchedRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Fetch commands + skills + agents once per session
  useEffect(() => {
    if (fetchedRef.current || !adapterId || !projectPath) return;
    fetchedRef.current = true;
    getCommands()
      .then(setCommands)
      .catch(() => {});
    getSkills(adapterId, projectPath)
      .then(setSkills)
      .catch(() => {});
    getAgents(adapterId, projectPath)
      .then(setAgents)
      .catch(() => {});
  }, [adapterId, projectPath]);

  // Detect trigger
  const slashMatch = text.match(/^\/(\S*)$/);
  const atQuery = !slashMatch ? matchAtTrigger(text) : null;

  const filterMode: FilterMode = slashMatch ? 'skills' : atQuery !== null ? 'agents-files' : null;
  const triggerQuery = slashMatch?.[1] ?? atQuery ?? '';
  const isOpen = filterMode !== null && !dismissed;

  // Reset dismissed when trigger changes
  useEffect(() => {
    setDismissed(false);
  }, [filterMode]);

  // Debounced file search for @ trigger
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (filterMode !== 'agents-files' || !projectId || triggerQuery.length < 1) {
      setFileResults([]);
      return;
    }
    debounceRef.current = setTimeout(() => {
      searchFiles(projectId, triggerQuery, 20)
        .then(setFileResults)
        .catch(() => setFileResults([]));
    }, 200);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [filterMode, triggerQuery, projectId]);

  // Other chats whose title matches the `@` query, current project first. Chats
  // need a vendor session before their transcript can be attached.
  const chatMatches = useMemo(() => {
    if (filterMode !== 'agents-files') return [];
    const q = triggerQuery.toLowerCase();
    const listedIds = new Set(withoutTaskChats(chats.map(chatToSessionItem)).map(({ id }) => id));
    return chats
      .filter((c) => c.id !== chatId && c.status !== 'archived' && listedIds.has(c.id) && c.claudeSessionId)
      .filter((c) => (c.title ?? '').toLowerCase().includes(q))
      .sort(
        (a, b) =>
          Number(b.projectId === projectId) - Number(a.projectId === projectId) ||
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      )
      .slice(0, MAX_CHAT_RESULTS);
  }, [filterMode, triggerQuery, chats, chatId, projectId]);

  const unaskedKey = chatMatches
    .filter((c) => !askedRef.current.has(c.id))
    .map((c) => c.id)
    .join(',');

  useEffect(() => {
    if (!unaskedKey || resolveUnsupportedRef.current) return;
    const ids = unaskedKey.split(',');
    ids.forEach((id) => askedRef.current.add(id));
    resolveSessionTranscripts(ids)
      .then((resolutions) => {
        const found = resolutions.flatMap((r) => (r.state === 'resolved' ? [[r.chatId, r.path] as const] : []));
        if (found.length > 0) setTranscriptPaths((prev) => new Map([...prev, ...found]));
      })
      .catch((err: unknown) => {
        // An older daemon has no resolve route (404): chat results stay absent.
        // Any other failure is transient, so those chats may be asked again.
        if (err instanceof Error && err.message === 'HTTP 404') resolveUnsupportedRef.current = true;
        else ids.forEach((id) => askedRef.current.delete(id));
      });
  }, [unaskedKey]);

  // A draft that was sent or cleared no longer carries chat references.
  useEffect(() => {
    if (text === '') refsRef.current.clear();
  }, [text]);

  // Filter items
  const items = useMemo<PickerItem[]>(() => {
    const q = triggerQuery.toLowerCase();

    if (filterMode === 'skills') {
      const skillItems: PickerItem[] = skills
        .filter((s) => {
          const inv = s.invocationName ?? s.name;
          return inv.toLowerCase().includes(q) || s.displayName.toLowerCase().includes(q);
        })
        .slice(0, 10)
        .map((s) => ({
          type: 'skill',
          name: s.name,
          displayName: s.displayName,
          invocationName: s.invocationName ?? s.name,
          description: s.description,
          scope: s.scope,
          source: s.adapterId,
        }));
      const cmdItems: PickerItem[] = commands
        .filter((c) => c.name.toLowerCase().includes(q))
        .slice(0, 5)
        .map((c) => ({
          type: 'command',
          name: c.name,
          description: c.description,
          source: c.source,
        }));
      return [...cmdItems, ...skillItems];
    }

    if (filterMode === 'agents-files') {
      const agentItems: PickerItem[] = agents
        .filter((a) => a.name.toLowerCase().includes(q))
        .slice(0, 5)
        .map((a) => ({
          type: 'agent',
          name: a.name,
          description: a.description,
          scope: a.scope,
        }));
      const fileItems: PickerItem[] = fileResults.slice(0, 15).map((f) => ({
        type: 'file',
        name: f.name,
        path: f.path,
      }));
      const chatItems: PickerItem[] = chatMatches.flatMap((c) => {
        const path = transcriptPaths.get(c.id);
        if (!path) return [];
        const provider = MV_ADAPTERS[c.adapterId]?.label ?? c.adapterId;
        return [
          {
            type: 'chat' as const,
            name: sanitizeReferenceLabel(c.title),
            chatId: c.id,
            path,
            description: `${projectNames.get(c.projectId) ?? 'Chat'} · ${provider}`,
          },
        ];
      });
      return [...agentItems, ...fileItems, ...chatItems];
    }

    return [];
  }, [filterMode, triggerQuery, skills, commands, agents, fileResults, chatMatches, transcriptPaths, projectNames]);

  const selectItem = useCallback(
    (item: PickerItem): string => {
      if (filterMode === 'skills') {
        const token =
          item.type === 'skill' ? (item as Extract<PickerItem, { type: 'skill' }>).invocationName : item.name;
        return `/${token} `;
      }
      if (filterMode === 'agents-files') {
        if (item.type === 'chat') {
          const refs = refsRef.current;
          // The same chat picked twice keeps one label; a clashing title gets `(2)`.
          const existing = [...refs].find(([, path]) => path === item.path)?.[0];
          const label = existing ?? nextFreeLabel(item.name, new Set(refs.keys()));
          refs.set(label, item.path);
          return replaceAtTrigger(text, `@${label}`);
        }
        const token = item.type === 'file' ? formatFileMention(item.path) : `@${item.name}`;
        return replaceAtTrigger(text, token);
      }
      return text;
    },
    [filterMode, text],
  );

  const close = useCallback(() => setDismissed(true), []);

  const resolveCommand = useCallback(
    (name: string): { name: string; source: string } | null => {
      const cmd = commands.find((c) => c.name === name);
      if (cmd) return { name: cmd.name, source: cmd.source };
      const skill = skills.find((s) => (s.invocationName ?? s.name) === name);
      if (skill) return { name: skill.invocationName ?? skill.name, source: skill.adapterId };
      return null;
    },
    [commands, skills],
  );

  const expandSessionReferences = useCallback((draft: string): string => {
    const refs = refsRef.current;
    if (refs.size === 0) return draft;
    const used = [...refs.keys()].filter((label) => draft.includes(`@${label}`));
    const body = expandSessionMentions(draft, used);
    const paths = new Map(used.map((label) => [label, refs.get(label)!]));
    refs.clear();
    return prependSessionReferences(body, paths);
  }, []);

  return { isOpen, items, filterMode, triggerQuery, selectItem, close, resolveCommand, expandSessionReferences };
}
