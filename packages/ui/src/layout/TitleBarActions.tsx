import { Moon, Search, Sun } from 'lucide-react';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useTheme } from '@/store/theme';
import { SurfaceRail } from './SurfaceRail';
import { TitleBarButton } from './TitleBarButton';
import { TitleBarMore } from './TitleBarMore';
import { UpdateButton } from './UpdateButton';

function ThemeButton() {
  const dark = useTheme((s) => s.resolvedMode === 'dark');
  const toggle = useTheme((s) => s.toggle);
  return (
    <TitleBarButton
      testId="title-bar-appearance"
      label={dark ? 'Switch to light' : 'Switch to dark'}
      onClick={() => toggle()}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </TitleBarButton>
  );
}

export function TitleBarActions() {
  const searchChord = chordHint('app.search-palette');

  return (
    <div
      data-testid="title-bar-actions"
      className="flex items-center justify-end gap-1 @max-[19.5rem]/title-bar:gap-px @max-[19.5rem]/title-bar:[&_button]:w-6.5"
    >
      <SurfaceRail />
      <TitleBarMore />
      <UpdateButton />
      <TitleBarButton
        testId="main-toolbar-search"
        data-tut="search"
        label="Search"
        hint={searchChord == null ? 'Search' : `Search\u00a0\u00a0${searchChord}`}
        onClick={() => emitSurfaceIntent({ type: 'open-search-palette' })}
      >
        <Search className="size-4" />
      </TitleBarButton>
      <ThemeButton />
    </div>
  );
}
