'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Flag, Play, Users, Trophy, Medal, Crown, Gauge, Timer, Share2, AtSign,
  Link2, Star, RotateCcw, Home, Check, LogIn, LogOut, KeyRound, ChevronLeft,
  ChevronRight, TriangleAlert, Snowflake, CircleUserRound,
} from 'lucide-react';
import KartGame, { type RaceResult } from '@/components/karting/KartGame';
import { TRACKS, buildTrack, sampleAtS, type TrackId } from '@/lib/karting/tracks';
import { loadScores, saveScore, fmtTime, type Score } from '@/lib/karting/storage';

const RACERS = 8;
const ACCOUNT_KEY = 'karting_account_v1';
const GLASS = 'bg-white/[0.06] border border-white/10 backdrop-blur-xl';

function roomCodeGen() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
}

interface Account { name: string; pin: string }

function loadAccount(): Account | null {
  try {
    const raw = localStorage.getItem(ACCOUNT_KEY);
    return raw ? JSON.parse(raw) as Account : null;
  } catch { return null; }
}

// Static track scheme preview: white outline ribbon on dark navy with one
// parked car at the start — drawn once, no animation (Mini Racer style card).
function LivePreview({ trackId }: { trackId: TrackId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    const track = buildTrack(TRACKS[trackId]);
    const { minX, minY, maxX, maxY } = track.bbox;
    const draw = () => {
      const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#121a33'); bg.addColorStop(1, '#070a16');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      const pad = 90;
      const sc = Math.min(W / (maxX - minX + pad * 2), H / (maxY - minY + pad * 2));
      const mx = (x: number) => (x - minX + pad) * sc;
      const my = (y: number) => (y - minY + pad) * sc;
      const path = () => {
        ctx.beginPath();
        track.samples.forEach((s, i) => { if (i % 2 === 0) { if (i === 0) ctx.moveTo(mx(s.x), my(s.y)); else ctx.lineTo(mx(s.x), my(s.y)); } });
        ctx.closePath();
      };
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const w = TRACKS[trackId].width;
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = (w + 30) * sc; path(); ctx.stroke();
      ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = (w + 8) * sc; path(); ctx.stroke();
      ctx.strokeStyle = '#0d1327'; ctx.lineWidth = (w - 16) * sc; path(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = Math.max(1.3, 2 * sc);
      ctx.setLineDash([10, 14]); path(); ctx.stroke(); ctx.setLineDash([]);
      // start checker line
      const s0 = track.samples[0];
      ctx.save(); ctx.translate(mx(s0.x), my(s0.y)); ctx.rotate(Math.atan2(s0.ty, s0.tx));
      const cell = (w * sc) / 8;
      for (let c = 0; c < 8; c++) for (let r = 0; r < 2; r++) {
        ctx.fillStyle = (c + r) % 2 ? '#f8fafc' : '#111827';
        ctx.fillRect(-cell, -w * sc / 2 + c * cell, cell * 2, cell);
        void r;
      }
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-cell, -w * sc / 2, cell * 2, cell * 8);
      ctx.fillStyle = '#111827';
      for (let c = 0; c < 8; c += 2) ctx.fillRect(-cell, -w * sc / 2 + c * cell, cell * 2, cell);
      ctx.restore();
      // one parked car just past the start line (static)
      const sc0 = sampleAtS(track, track.length * 0.045);
      ctx.save(); ctx.translate(mx(sc0.x), my(sc0.y)); ctx.rotate(Math.atan2(sc0.ty, sc0.tx));
      const L = Math.max(15, 54 * sc), Wd = L * 0.42;
      ctx.fillStyle = '#eceff4';
      for (const [wx, wy] of [[-L * 0.32, -Wd * 0.62], [L * 0.32, -Wd * 0.62], [-L * 0.32, Wd * 0.62], [L * 0.32, Wd * 0.62]] as const) {
        ctx.beginPath(); (ctx as any).roundRect(wx - L * 0.09, wy - Wd * 0.09, L * 0.18, Wd * 0.18, 1.5); ctx.fill();
      }
      ctx.fillStyle = '#e8503f';
      ctx.beginPath(); (ctx as any).roundRect(-L / 2, -Wd / 2, L, Wd, 3); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.8)';
      ctx.beginPath(); (ctx as any).roundRect(-L * 0.08, -Wd * 0.28, L * 0.22, Wd * 0.56, 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-L * 0.02, -1.2, L * 0.3, 2.4);
      ctx.restore();
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [trackId]);
  return <canvas ref={ref} className="w-full h-full block" />;
}

