import { lazy, Suspense } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Pressable, FlatList, RefreshControl } from 'react-native';
import { Text } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUniwind } from 'uniwind';
import { AddBtn } from '../ui/add-btn';
import { Search } from 'lucide-react-native';
import { MV_DARK, MV_LIGHT, MV_TAB_BAR_CLEARANCE } from '../../theme/tokens';
import { NavBar } from '../ui/nav-bar';
import type { SessionRowVM } from '../SessionRow';
import { FilterPills } from '../FilterPills';
import { DaemonSelectorCard } from '../daemon/DaemonSelectorCard';
import { SessionResults, SessionSearchBar, type ResultsList } from './SessionSearch';
import type { FoundGroup } from '../../lib/session-search';
import { useFirstTap } from '../../hooks/useFirstTap';
import { useTabPage } from '../../store/tab-scroll';
import { SessionsEmpty } from './SessionsEmpty';
import { SessionRowMenu } from './SessionRowMenu';
import { SessionListRow } from './SessionListRow';
import { RestartCard } from './RestartCard';
import { SessionListControls, type SessionListControlProps } from './SessionListControls';
import type { MobileSessionGroup } from '../../lib/session-list';

const AnswerSheet = lazy(() => import('./AnswerSheet').then((m) => ({ default: m.AnswerSheet })));
export interface SessionsHomeProps {
  activeSessions?: SessionRowVM[];
  recentSessions?: SessionRowVM[];
  groups?: MobileSessionGroup[];
  listControls?: SessionListControlProps;
  projectFilters?: string[];
  activeFilter?: string;
  onFilterChange: (filter: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
  /** What the words in `search` match, everywhere. */
  found?: { groups: FoundGroup[]; reading: boolean; partial: boolean };
  loading?: boolean;
  failed?: boolean;
  filtered?: boolean;
  onClearFilters?: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  onOlder?: (() => void) | undefined;
  onSessionPress: (id: string) => void;
  onArchive: (id: string, close: () => void) => void;
  onOpenSandbox: (id: string) => void;
  onNewSession: () => void;
  onRename?: (id: string) => void;
  onOpenDaemonSheet?: () => void;
  canCreate: boolean;
  paired?: boolean;
  testID?: string;
}

function groupRows(group: string, sessions: SessionRowVM[]) {
  return sessions.map((session, index) => ({
    session,
    group,
    header: index === 0 ? group : undefined,
    last: index === sessions.length - 1,
  }));
}

type ListRow = ReturnType<typeof groupRows>[number];
const rowKey = (row: ListRow) => row.session.id;

export function SessionsHome({
  activeSessions,
  recentSessions,
  groups,
  listControls,
  projectFilters = [],
  activeFilter = '',
  onFilterChange,
  search,
  onSearchChange,
  found,
  loading,
  failed,
  filtered,
  onClearFilters,
  refreshing,
  onRefresh,
  onOlder,
  onSessionPress,
  onArchive,
  onOpenSandbox,
  onNewSession,
  onRename,
  onOpenDaemonSheet,
  canCreate,
  paired = true,
  testID = 'sessions-home',
}: SessionsHomeProps) {
  const insets = useSafeAreaInsets();
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const [searchOpen, setSearchOpen] = useState(false);
  const list = useRef<FlatList<ListRow>>(null);
  const results = useRef<ResultsList>(null);
  const { compact, reset, scroll } = useTabPage('sessions', () => {
    list.current?.scrollToOffset({ offset: 0 });
    results.current?.getScrollResponder()?.scrollTo({ y: 0 });
  });
  const shown = searchOpen && search.trim() ? found : undefined;
  const searching = shown !== undefined;
  useEffect(reset, [searching, reset]);
  const [answer, setAnswer] = useState<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const rows = useMemo(
    () =>
      (
        groups ?? [
          { label: 'Active', rows: activeSessions ?? [] },
          { label: 'Recent', rows: recentSessions ?? [] },
        ]
      ).flatMap(({ label, rows }) => groupRows(label, rows)),
    [groups, activeSessions, recentSessions],
  );

  const firstTap = useFirstTap();
  const heldResult = found?.groups.flatMap((group) => group.rows).find(({ id }) => id === held);

  const renderRow = useCallback(
    ({ item }: { item: ListRow }) => (
      <SessionListRow
        session={item.session}
        header={item.header}
        last={item.last}
        groupTestID={`${testID}-group-${item.group.toLowerCase()}`}
        onPress={onSessionPress}
        onLongPress={setHeld}
        onAnswer={setAnswer}
        onArchive={onArchive}
        firstTap={firstTap}
      />
    ),
    [testID, onSessionPress, onArchive, firstTap],
  );

  return (
    <View testID={testID} className="flex-1 bg-mv-window-bg">
      {searchOpen ? (
        <SessionSearchBar
          testID={testID}
          value={search}
          onChange={onSearchChange}
          onCancel={() => {
            onSearchChange('');
            setSearchOpen(false);
          }}
        />
      ) : (
        <>
          <NavBar large compact={compact} title="Sessions" />
          <View
            style={{ position: 'absolute', top: insets.top, right: 16, height: 44, zIndex: 12 }}
            className="flex-row items-center"
          >
            <Pressable
              testID={`${testID}-search-btn`}
              accessibilityRole="button"
              accessibilityLabel="Search sessions"
              onPress={() => setSearchOpen(true)}
              hitSlop={7}
              className="mr-2 size-[30px] items-center justify-center rounded-full bg-mv-chip-bg"
            >
              <Search size={17} color={t.text2} />
            </Pressable>
            {canCreate ? <AddBtn testID={`${testID}-new-btn`} label="New session" onPress={onNewSession} /> : null}
          </View>
        </>
      )}
      {shown ? (
        <SessionResults
          ref={results}
          testID={testID}
          query={search}
          {...shown}
          onPress={onSessionPress}
          onLongPress={setHeld}
        />
      ) : (
        <FlatList
          ref={list}
          {...scroll}
          ListHeaderComponent={
            searchOpen ? undefined : (
              <View className="pb-3">
                {onOpenDaemonSheet ? (
                  <DaemonSelectorCard testID={`${testID}-daemon-selector`} onPress={onOpenDaemonSheet} />
                ) : null}
                {listControls ? (
                  <SessionListControls {...listControls} onScope={onFilterChange} />
                ) : projectFilters.length > 1 ? (
                  <View className="pt-2.5">
                    <FilterPills filters={projectFilters} active={activeFilter} onSelect={onFilterChange} scrollable />
                  </View>
                ) : null}
                <RestartCard />
              </View>
            )
          }
          data={rows}
          keyExtractor={rowKey}
          renderItem={renderRow}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingTop: searchOpen ? 16 : 0, paddingBottom: MV_TAB_BAR_CLEARANCE }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={t.accent} />}
          ListFooterComponent={
            onOlder ? (
              <Pressable
                accessibilityRole="button"
                disabled={refreshing}
                testID="sessions-load-more"
                onPress={onOlder}
                className="min-h-11 items-center py-4"
              >
                <Text className="text-mv-16 text-mv-text">{refreshing ? 'Loading…' : 'Load older sessions'}</Text>
              </Pressable>
            ) : undefined
          }
          ListEmptyComponent={
            <SessionsEmpty
              {...{ loading, failed, filtered, canCreate, paired, onClearFilters, testID }}
              onRetry={onRefresh}
            />
          }
        />
      )}

      {answer && (
        <Suspense>
          <AnswerSheet
            key={answer}
            id={answer}
            rows={rows.map((r) => r.session)}
            select={setAnswer}
            open={onSessionPress}
          />
        </Suspense>
      )}
      <SessionRowMenu
        testID={`${testID}-menu`}
        session={rows.find(({ session }) => session.id === held)?.session ?? heldResult}
        onClose={() => setHeld(null)}
        onOpen={onSessionPress}
        {...{ onRename, onOpenSandbox, onArchive }}
      />
    </View>
  );
}
