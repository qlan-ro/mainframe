import { AcpHistory as CoreHistory } from '@qlan-ro/mainframe-client-core/controller/acp-history';
import { useUiPrefs, usesMountedTranscript } from '@/store/ui-prefs';
import { noteScrollTrace } from '../thread/scroll-trace-events';

export type {
  DetachedHistory,
  HistoryLoadState,
  HistoryWindowHost,
} from '@qlan-ro/mainframe-client-core/controller/acp-history';

export class AcpHistory extends CoreHistory {
  constructor(host: ConstructorParameters<typeof CoreHistory>[0]) {
    super(
      host,
      {
        historyTurns: () => useUiPrefs.getState().historyTurns,
        usesMountedTranscript: () => usesMountedTranscript(useUiPrefs.getState()),
      },
      noteScrollTrace,
    );
  }
}
