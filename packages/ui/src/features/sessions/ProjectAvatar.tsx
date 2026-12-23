/**
 * A project's identity disc: a FILLED circle in the project's hue with a white
 * initial, so a project is recognisable by colour at a glance (and the colour
 * is learned once, everywhere it appears). Shared by the pickers, the draft
 * row and the session hover card.
 *
 * The fill comes from a vivid palette index-aligned with the identity hues
 * (`projectFill`): same colour family, saturated, dark enough for white.
 */
import { cn } from '@/lib/utils';
import { projectFill } from './sidebar/project-color';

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
        'relative inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
        ring && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
        className,
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.4),
        backgroundColor: projectFill(color),
        color: 'white',
      }}
    >
      {initial}
    </span>
  );
}
