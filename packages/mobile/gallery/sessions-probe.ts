export const sessionsBenchEnabled = process.env.EXPO_PUBLIC_SESSIONS_BENCH === '1';

export const sessionsProbe: { layout?: () => void; commit?: () => void } = {};
