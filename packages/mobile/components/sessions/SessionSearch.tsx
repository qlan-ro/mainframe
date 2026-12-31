import { memo, type Ref } from 'react';
import { Pressable, SectionList, View } from 'react-native';
import { Search } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import type { FoundGroup, FoundSession } from '../../lib/session-search';
import { MV_DARK, MV_LIGHT, MV_TAB_BAR_CLEARANCE } from '../../theme/tokens';
import { rowState } from '../SessionRow';
import { FadingName } from '../ui/fading-name';
import { Divider } from '../ui/group';
import { NavBarChrome } from '../ui/nav-bar';
import { Spin } from '../ui/spin';
import { Text, TextInput } from '../ui/text';

const usePalette = () => (useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT);

interface FieldProps {
  value: string;
  onChange: (value: string) => void;
  onCancel: () => void;
  testID: string;
}

/** In place of the page's title while a search is open. */
export function SessionSearchBar({ value, onChange, onCancel, testID }: FieldProps) {
  const t = usePalette();
  return (
    <NavBarChrome>
      <View className="min-h-11 flex-row items-center gap-1 pb-2 pl-4 pr-2 pt-1">
        <View className="min-h-10 min-w-0 flex-1 flex-row items-center gap-2 rounded-r11 border-hairline border-mv-border-h bg-mv-content px-3.5">
          <Search size={17} color={t.text3} />
          <TextInput
            testID={`${testID}-search-input`}
            autoFocus
            className="flex-1 text-mv-text"
            style={{ fontSize: 16, paddingVertical: 9 }}
            accessibilityLabel="Search sessions"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
            placeholder="Name, pull request or words from the session"
            placeholderTextColor={t.text3}
            value={value}
            onChangeText={onChange}
          />
        </View>
        <Pressable
          testID={`${testID}-search-cancel`}
          accessibilityRole="button"
          onPress={onCancel}
          className="min-h-11 justify-center px-2"
        >
          <Text className="text-mv-16 text-mv-accent-ink">Cancel</Text>
        </Pressable>
      </View>
    </NavBarChrome>
  );
}

/** `text` with every place that says `query` marked. */
function Marked({ text, query }: { text: string; query: string }) {
  const { findTint } = usePalette();
  if (!query) return text;
  const parts: { text: string; hit: boolean }[] = [];
  const low = text.toLowerCase();
  let at = 0;
  for (let hit = low.indexOf(query); hit >= 0; hit = low.indexOf(query, at)) {
    parts.push({ text: text.slice(at, hit), hit: false }, { text: text.slice(hit, hit + query.length), hit: true });
    at = hit + query.length;
  }
  parts.push({ text: text.slice(at), hit: false });
  return parts.map((part, index) => (
    <Text key={index} style={part.hit ? { backgroundColor: findTint } : undefined}>
      {part.text}
    </Text>
  ));
}

const FoundRow = memo(function FoundRow({
  session,
  query,
  onPress,
  onLongPress,
}: {
  session: FoundSession;
  query: string;
  onPress: (id: string) => void;
  onLongPress: (id: string) => void;
}) {
  const t = usePalette();
  const state = session.archived ? undefined : rowState(session, t);
  const number = query.replace(/^#/, '');
  const place = session.project ?? 'No project';
  return (
    <Pressable
      testID={`session-found-${session.id}`}
      accessibilityRole="button"
      onPress={() => onPress(session.id)}
      onLongPress={session.archived ? undefined : () => onLongPress(session.id)}
      className="flex-row items-center gap-3 px-4 py-[11px]"
    >
      <View className="min-w-0 flex-1 gap-[3px]">
        <FadingName className="text-mv-16 font-semibold text-mv-text">
          <Marked text={session.title} query={query} />
        </FadingName>
        <FadingName className="text-mv-13 text-mv-text-3">
          {state ? (
            <Text className="font-semibold" style={{ color: state.color }}>
              {state.word}
            </Text>
          ) : null}
          {state && place ? ' · ' : ''}
          <Marked text={place} query={query} />
          {session.where && (state || place) ? ' · ' : ''}
          {session.where ? <Marked text={session.where} query={number} /> : null}
        </FadingName>
      </View>
      <Text className="text-mv-14 text-mv-text-3">{session.time}</Text>
    </Pressable>
  );
});

export type ResultsList = SectionList<FoundSession, FoundGroup>;

interface ResultsProps {
  ref?: Ref<ResultsList>;
  groups: FoundGroup[];
  query: string;
  /** Chats are still being read for the words. */
  reading: boolean;
  partial: boolean;
  onPress: (id: string) => void;
  onLongPress: (id: string) => void;
  testID: string;
}

function Status({ groups, reading, partial }: Pick<ResultsProps, 'groups' | 'reading' | 'partial'>) {
  if (reading)
    return (
      <View className="flex-row items-center gap-2 px-8 py-2">
        <Spin size={13} />
        <Text className="text-mv-14 text-mv-text-3">Looking in the sessions…</Text>
      </View>
    );
  const note = partial ? 'Some sessions couldn’t be read.' : groups.length ? undefined : 'No session matches.';
  return note ? (
    <Text accessibilityLiveRegion="polite" className="px-8 py-2 text-mv-14 text-mv-text-3">
      {note}
    </Text>
  ) : null;
}

export function SessionResults({ ref, groups, query, onPress, onLongPress, testID, ...status }: ResultsProps) {
  const term = query.trim().toLowerCase();
  return (
    <SectionList
      ref={ref}
      testID={`${testID}-results`}
      sections={groups.map(({ label, rows }) => ({ label, rows, data: rows }))}
      keyExtractor={(row) => row.id}
      stickySectionHeadersEnabled={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
      renderSectionHeader={({ section }) => (
        <>
          {section.label ? (
            <Text accessibilityRole="header" className="px-8 pb-[7px] text-mv-13 font-medium text-mv-text-3">
              {section.label}
            </Text>
          ) : null}
          {section.rows.length === 0 ? (
            <View className="mx-4 rounded-xl border-hairline border-mv-border bg-mv-content px-4 py-3">
              <Text className="text-mv-15 text-mv-text-2">No match</Text>
            </View>
          ) : null}
        </>
      )}
      renderSectionFooter={() => <View className="h-[22px]" />}
      renderItem={({ item, index, section }) => {
        const top = index === 0 ? 'rounded-t-xl border-t-hairline' : '';
        const last = index === section.rows.length - 1;
        return (
          <View
            className={`mx-4 overflow-hidden border-x-hairline border-mv-border bg-mv-content ${top} ${last ? 'rounded-b-xl border-b-hairline' : ''}`}
          >
            <FoundRow session={item} query={term} onPress={onPress} onLongPress={onLongPress} />
            {!last && <Divider />}
          </View>
        );
      }}
      ListFooterComponent={<Status groups={groups} {...status} />}
    />
  );
}