async function makeShareCard(r: RaceResult, link: string): Promise<File | null> {
  try {
    const c = document.createElement('canvas'); c.width = 1080; c.height = 1080;
    const x = c.getContext('2d'); if (!x) return null;
    const g = x.createLinearGradient(0, 0, 1080, 1080);
    g.addColorStop(0, '#ff5a3c'); g.addColorStop(0.55, '#d92c1e'); g.addColorStop(1, '#160b12');
    x.fillStyle = g; x.fillRect(0, 0, 1080, 1080);
    for (let i = 0; i < 27; i++) for (let j = 0; j < 2; j++) {
      x.fillStyle = (i + j) % 2 ? '#111' : '#fff';
      x.fillRect(i * 40, j * 40, 40, 40);
      x.fillRect(i * 40, 1000 + j * 40, 40, 40);
    }
    x.textAlign = 'center'; x.fillStyle = '#fff';
    x.font = '900 42px system-ui, sans-serif';
    try { (x as any).letterSpacing = '14px'; } catch { /* noop */ }
    x.fillText('THREADS GAMES', 540, 165);
    try { (x as any).letterSpacing = '0px'; } catch { /* noop */ }
    x.font = '900 118px system-ui, sans-serif';
    x.fillText('КАРТИНГ', 540, 290);
    x.font = '700 42px system-ui, sans-serif'; x.globalAlpha = 0.85;
    x.fillText('Зимний картодром · снег · день', 540, 360);
    x.globalAlpha = 1;
    x.font = '900 190px system-ui, sans-serif';
    x.fillText(fmtTime(r.timeMs), 540, 540);
    x.font = '900 72px system-ui, sans-serif';
    x.fillText(r.totalRacers > 1 ? (r.place === 1 ? '1 МЕСТО!' : `${r.place} МЕСТО ИЗ ${r.totalRacers}`) : 'ЗАЕЗД НА ВРЕМЯ', 540, 650);
    x.font = '600 42px system-ui, sans-serif'; x.globalAlpha = 0.9;
    x.fillText(`${r.name} · макс. ${r.topSpeedKmh} км/ч`, 540, 730);
    x.globalAlpha = 1;
    x.font = '900 58px system-ui, sans-serif';
    x.fillText('ПОБЕЙ МОЙ РЕЗУЛЬТАТ', 540, 845);
    x.font = '600 36px system-ui, sans-serif';
    x.fillText(link.replace(/^https?:\/\//, ''), 540, 915);
    const blob = await new Promise<Blob | null>(res => c.toBlob(res, 'image/png'));
    return blob ? new File([blob], 'karting-result.png', { type: 'image/png' }) : null;
  } catch { return null; }
}

export default function KartingPage() {
  const [screen, setScreen] = useState<'menu' | 'race' | 'finish'>('menu');
  const trackId: TrackId = 'snow';
  const [raceMode, setRaceMode] = useState<'online' | 'timetrial'>('online');
  const [room, setRoom] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [raceKey, setRaceKey] = useState(0);
  const [result, setResult] = useState<RaceResult | null>(null);
  const [scores, setScores] = useState<Score[]>([]);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  // account: nickname + PIN, cached on the device
  const [account, setAccount] = useState<Account | null>(null);
  const [nickInput, setNickInput] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    try {
      const saved = loadAccount();
      if (saved) { setAccount(saved); setNickInput(saved.name); }
      const params = new URLSearchParams(location.search);
      const tn = params.get('name');
      if (tn && !saved) setNickInput(tn.slice(0, 16));
      const r = params.get('room');
      if (r) { setRoom(r.toUpperCase()); setRaceMode('online'); setScreen('race'); }
    } catch { /* noop */ }
  }, []);

  useEffect(() => { setScores(loadScores(trackId)); }, [screen, trackId]);

  const playerName = account?.name || nickInput.trim() || 'Игрок';
  const recordMs = scores[0]?.timeMs ?? 0;
  const challengeLink = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/?room=${roomCodeGen()}&track=${result?.trackId ?? trackId}`;
  }, [screen, result, trackId]);

  const start = (roomCode: string | null, mode: 'online' | 'timetrial' = 'online') => {
    setRoom(roomCode);
    setRaceMode(mode);
    setResult(null); setSaved(false);
    setScreen('race');
    setRaceKey(k => k + 1);
  };

  const handleAuth = () => {
    const name = nickInput.trim();
    const pin = pinInput.trim();
    setAuthError('');
    if (name.length < 2) { setAuthError('Введи никнейм — минимум 2 символа.'); return; }
    if (!/^\d{4,6}$/.test(pin)) { setAuthError('PIN — 4–6 цифр. Придумай свой код доступа.'); return; }
    const existing = loadAccount();
    if (existing && existing.name === name && existing.pin !== pin) {
      setAuthError(`Неверный PIN для никнейма «${name}».`);
      return;
    }
    const acc = { name, pin };
    try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(acc)); } catch { /* noop */ }
    setAccount(acc);
  };

  const logout = () => {
    try { localStorage.removeItem(ACCOUNT_KEY); } catch { /* noop */ }
    setAccount(null); setPinInput(''); setNickInput('');
  };

  const handleFinish = (r: RaceResult) => { setResult(r); setScreen('finish'); };

  const shareText = result
    ? result.totalRacers > 1
      ? `Threads Games · Картинг. Мой результат: ${fmtTime(result.timeMs)} — ${result.place} место из ${result.totalRacers} (макс. ${result.topSpeedKmh} км/ч). Побей его — гонка в 1 клик, без регистрации:`
      : `Threads Games · Картинг. Мой результат на время (${TRACKS[result.trackId].name}): ${fmtTime(result.timeMs)} (макс. ${result.topSpeedKmh} км/ч). Побей его — гонка в 1 клик, без регистрации:`
    : '';

  const shareThreads = async () => {
    if (!result) return;
    const file = await makeShareCard(result, challengeLink);
    const nav = navigator as any;
    if (file && nav.canShare?.({ files: [file] })) {
      try { await nav.share({ files: [file], text: shareText, title: 'Мой результат в картинге' }); return; } catch { /* fallthrough */ }
    }
    window.open(`https://www.threads.net/intent/post?text=${encodeURIComponent(shareText + '\n' + challengeLink)}`, '_blank');
  };

  const shareNative = async () => {
    if (!result) return;
    const file = await makeShareCard(result, challengeLink);
    const nav = navigator as any;
    if (file && nav.canShare?.({ files: [file] })) {
      try { await nav.share({ files: [file], text: shareText, title: 'Мой результат в картинге' }); return; } catch { /* fallthrough */ }
    }
    if (nav.share) { try { await nav.share({ text: shareText + '\n' + challengeLink, title: 'Картинг' }); return; } catch { /* fallthrough */ } }
    await copyLink();
  };

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(challengeLink); } catch { /* noop */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  if (screen === 'race' && result === null) {
    return (
      <KartGame
        key={`${raceKey}-${room}-${trackId}-${raceMode}`}
        trackId={trackId} mode={raceMode} playerName={playerName} racerCount={raceMode === 'timetrial' ? 1 : RACERS} roomCode={raceMode === 'timetrial' ? null : room}
        onFinish={handleFinish}
        onExit={() => { setScreen('menu'); setRoom(null); }}
      />
    );
  }

  return (
    <main className="fixed inset-0 z-[100] overflow-y-auto bg-[#0a0f1c] text-white">
      <div className="pointer-events-none absolute -top-32 -left-24 w-80 h-80 rounded-full bg-rose-600/20 blur-[100px]" />
      <div className="pointer-events-none absolute top-72 -right-32 w-80 h-80 rounded-full bg-red-700/10 blur-[110px]" />
      <div className="relative max-w-md mx-auto px-4 pt-[calc(env(safe-area-inset-top)+18px)] pb-14">
        {/* header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="tg-eyebrow">Threads Games</div>
            <h1 className="tg-title text-[44px] mt-2.5">Картинг</h1>
            <p className="text-[10px] uppercase tracking-[0.28em] text-white/40 font-bold mt-2.5">Зимний картодром · 3 круга · снег</p>
          </div>
          <div className="text-right shrink-0 pt-0.5">
            <div className="text-[21px] font-black italic uppercase leading-none text-red-400">Лёд</div>
            <div className="flex gap-1 justify-end mt-2">
              {[1, 2, 3, 4, 5].map(i => <span key={i} className={`h-[5px] w-[16px] -skew-x-[24deg] rounded-[2px] ${i <= 3 ? 'bg-red-400' : 'bg-white/20'}`} />)}
            </div>
          </div>
        </div>
        {account && (
          <div className="flex items-center justify-end gap-1.5 mt-3">
            <span className="flex items-center gap-1.5 text-[12px] font-bold text-rose-200 bg-rose-500/15 border border-rose-400/25 rounded-full pl-2.5 pr-2 py-1.5">
              <CircleUserRound size={14} strokeWidth={2.4} />{account.name}
            </span>
            <button onClick={logout} aria-label="Выйти" className="w-8 h-8 rounded-full bg-white/[0.07] border border-white/10 flex items-center justify-center text-white/60 active:scale-95">
              <LogOut size={14} strokeWidth={2.4} />
            </button>
          </div>
        )}

        {/* static track scheme */}
        <div className="relative mt-5 rounded-[28px] overflow-hidden border border-white/10 bg-[#0b1120] h-[238px] shadow-[inset_0_0_70px_rgba(0,0,0,0.55)]">
          <LivePreview key={trackId} trackId={trackId} />
          <div className="absolute bottom-3 left-4 text-[10px] font-black uppercase tracking-[0.24em] text-white/45">Схема трассы</div>
          <div className="absolute bottom-3 right-4 text-[10px] font-bold uppercase tracking-[0.18em] text-white/45">Снег · день</div>
        </div>

        <div className="flex items-end justify-between mt-5 px-1">
          <div>
            <div className="text-[10px] font-black uppercase tracking-[0.28em] text-white/40">Рекорд трассы</div>
            <div className="text-[42px] font-black italic tabular-nums leading-none mt-1.5">{fmtTime(recordMs)}</div>
          </div>
          <div className="text-right text-[11px] font-bold uppercase tracking-[0.18em] text-white/35 leading-relaxed pb-1">3 круга<br />{playerName}</div>
        </div>

        {/* quick hints */}
        <p className="mt-3.5 text-center text-[11px] font-semibold text-white/35">слева — налево · справа — направо · вне трассы &gt; 4 с — сход</p>

        {/* START — always one tap away */}
        <button
          onClick={() => start(roomCodeGen(), 'online')}
          className="mt-4 w-full h-16 rounded-[20px] bg-[#e8503f] font-black italic uppercase shadow-[0_14px_36px_rgba(232,80,63,0.35)] active:scale-[0.98] transition flex flex-col items-center justify-center leading-tight"
        >
          <span className="text-[19px] tracking-wide">Гонка онлайн</span>
          <span className="text-[11px] font-semibold normal-case not-italic tracking-normal text-white/70">с друзьями по коду · до 8 гонщиков</span>
        </button>

        <div className="grid grid-cols-2 gap-2 mt-2.5">
          <button onClick={() => start(null, 'timetrial')} className={`h-11 rounded-2xl ${GLASS} font-bold text-[13px] active:scale-[0.98] flex items-center justify-center gap-2`}>
            <Timer size={16} strokeWidth={2.3} className="text-rose-400" /><span className="italic uppercase tracking-wide">На время</span>
          </button>
          <div className={`flex gap-1.5 p-1.5 rounded-2xl ${GLASS}`}>
            <input
              value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase().slice(0, 6))}
              placeholder="Код" className="flex-1 min-w-0 h-full bg-transparent px-2 font-black uppercase tracking-widest text-center outline-none placeholder:text-white/30 placeholder:font-semibold placeholder:tracking-normal text-sm"
            />
            <button
              onClick={() => joinCode.trim().length >= 4 && start(joinCode.trim(), 'online')}
              className="h-[34px] px-3 rounded-xl bg-white text-black font-black text-[13px] flex items-center gap-1.5 active:scale-[0.96]"
            ><LogIn size={15} strokeWidth={2.6} />Войти</button>
          </div>
        </div>

        {/* account: nickname + PIN, cached on device */}
        {!account && (
          <div className={`${GLASS} rounded-[22px] p-4 mt-4`}>
            <div className="flex items-center gap-2 font-black italic uppercase tracking-wide text-[14px]">
              <KeyRound size={16} strokeWidth={2.4} className="text-rose-400" />Никнейм и PIN-код
            </div>
            <p className="text-[12px] text-white/45 font-medium mt-1 leading-snug">Придумай короткий PIN вместо пароля — при следующем запуске ты уже будешь авторизован на этом устройстве.</p>
            <div className="grid grid-cols-[1fr_110px] gap-2 mt-3">
              <input
                value={nickInput} onChange={e => { setNickInput(e.target.value.slice(0, 16)); setAuthError(''); }}
                placeholder="Твой никнейм" autoCapitalize="off" autoCorrect="off"
                className="h-12 rounded-2xl bg-black/30 border border-white/10 px-4 font-bold outline-none focus:ring-2 ring-rose-500/70 placeholder:text-white/30 min-w-0"
              />
              <input
                value={pinInput} onChange={e => { setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6)); setAuthError(''); }}
                placeholder="PIN" type="password" inputMode="numeric" maxLength={6}
                className="h-12 rounded-2xl bg-black/30 border border-white/10 px-3 font-black tracking-[0.3em] text-center outline-none focus:ring-2 ring-rose-500/70 placeholder:text-white/30 placeholder:tracking-normal"
              />
            </div>
            {authError && <div className="text-[12px] font-semibold text-rose-300 mt-2">{authError}</div>}
            <button onClick={handleAuth} className="mt-3 w-full h-12 rounded-2xl bg-white text-black font-black active:scale-[0.98] flex items-center justify-center gap-2">
              <LogIn size={17} strokeWidth={2.6} />Войти или создать аккаунт
            </button>
          </div>
        )}

        {/* rating */}
        <div className="flex items-center gap-2 mt-7 mb-2.5">
          <Trophy size={18} strokeWidth={2.3} className="text-red-400" />
          <h2 className="font-black italic uppercase tracking-wide text-[15px]">Рейтинг времени</h2>
        </div>
        <div className={`${GLASS} rounded-[22px] overflow-hidden`}>
          {scores.map((s, i) => (
            <div key={i} className={`flex items-center gap-3 px-4 py-3 ${i > 0 ? 'border-t border-white/[0.06]' : ''} ${s.mine && (!account || s.name === account.name) ? 'bg-rose-500/10' : ''}`}>
              <span className="w-7 flex justify-center shrink-0">
                {i === 0 ? <Crown size={17} strokeWidth={2.3} className="text-red-400" />
                  : i === 1 ? <Medal size={16} strokeWidth={2.3} className="text-slate-300" />
                  : i === 2 ? <Medal size={16} strokeWidth={2.3} className="text-amber-600" />
                  : <span className="font-black text-white/50 text-sm">{i + 1}</span>}
              </span>
              <span className="flex-1 truncate font-semibold text-white/85 flex items-center gap-2">
                {s.name}
                {s.mine && <span className="text-[10px] font-black uppercase tracking-wide text-rose-300 bg-rose-500/15 border border-rose-400/30 rounded-full px-2 py-0.5">Вы</span>}
              </span>
              <span className="tabular-nums font-black text-white/90">{fmtTime(s.timeMs)}</span>
            </div>
          ))}
          {scores.length === 0 && <div className="px-4 py-5 text-white/45 text-sm font-medium">Пока пусто — стань первым.</div>}
        </div>
        <div className="mt-12 text-center">
          <div className="tg-eyebrow opacity-50">Threads Games</div>
          <p className="text-[10px] uppercase tracking-[0.24em] text-white/30 font-bold mt-2">серия мини-игр · картинг</p>
        </div>
      </div>

      {/* finish overlay */}
      {screen === 'finish' && result && (
        <div className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-[#121319]/95 border border-white/10 rounded-[28px] p-6 shadow-2xl my-auto backdrop-blur-xl">
            <div className="flex flex-col items-center text-center">
              <div className="tg-eyebrow text-[10px] mb-4">Threads Games · Картинг</div>
              <div className={`w-[72px] h-[72px] rounded-[22px] flex items-center justify-center shadow-xl ${result.dnf ? 'bg-red-600/20 border border-red-500/40 text-red-400' : 'bg-gradient-to-br from-[#ff5a3c] to-[#d92c1e] text-white'}`}>
                {result.dnf ? <Flag size={34} strokeWidth={2.2} /> : result.place === 1 ? <Trophy size={34} strokeWidth={2.2} /> : <Flag size={34} strokeWidth={2.2} />}
              </div>
              <div className="text-[42px] font-black tabular-nums leading-none mt-4 tracking-tight">{result.dnf ? 'СХОД' : fmtTime(result.timeMs)}</div>
              <div className="text-white/60 font-semibold mt-2 text-sm">
                {result.dnf ? 'Автомат остановил гонку: больше 4 секунд за пределами трассы' : result.totalRacers > 1 ? `${result.place} место из ${result.totalRacers} · ${TRACKS[result.trackId].name}` : `Заезд на время · ${TRACKS[result.trackId].name}`}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 mt-5">
              <div className={`${GLASS} rounded-2xl px-3 py-3 text-center`}>
                <div className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wider text-white/40 font-bold"><Trophy size={11} strokeWidth={2.6} />Место</div>
                <div className="font-black text-lg mt-0.5 tabular-nums">{result.dnf || result.totalRacers === 1 ? '—' : result.place}</div>
              </div>
              <div className={`${GLASS} rounded-2xl px-3 py-3 text-center`}>
                <div className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wider text-white/40 font-bold"><Timer size={11} strokeWidth={2.6} />Время</div>
                <div className="font-black text-lg mt-0.5 tabular-nums">{fmtTime(result.timeMs)}</div>
              </div>
              <div className={`${GLASS} rounded-2xl px-3 py-3 text-center`}>
                <div className="flex items-center justify-center gap-1 text-[10px] uppercase tracking-wider text-white/40 font-bold"><Gauge size={11} strokeWidth={2.6} />Макс.</div>
                <div className="font-black text-lg mt-0.5 tabular-nums">{result.topSpeedKmh}<span className="text-[11px] text-white/40 font-bold"> км/ч</span></div>
              </div>
            </div>

            {!result.dnf && <>
              <button onClick={shareThreads} className="mt-5 w-full h-14 rounded-2xl bg-gradient-to-r from-[#ff5a3c] to-[#d92c1e] font-black text-[15px] active:scale-[0.98] transition flex items-center justify-center gap-2.5 shadow-[0_12px_32px_rgba(255,45,85,0.3)]">
                <AtSign size={20} strokeWidth={2.5} />Поделиться в Threads
              </button>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <button onClick={shareNative} className={`h-11 rounded-xl ${GLASS} font-bold text-sm active:scale-[0.98] flex items-center justify-center gap-2`}>
                  <Share2 size={16} strokeWidth={2.3} />Поделиться
                </button>
                <button onClick={copyLink} className={`h-11 rounded-xl ${GLASS} font-bold text-sm active:scale-[0.98] flex items-center justify-center gap-2`}>
                  {copied ? <><Check size={16} strokeWidth={2.8} className="text-red-300" />Скопировано</> : <><Link2 size={16} strokeWidth={2.3} />Копировать вызов</>}
                </button>
              </div>
              <p className="text-[11px] text-white/35 text-center mt-2 font-medium">Друг перейдёт по ссылке и сразу выйдет на старт против твоего времени</p>

              {!saved ? (
                <button
                  onClick={() => { setScores(saveScore({ name: result.name, track: result.trackId, timeMs: result.timeMs, laps: TRACKS[result.trackId].laps })); setSaved(true); }}
                  className="mt-4 w-full h-12 rounded-2xl bg-white text-black font-black active:scale-[0.98] flex items-center justify-center gap-2"
                ><Star size={17} strokeWidth={2.5} />Сохранить результат в рейтинг</button>
              ) : (
                <div className="mt-4 bg-white/[0.05] border border-white/10 rounded-2xl p-3.5 max-h-44 overflow-y-auto">
                  <div className="flex items-center gap-1.5 text-[10px] font-black text-white/40 uppercase tracking-[0.16em] mb-1.5">
                    <Trophy size={12} strokeWidth={2.6} className="text-red-400" />Рейтинг времени
                  </div>
                  {scores.map((s, i) => (
                    <div key={i} className={`flex justify-between text-sm py-1 ${s.mine ? 'text-rose-300 font-bold' : 'text-white/65'}`}>
                      <span>{i + 1}. {s.name}</span><span className="tabular-nums">{fmtTime(s.timeMs)}</span>
                    </div>
                  ))}
                </div>
              )}
            </>}

            <div className="grid grid-cols-2 gap-2 mt-4">
              <button onClick={() => start(room, result.mode ?? raceMode)} className="h-12 rounded-2xl bg-gradient-to-r from-[#ff5a3c] to-[#d92c1e] font-black active:scale-[0.98] flex items-center justify-center gap-2">
                <RotateCcw size={17} strokeWidth={2.6} />Ещё раз
              </button>
              <button onClick={() => { setScreen('menu'); setRoom(null); }} className={`h-12 rounded-2xl ${GLASS} font-bold active:scale-[0.98] flex items-center justify-center gap-2`}>
                <Home size={17} strokeWidth={2.4} />В меню
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
