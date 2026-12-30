/** What the catalog does not say about an action: its icon, and a short hint where the name leaves something open. */
import {
  ClipboardList,
  FileEdit,
  FileInput,
  FilePlus,
  GitBranch,
  Globe,
  type LucideIcon,
  NotebookText,
  Plug,
  Terminal,
} from 'lucide-react';

const ACTION_LOOKS: Record<string, { icon: LucideIcon; hint?: string }> = {
  run_command: { icon: Terminal },
  'files.append': { icon: FilePlus, hint: 'adds at the end' },
  'files.write': { icon: FileEdit, hint: 'replaces the file' },
  'files.read': { icon: FileInput },
  'http.request': { icon: Globe },
  'github.create_pr': { icon: GitBranch },
  'github.list_prs': { icon: GitBranch },
  'notion.add_row': { icon: NotebookText },
  'ado.create_item': { icon: ClipboardList },
};

export const actionLook = (id: string): { icon: LucideIcon; hint?: string } => ACTION_LOOKS[id] ?? { icon: Plug };
