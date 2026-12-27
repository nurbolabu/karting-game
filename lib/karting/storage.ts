import type { TrackId } from './tracks';

export interface Score {
  name: string;
  track: TrackId;
  timeMs: number;
  place: number;
  laps: number;
  date: string;
  mine: boolean;
}

const KEY = 'karting_scores_v1';

// Rival (bot) benchmark times per track so the table feels alive offline.
// They get replaced by real online results as the game spreads.
const SEED: Record<TrackId, number[]> = {
  snow: [71800, 75600, 79800, 84500, 89600],
  serpentine: [74500, 78200, 82100, 86800, 91500],
  ring: [54500, 57800, 61200, 64900, 68800],
};
const SEED_NAMES = ['Мия', 'Тимур', 'Дана', 'Артём', 'Макс'];

export function loadScores(track: TrackId): Score[] {
  const seeded: Score[] = SEED[track].map((t, i) => ({
    name: SEED_NAMES[i], track, timeMs: t, place: i + 1, laps: 0, date: '', mine: false,
  }));
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return seeded;
    const mine: Score[] = (JSON.parse(raw) as Score[]).filter(s => s.track === track);
    const all = [...mine, ...seeded].sort((a, b) => a.timeMs - b.timeMs);
    all.forEach((s, i) => (s.place = i + 1));
    return all.slice(0, 10);
  } catch { return seeded; }
}

export function saveScore(s: Omit<Score, 'place' | 'date' | 'mine'>): Score[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr: Score[] = raw ? JSON.parse(raw) : [];
    arr.push({ ...s, place: 0, date: new Date().toISOString(), mine: true });
    localStorage.setItem(KEY, JSON.stringify(arr.slice(-200)));
  } catch { /* private mode */ }
  return loadScores(s.track);
}

export function bestTime(track: TrackId): number | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const arr: Score[] = JSON.parse(raw);
    const mine = arr.filter(s => s.track === track);
    return mine.length ? Math.min(...mine.map(s => s.timeMs)) : null;
  } catch { return null; }
}

export function fmtTime(ms: number): string {
  if (!ms || !isFinite(ms)) return '--:--.-';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const t = Math.floor((ms % 1000) / 100);
  return `${m}:${String(s).padStart(2, '0')}.${t}`;
}
