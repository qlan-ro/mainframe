/** A project's mark: its initial in the project's colour on a pale tile. Shared by the sidebar, the pickers and Tasks. */
import { cn } from '@/lib/utils';
import { projectMark } from './sidebar/project-color';

interface ProjectAvatarProps {
  name: string;
  color: string;
  size?: number;
  /** The picked project's mark. */
  ring?: boolean;
  className?: string;
}

export function ProjectAvatar({ name, color, size = 18, ring = false, className }: ProjectAvatarProps) {
  const initial = name.trim().charAt(0).toUpperCase() || '?';
  return (
    // Inline style, not a utility: the ten-hue palette is hashed from the
    // project id, so it has no token to name.
    <span
      data-testid="project-avatar"
      data-ring={ring || undefined}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center font-semibold',
        ring && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
        className,
      )}
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.27),
        fontSize: Math.round(size * 0.61),
        ...projectMark(color),
      }}
    >
      {initial}
    </span>
  );
}
