import { useState } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, MessageSquare, Settings as SettingsIcon } from 'lucide-react-native';
import { NavBar } from '../components/ui/nav-bar';
import { TabBar } from '../components/ui/tab-bar';
import { Group, GroupRow } from '../components/ui/group';
import { SegmentedControl } from '../components/ui/segmented';
import { Toggle } from '../components/ui/toggle';
import { Btn } from '../components/ui/btn';
import { AdapterChip, ServerChip, ConnDot } from '../components/ui/chips';
import { Spin } from '../components/ui/spin';
import { CodeBoxes } from '../components/ui/code-boxes';
import { Menu } from '../components/ui/menu';
import { Sheet, SheetTitle } from '../components/ui/sheet';
import { MV_ADAPTERS } from '../theme/tokens';
import { MV_DAEMONS_SEED } from './fixtures';

function SectionHeader({ label }: { label: string }) {
  return <Text className="px-5 pb-2 pt-6 text-mv-13 font-semibold uppercase text-mv-text-3">{label}</Text>;
}

const ADAPTER_KEYS = Object.keys(MV_ADAPTERS);
const CONN_STATUSES = ['connected', 'connecting', 'unreachable', 'needs-repair'] as const;

export function KitContent() {
  const insets = useSafeAreaInsets();
  const [toggleOn, setToggleOn] = useState(true);
  const [segment, setSegment] = useState('System');
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [tab, setTab] = useState('home');

  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar testID="gallery-kit-nav-bar-large" large title="Kit" />

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 120 }}>
        <View style={{ marginTop: -insets.top }}>
          <NavBar
            testID="gallery-kit-nav-bar-inline"
            back="Back"
            sub="Subtitle"
            title="Inline title"
            onBackPress={() => {}}
          />
        </View>

        <SectionHeader label="Group" />
        <View testID="gallery-kit-group">
          <Group header="Section" footer="Footer helper text">
            <GroupRow testID="gallery-kit-group-row-value" label="Value row" value="Value" chevron />
            <GroupRow
              testID="gallery-kit-group-row-toggle"
              label="Toggle row"
              toggle
              toggleValue={toggleOn}
              onToggleChange={setToggleOn}
              last
            />
          </Group>
        </View>

        <SectionHeader label="Segmented control" />
        <View testID="gallery-kit-segmented" className="mx-4">
          <SegmentedControl options={['System', 'Light', 'Dark']} value={segment} onChange={setSegment} />
        </View>

        <SectionHeader label="Toggle" />
        <View testID="gallery-kit-toggle" className="mx-4 flex-row items-center gap-4">
          <Toggle label="On" testID="gallery-kit-toggle-on" value={true} />
          <Toggle label="Off" testID="gallery-kit-toggle-off" value={false} />
        </View>

        <SectionHeader label="Buttons" />
        <View testID="gallery-kit-btn" className="mx-4 gap-2">
          <View className="flex-row gap-2">
            <Btn testID="gallery-kit-btn-primary" kind="primary" flex>
              Primary
            </Btn>
            <Btn testID="gallery-kit-btn-tinted" kind="tinted" flex>
              Tinted
            </Btn>
          </View>
          <View className="flex-row gap-2">
            <Btn testID="gallery-kit-btn-secondary" kind="secondary" flex>
              Secondary
            </Btn>
            <Btn testID="gallery-kit-btn-danger" kind="danger" flex>
              Danger
            </Btn>
          </View>
          <Btn testID="gallery-kit-btn-small" kind="secondary" small>
            Small
          </Btn>
        </View>

        <SectionHeader label="Adapter chips" />
        <View testID="gallery-kit-adapter-chip" className="mx-4 flex-row gap-3">
          {ADAPTER_KEYS.map((key) => (
            <AdapterChip key={key} testID={`gallery-kit-adapter-chip-${key}`} adapter={key} />
          ))}
        </View>

        <SectionHeader label="Server chips & conn dots" />
        <View testID="gallery-kit-server-chip" className="mx-4 flex-row gap-3">
          {MV_DAEMONS_SEED.map((d) => (
            <ServerChip key={d.id} testID={`gallery-kit-server-chip-${d.id}`} d={d} />
          ))}
        </View>
        <View testID="gallery-kit-conn-dot" className="mx-4 mt-3 flex-row gap-4">
          {CONN_STATUSES.map((status) => (
            <ConnDot key={status} testID={`gallery-kit-conn-dot-${status}`} status={status} />
          ))}
        </View>

        <SectionHeader label="Spin" />
        <View testID="gallery-kit-spin" className="mx-4">
          <Spin testID="gallery-kit-spin-icon" />
        </View>

        <SectionHeader label="Code boxes" />
        <View testID="gallery-kit-code-boxes" className="mx-4">
          <CodeBoxes chars={['1', '2', '3']} focus={3} />
        </View>

        <SectionHeader label="Menu" />
        <View testID="gallery-kit-menu" className="mx-4">
          <Btn testID="gallery-kit-menu-trigger" kind="secondary" onPress={() => setMenuOpen(true)}>
            Open menu
          </Btn>
          <Menu
            testID="gallery-kit-menu-modal"
            visible={menuOpen}
            onClose={() => setMenuOpen(false)}
            rows={[
              { label: 'Rename', onPress: () => {} },
              { label: 'Archive', onPress: () => {} },
              { label: 'Delete', danger: true, onPress: () => {} },
            ]}
          />
        </View>

        <SectionHeader label="Sheet" />
        <View testID="gallery-kit-sheet" className="mx-4">
          <Btn testID="gallery-kit-sheet-trigger" kind="secondary" onPress={() => setSheetOpen(true)}>
            Open sheet
          </Btn>
        </View>

        <View className="h-24" />
      </ScrollView>

      {sheetOpen ? (
        <Sheet testID="gallery-kit-sheet-modal" visible={sheetOpen} onClose={() => setSheetOpen(false)}>
          <SheetTitle testID="gallery-kit-sheet-title" title="Sheet title" onClose={() => setSheetOpen(false)} />
        </Sheet>
      ) : null}

      <View testID="gallery-kit-tab-bar">
        <TabBar
          testID="gallery-kit-tab-bar-inner"
          items={[
            { key: 'home', icon: Home, label: 'Home', focused: tab === 'home', onPress: () => setTab('home') },
            { key: 'chat', icon: MessageSquare, label: 'Chat', focused: tab === 'chat', onPress: () => setTab('chat') },
            {
              key: 'settings',
              icon: SettingsIcon,
              label: 'Settings',
              focused: tab === 'settings',
              onPress: () => setTab('settings'),
            },
          ]}
        />
      </View>
    </View>
  );
}
