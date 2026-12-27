'use client';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  buildTrack, makeDecorations, nearestSample, sampleAtS, TRACKS,
  RACER_NAMES, RACER_COLORS, LAT_ACCEL_MAX, type BuiltTrack, type TrackId, type DecoRect,
} from '@/lib/karting/tracks';
import { supabase } from '@/lib/supabase';
import {
  Volume2, VolumeX, ChevronLeft, ChevronRight, Gauge, Timer, Trophy, Flag,
  TriangleAlert, Undo2, Hand, Play, Link2, Users, LogOut, Check,
} from 'lucide-react';
import * as THREE from 'three';
import { buildTrackScene, createKartMesh, type KartMesh } from '@/lib/karting/scene3d';

export interface RaceResult {
  dnf?: boolean;
  mode?: 'online' | 'timetrial';
  timeMs: number;
  place: number;
  totalRacers: number;
  topSpeedKmh: number;
  trackId: TrackId;
  name: string;
}

interface Kart {
  id: string; name: string; color: string;
  kind: 'player' | 'ai' | 'remote';
  x: number; y: number; vx: number; vy: number; angle: number;
  steer: number; drifting: boolean; onRoad: boolean; braking: boolean; angVel: number;
  idx: number; total: number; lateral: number; prevS: number;
  startTotal: number; finished: boolean; finishTime: number;
  // AI
  skill: number; targetSpeed: number; latOffset: number; phase: number; tau: number; surfOff: boolean;
  // remote smoothing
  tx: number; ty: number; tAngle: number;
  topKmh: number;
}

interface Props {
  trackId: TrackId;
  mode: 'online' | 'timetrial';
  playerName: string;
  racerCount: number;
  roomCode: string | null;
  onFinish: (r: RaceResult) => void;
  onExit: () => void;
}

const MAX_SPEED = 560;
const BRAKE_DECEL = 520; // must match the speed planner below
const OFF_TRACK_LIMIT = 4.0; // seconds off-track => race over for the player
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const fmt = (ms: number) => {
  if (!ms) return '0:00.0';
  const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), t = Math.floor((ms % 1000) / 100);
  return `${m}:${String(s).padStart(2, '0')}.${t}`;
};

export default function KartGame({ trackId, mode, playerName, racerCount, roomCode, onFinish, onExit }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const threeRef = useRef<{ renderer: THREE.WebGLRenderer; camera: THREE.OrthographicCamera; scene: THREE.Scene | null; builtFor: string } | null>(null);
  const kartMeshesRef = useRef(new Map<string, KartMesh>());
  const skidPoolRef = useRef<THREE.Mesh[]>([]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<'lobby' | 'countdown' | 'racing' | 'finished'>(roomCode ? 'lobby' : 'countdown');
  const [count, setCount] = useState(3);
  const [hud, setHud] = useState({ pos: 1, lap: 1, laps: TRACKS[trackId].laps, time: 0, kmh: 0, off: false, wrong: false, racers: racerCount, braking: false, offSecs: 0 });
  const [humans, setHumans] = useState<string[]>([playerName]);
  const [leftOn, setLeftOn] = useState(false);
  const [rightOn, setRightOn] = useState(false);
  const [muted, setMuted] = useState(false);

  const myId = useRef(Math.random().toString(36).slice(2, 10));
  const trackRef = useRef<BuiltTrack | null>(null);
  const kartsRef = useRef<Kart[]>([]);
  const playerRef = useRef<Kart | null>(null);
  const inputRef = useRef({ left: false, right: false, keys: new Set<string>() });
  const phaseRef = useRef(phase);
  const startAtRef = useRef<number>(0); // wall clock when GO
  const raceStartRef = useRef<number>(0);
  const camRef = useRef({ x: 0, y: 0, init: false });
  const marksRef = useRef<{ x: number; y: number; a: number; ang: number }[]>([]);
  const dustRef = useRef<{ x: number; y: number; vx: number; vy: number; life: number }[]>([]);
  const decoRef = useRef<DecoRect[]>([]);
  const roadPathRef = useRef<Path2D | null>(null);
  const curbIdxRef = useRef<number[]>([]);
  const audioRef = useRef<{ ctx: AudioContext; osc: OscillatorNode; gain: GainNode } | null>(null);
  const mutedRef = useRef(false);
  const finishedRef = useRef(false);
  const topSpeedRef = useRef(0);
  const channelRef = useRef<any>(null);
  const remoteMapRef = useRef(new Map<string, Kart>());
  const humansRef = useRef(new Map<string, { name: string; color: string }>());
  const wrongRef = useRef(false);
  const prevTotalRef = useRef(0);
  const wrongTimerRef = useRef(0);
  const offTimerRef = useRef(0);
  const shakeRef = useRef(0);
  const lastHitRef = useRef(0);
  const dnfRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const hudTimer = useRef(0);

  // ---------- audio ----------
  const ensureAudio = useCallback(() => {
    try {
      if (!audioRef.current) {
        const ctx = new AudioContext();
        const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 70;
        const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 900;
        const gain = ctx.createGain(); gain.gain.value = 0.0;
        osc.connect(filt); filt.connect(gain); gain.connect(ctx.destination); osc.start();
        audioRef.current = { ctx, osc, gain };
      }
      if (audioRef.current.ctx.state === 'suspended') audioRef.current.ctx.resume();
    } catch { /* noop */ }
  }, []);

  const beep = useCallback((freq: number, dur = 0.15, vol = 0.12) => {
    try {
      const a = audioRef.current; if (!a || mutedRef.current) return;
      const o = a.ctx.createOscillator(), g = a.ctx.createGain();
      o.type = 'square'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, a.ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, a.ctx.currentTime + dur);
      o.connect(g); g.connect(a.ctx.destination); o.start(); o.stop(a.ctx.currentTime + dur);
    } catch { /* noop */ }
  }, []);

  // ---------- build track & grid ----------
  const buildGrid = useCallback((track: BuiltTrack, extraHumans: Map<string, { name: string; color: string }>) => {
    const total = mode === 'timetrial' ? 1 : Math.max(2, Math.min(8, racerCount));
    const gridPos = (i: number) => {
      const row = Math.floor(i / 2), col = i % 2;
      const s = -40 - row * 78;
      const c = sampleAtS(track, Math.max(0, s));
      const behind = s < 0 ? -s : 0;
      const lat = col === 0 ? -track.def.width * 0.27 : track.def.width * 0.27;
      return {
        x: c.x - c.tx * behind + c.nx * lat,
        y: c.y - c.ty * behind + c.ny * lat,
        angle: Math.atan2(c.ty, c.tx),
      };
    };
    const karts: Kart[] = [];
    const mk = (partial: Partial<Kart> & { id: string; name: string; color: string; kind: Kart['kind'] }, i: number): Kart => {
      const g = gridPos(i);
      const near = nearestSample(track, g.x, g.y, 0);
      return {
        x: g.x, y: g.y, vx: 0, vy: 0, angle: g.angle, steer: 0, drifting: false, onRoad: true, braking: false, angVel: 0,
        idx: near.idx, total: track.samples[near.idx].s, lateral: near.lateral, prevS: track.samples[near.idx].s,
        startTotal: track.samples[near.idx].s, finished: false, finishTime: 0,
        skill: 1, targetSpeed: MAX_SPEED, latOffset: 0, phase: Math.random() * 10, tau: 300, surfOff: false,
        tx: g.x, ty: g.y, tAngle: g.angle, topKmh: 0, ...partial,
      };
    };
    // player on pole (slot 0, front-left) — with the white marker arrow
    karts.push(mk({ id: myId.current, name: playerName || 'Вы', color: '#ff2d55', kind: 'player' }, 0));
    const humansArr = [...extraHumans.entries()].filter(([id]) => id !== myId.current);
    let slot = 0;
    let aiN = 0;
    const namePool = [...RACER_NAMES].sort(() => Math.random() - 0.5);
    const order = [1, 2, 3, 4, 5, 6, 7];
    for (const idx of order) {
      if (karts.length >= total && humansArr.length === 0) break;
      const human = humansArr.shift();
      if (human) {
        karts.push(mk({ id: human[0], name: human[1].name, color: human[1].color, kind: 'remote' }, idx));
      } else if (karts.length < total) {
        karts.push(mk({
          id: 'ai' + idx + '_' + Math.random().toString(36).slice(2, 6),
          name: namePool[aiN++ % namePool.length],
          color: RACER_COLORS[idx % RACER_COLORS.length], kind: 'ai',
          skill: 1,
          latOffset: (Math.random() - 0.5) * 56,
          tau: 210 + Math.random() * 180,
        }, idx));
      }
      slot = idx;
      void slot;
    }
    // fix city start totals: samples near 0 fine
    kartsRef.current = karts;
    remoteMapRef.current = new Map(karts.filter(k => k.kind === 'remote').map(k => [k.id, k]));
    playerRef.current = karts.find(k => k.kind === 'player') || null;
    if (playerRef.current) {
      camRef.current = { x: playerRef.current.x, y: playerRef.current.y, init: false };
      prevTotalRef.current = playerRef.current.total;
    }
  }, [playerName, racerCount, mode]);

  useEffect(() => {
    const def = TRACKS[trackId];
    const track = buildTrack(def);
    trackRef.current = track;
    decoRef.current = makeDecorations(track);
    // road path
    const path = new Path2D();
    track.samples.forEach((s, i) => { if (i === 0) path.moveTo(s.x, s.y); else path.lineTo(s.x, s.y); });
    if (def.closed) path.closePath();
    roadPathRef.current = path;
    // curb segments where corner is tight
    const curbs: number[] = [];
    for (let i = 0; i < track.samples.length; i += 4) {
      if (track.samples[i].cornerSpeed < 440) curbs.push(i);
    }
    curbIdxRef.current = curbs;
    buildGrid(track, new Map());
    finishedRef.current = false;
    marksRef.current = []; dustRef.current = [];
    if (!roomCode) {
      startAtRef.current = performance.now() + 3300; // 3-2-1-GO
      setPhase('countdown'); phaseRef.current = 'countdown';
    }
  }, [trackId, roomCode, buildGrid]);

  // ---------- Supabase room (realtime broadcast + presence, no tables needed) ----------
  useEffect(() => {
    if (!roomCode) return;
    const channel = supabase.channel(`karting-${roomCode}`, { config: { presence: { key: myId.current } } });
    channelRef.current = channel;
    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState() as Record<string, { name?: string; color?: string }[]>;
        const names = Object.values(state).flat().map(p => p.name).filter(Boolean) as string[];
        setHumans(names.length ? names : [playerName]);
        const map = new Map<string, { name: string; color: string }>();
        for (const [cid, arr] of Object.entries(state)) {
          const p0 = arr[0];
          if (p0?.name && cid !== myId.current) map.set(cid, { name: p0.name, color: p0.color || '#888888' });
        }
        humansRef.current = map;
      })
      .on('broadcast', { event: 'state' }, ({ payload }: any) => {
        if (!payload || payload.id === myId.current) return;
        const track = trackRef.current; if (!track) return;
        let k = remoteMapRef.current.get(payload.id);
        if (!k) {
          const near = nearestSample(track, payload.x, payload.y, 0);
          k = {
            id: payload.id, name: payload.name || 'Игрок', color: payload.color || '#888',
            kind: 'remote', x: payload.x, y: payload.y, vx: 0, vy: 0, angle: payload.angle || 0,
            steer: 0, drifting: false, onRoad: true, braking: false, angVel: 0, idx: near.idx, total: near.idx ? track.samples[near.idx].s : 0,
            lateral: 0, prevS: track.samples[near.idx].s, startTotal: track.samples[near.idx].s, finished: false, finishTime: 0,
            skill: 1, targetSpeed: MAX_SPEED, latOffset: 0, phase: 0, tau: 300, surfOff: false,
            tx: payload.x, ty: payload.y, tAngle: payload.angle || 0, topKmh: 0,
          };
          kartsRef.current.push(k);
          remoteMapRef.current.set(payload.id, k);
        }
        k.tx = payload.x; k.ty = payload.y; k.tAngle = payload.angle ?? k.tAngle;
        if (typeof payload.vx === 'number') { (k as any).tvx = payload.vx; (k as any).tvy = payload.vy; }
        k.finished = !!payload.finished; if (payload.timeMs) k.finishTime = payload.timeMs;
        k.name = payload.name || k.name; k.color = payload.color || k.color;
      })
      .on('broadcast', { event: 'start' }, ({ payload }: any) => {
        if (payload?.startAt) {
          startAtRef.current = payload.startAt;
          const tr = trackRef.current;
          if (tr && phaseRef.current === 'lobby') buildGrid(tr, humansRef.current);
          setPhase('countdown'); phaseRef.current = 'countdown';
        }
      });
    channel.subscribe(async (status: string) => {
      if (status === 'SUBSCRIBED') {
        await channel.track({ name: playerName || 'Игрок', color: '#ff2d55' });
      }
    });
    return () => { supabase.removeChannel(channel); };
  }, [roomCode, playerName]);

  const startRace = useCallback(() => {
    ensureAudio();
    const tr = trackRef.current;
    if (tr && phaseRef.current === 'lobby') buildGrid(tr, humansRef.current);
    const startAt = Date.now() + 3200;
    startAtRef.current = startAt;
    channelRef.current?.send({ type: 'broadcast', event: 'start', payload: { startAt } });
    setPhase('countdown'); phaseRef.current = 'countdown';
  }, [ensureAudio]);

  // periodic state broadcast
  useEffect(() => {
    if (!roomCode) return;
    const iv = setInterval(() => {
      const p = playerRef.current; if (!p) return;
      channelRef.current?.send({
        type: 'broadcast', event: 'state',
        payload: {
          id: myId.current, name: playerName || 'Игрок', color: '#ff2d55',
          x: p.x, y: p.y, vx: p.vx, vy: p.vy, angle: p.angle, finished: p.finished,
          timeMs: p.finished ? p.finishTime : 0,
        },
      });
    }, 120);
    return () => clearInterval(iv);
  }, [roomCode, playerName, phase]);

  // ---------- input ----------
  useEffect(() => {
    const dn = (e: KeyboardEvent) => { inputRef.current.keys.add(e.key.toLowerCase()); };
    const up = (e: KeyboardEvent) => { inputRef.current.keys.delete(e.key.toLowerCase()); };
    window.addEventListener('keydown', dn); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', dn); window.removeEventListener('keyup', up); };
  }, []);

  const setSide = (side: 'left' | 'right', on: boolean) => {
    inputRef.current[side] = on;
    if (side === 'left') setLeftOn(on); else setRightOn(on);
    if (on) ensureAudio();
  };

  // ---------- physics ----------
  const stepKart = (k: Kart, steerIn: number, targetMax: number, dt: number, track: BuiltTrack) => {
    const cos = Math.cos(k.angle), sin = Math.sin(k.angle);
    let fwd = k.vx * cos + k.vy * sin;
    let lat = -k.vx * sin + k.vy * cos;
    k.steer += (steerIn - k.steer) * Math.min(1, dt * 7);
    const half = track.def.width / 2;
    const onRoad = Math.abs(k.lateral) <= half;
    const shoulder = Math.abs(k.lateral) <= half + 30;
    k.onRoad = onRoad;
    k.surfOff = Math.abs(k.lateral) > half + 30;
    const maxHere = onRoad ? targetMax : shoulder ? targetMax * 0.82 : targetMax * 0.52;
    k.drifting = Math.abs(k.steer) > 0.55 && fwd > 300 * (0.45 + 0.55 * track.def.grip) && onRoad;
    const turnScale = clamp(fwd / 220, 0, 1) * (1 - clamp(fwd / track.def.topSpeed, 0, 1) * 0.27);
    const desiredYaw = k.steer * 3.1 * turnScale * (k.drifting ? 1.32 : 1) * (fwd < 0 ? -1 : 1);
    k.angVel += (desiredYaw - k.angVel) * Math.min(1, dt * (onRoad ? 7 * (0.55 + 0.45 * track.def.grip) : 4.5));
    k.angle += k.angVel * dt;
    const gf = track.def.grip;
    const grip = onRoad ? (k.drifting ? 2.1 : 8.5) * gf : shoulder ? 5 * gf : 3.2 * Math.sqrt(gf);
    lat *= Math.exp(-grip * dt);
    // Braking ONLY through turning: if the lateral acceleration the heading
    // change demands exceeds what the surface can hold, the excess is shed
    // as speed scrub (longer/stronger turn -> more scrub; straight -> none).
    if (fwd > 10) {
      const latDemand = Math.abs(fwd * k.angVel);
      const latLimit = LAT_ACCEL_MAX * (0.35 + 0.65 * gf) * (onRoad ? 1 : 0.55);
      const excess = latDemand > latLimit ? (latDemand - latLimit) / latLimit : 0;
      const mild = Math.abs(k.angVel) * 0.055 + Math.abs(lat) * 0.0006;
      fwd = Math.max(0, fwd - fwd * (excess * 1.9 + mild) * dt);
      k.braking = excess > 0.04;
    }
    k.braking = fwd > maxHere + 8;
    if (fwd < maxHere) fwd += Math.max(20, 350 * (0.55 + 0.45 * track.def.grip) * (1 - fwd / (maxHere * 1.05))) * dt;
    else fwd -= BRAKE_DECEL * (0.45 + 0.55 * track.def.grip) * dt;
    if (!onRoad && !shoulder) fwd -= fwd * 0.5 * dt;
    const nc = Math.cos(k.angle), ns = Math.sin(k.angle);
    k.vx = nc * fwd - ns * lat;
    k.vy = ns * fwd + nc * lat;
    k.x += k.vx * dt; k.y += k.vy * dt;
    // progress along centerline
    const near = nearestSample(track, k.x, k.y, k.idx);
    // widen search if lost (respawn to centerline hint)
    k.idx = near.idx; k.lateral = near.lateral;
    const sNow = track.samples[near.idx].s;
    const prevS = k.prevS;
    let d = sNow - prevS;
    if (track.def.closed) {
      if (d > track.length / 2) d -= track.length;
      if (d < -track.length / 2) d += track.length;
    }
    // No progress while far off-track (prevents infield shortcuts counting laps)
    const wellOff = Math.abs(k.lateral) > half + 60;
    if (!wellOff && Math.abs(d) < 60) k.total += d;
    k.prevS = sNow;
    const kmh = Math.abs(fwd) * 0.32;
    if (kmh > k.topKmh) k.topKmh = kmh;
    if (k.drifting && Math.random() < 0.65) {
      marksRef.current.push({ x: k.x - nc * 10, y: k.y - ns * 10, a: 0.55, ang: k.angle });
      if (marksRef.current.length > 700) marksRef.current.splice(0, 120);
    }
    if (!onRoad && Math.abs(fwd) > 120 && Math.random() < 0.4) {
      dustRef.current.push({ x: k.x, y: k.y, vx: -k.vx * 0.15 + (Math.random() - 0.5) * 40, vy: -k.vy * 0.15 - 20, life: 1 });
    }
  };

  // patch prevS onto Kart type runtime
  // (declared via augmentation below not needed; TS: use (k as any))

  const raceElapsed = () => (phaseRef.current === 'racing' || phaseRef.current === 'finished')
    ? performance.now() - raceStartRef.current : 0;

  const checkFinish = (k: Kart, track: BuiltTrack) => {
    if (k.finished) return;
    const dist = k.total - k.startTotal;
    if (track.def.closed) {
      if (dist >= track.def.laps * track.length) k.finished = true;
    } else if (k.total >= track.length * 0.995) k.finished = true;
    if (k.finished) k.finishTime = raceElapsed();
  };

  const ranking = (karts: Kart[]) => {
    return [...karts].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1; if (b.finished) return 1;
      return b.total - a.total;
    });
  };

  // ---------- Three.js setup ----------
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    mount.appendChild(renderer.domElement);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
    camera.up.set(0, 0, -1);
    threeRef.current = { renderer, camera, scene: null, builtFor: '' };
    return () => {
      mount.removeChild(renderer.domElement);
      renderer.dispose();
      threeRef.current = null;
      kartMeshesRef.current.clear();
      skidPoolRef.current = [];
    };
  }, []);

  const renderFrame = (dt: number) => {
    const t3 = threeRef.current;
    const track = trackRef.current;
    const mount = mountRef.current;
    if (!t3 || !track || !mount) return;
    if (!t3.scene || t3.builtFor !== track.def.id) {
      t3.scene = buildTrackScene(track, decoRef.current);
      t3.builtFor = track.def.id;
      kartMeshesRef.current.clear();
      skidPoolRef.current = [];
    }
    const scene = t3.scene;
    const { renderer, camera } = t3;
    const W = mount.clientWidth, H = mount.clientHeight;
    if (W === 0 || H === 0) return;
    if (renderer.domElement.width !== Math.round(W * renderer.getPixelRatio())) {
      renderer.setSize(W, H, false);
    }
    const viewW = W < H ? 840 : 1240;
    const viewH = (viewW * H) / W;
    const tiltCos = Math.cos(0.42);
    const fh = viewH / tiltCos;
    camera.left = -viewW / 2; camera.right = viewW / 2;
    camera.top = fh / 2; camera.bottom = -fh / 2;
    camera.updateProjectionMatrix();

    const player = playerRef.current;
    const cam = camRef.current;
    if (player) {
      const lookX = player.x + player.vx * 0.16, lookY = player.y + player.vy * 0.16;
      if (!cam.init) { cam.x = lookX; cam.y = lookY; cam.init = true; }
      else { const f = Math.min(1, dt * 5); cam.x += (lookX - cam.x) * f; cam.y += (lookY - cam.y) * f; }
    }
    // fixed orientation: above and slightly south of target, north stays up — NEVER rotates
    const sh = shakeRef.current;
    shakeRef.current = sh < 0.15 ? 0 : sh * Math.exp(-dt * 5.5);
    const shx = sh > 0 ? (Math.random() - 0.5) * 2 * sh : 0;
    const shy = sh > 0 ? (Math.random() - 0.5) * 2 * sh : 0;
    camera.position.set(cam.x + shx, 900, cam.y + 390 + shy);
    camera.lookAt(cam.x, 0, cam.y);
    const sun = scene.children.find(o => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight | undefined;
    if (sun) { sun.position.set(cam.x + 450, 950, cam.y - 280); sun.target.position.set(cam.x, 0, cam.y); }

    // skid mark pool (planes just above asphalt)
    if (skidPoolRef.current.length === 0) {
      const geo = new THREE.PlaneGeometry(12, 5);
      geo.rotateX(-Math.PI / 2);
      for (let i = 0; i < 240; i++) {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x101010, transparent: true, opacity: 0, depthWrite: false }));
        m.position.y = 0.75; m.visible = false; m.renderOrder = 2;
        scene.add(m); skidPoolRef.current.push(m);
      }
    }
    skidPoolRef.current.forEach((m, i) => {
      const mark = marksRef.current[marksRef.current.length - 1 - i];
      if (!mark) { m.visible = false; return; }
      m.visible = true;
      m.position.set(mark.x, 0.75, mark.y);
      m.rotation.y = -mark.ang;
      (m.material as THREE.MeshBasicMaterial).opacity = mark.a * 0.85;
    });

    // karts
    for (const k of kartsRef.current) {
      let mesh = kartMeshesRef.current.get(k.id);
      if (!mesh) {
        mesh = createKartMesh(k.color, k.kind === 'player');
        mesh.group.name = k.id;
        scene.add(mesh.group);
        kartMeshesRef.current.set(k.id, mesh);
      }
      mesh.group.position.set(k.x, 0, k.y);
      mesh.group.rotation.y = -k.angle;
      const spin = (Math.hypot(k.vx, k.vy) * dt) / 7.5;
      for (const w of mesh.wheels) w.rotation.z -= spin;
      for (const ax of mesh.frontAxles) ax.rotation.y = -k.steer * 0.45;
      for (const bm of mesh.brakeMats) bm.emissiveIntensity = k.braking ? 3.4 : 0.25;
      if (mesh.marker) {
        // Start arrow with 'ВЫ': online lobby countdown only, never in timetrial.
        mesh.marker.visible = mode === 'online' && phaseRef.current === 'countdown';
        if (mesh.marker.visible) mesh.marker.position.y = 4 + Math.sin(performance.now() / 280) * 4;
      }
    }

    renderer.render(scene, camera);
    drawMinimap2d(track, kartsRef.current);
  };

  const drawMinimap2d = (track: BuiltTrack, karts: Kart[]) => {
    const cv = minimapRef.current; if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const BW = 150, BH = 108;
    if (cv.width !== BW * dpr) { cv.width = BW * dpr; cv.height = BH * dpr; }
    const ctx = cv.getContext('2d'); if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, BW, BH);
    const { minX, minY, maxX, maxY } = track.bbox;
    const pad = 170;
    const sc = Math.min(BW / (maxX - minX + pad * 2), BH / (maxY - minY + pad * 2));
    const mx = (x: number) => (x - minX + pad) * sc;
    const my = (y: number) => (y - minY + pad) * sc;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); (ctx as any).roundRect(2, 2, BW - 4, BH - 4, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath();
    const step = Math.max(1, Math.floor(track.samples.length / 220));
    for (let i = 0; i < track.samples.length; i += step) {
      const s = track.samples[i];
      if (i === 0) ctx.moveTo(mx(s.x), my(s.y)); else ctx.lineTo(mx(s.x), my(s.y));
    }
    if (track.def.closed) ctx.closePath();
    ctx.stroke();
    for (const k of karts) {
      ctx.fillStyle = k.kind === 'player' ? '#ff2d55' : k.color;
      ctx.beginPath(); ctx.arc(mx(k.x), my(k.y), k.kind === 'player' ? 4.2 : 3, 0, Math.PI * 2); ctx.fill();
    }
  };

  // ---------- main loop ----------
  useEffect(() => {
    let raf = 0; let last = performance.now(); let lastCount = -1;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.033, (now - last) / 1000); last = now;
      const track = trackRef.current;
      if (!track) return;
      const player = playerRef.current;
      const ph = phaseRef.current;
      const elapsed = raceElapsed();

      // countdown handling (startAtRef is wall-clock ms or performance-based for solo)
      if (ph === 'countdown') {
        const remain = startAtRef.current - (roomCode ? Date.now() : now);
        const c = remain > 0 ? Math.ceil(remain / 1000) : 0;
        if (c !== lastCount && c >= 0 && c <= 3) {
          lastCount = c; setCount(c);
          ensureAudio(); beep(c === 0 ? 880 : 440, c === 0 ? 0.35 : 0.15);
        }
        if (remain <= 0) {
          raceStartRef.current = now;
          phaseRef.current = 'racing'; setPhase('racing');
          // reset totals relative
          kartsRef.current.forEach(k => { k.startTotal = k.total; k.prevS = track.samples[k.idx].s; });
        }
      }

      if ((ph === 'racing' || ph === 'finished' || ph === 'countdown') && player) {
        const keys = inputRef.current.keys;
        const keySteer = ((keys.has('arrowright') || keys.has('d') || keys.has('в') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') || keys.has('ф') ? 1 : 0));
        const touchSteer = (inputRef.current.right ? 1 : 0) - (inputRef.current.left ? 1 : 0);
        const playerSteer = ph === 'racing' ? clamp(keySteer || touchSteer, -1, 1) : 0;
        const sub = 2, sdt = dt / sub;
        for (let s = 0; s < (ph === 'countdown' ? 0 : sub); s++) {
          for (const k of kartsRef.current) {
            if (k.kind === 'remote') continue;
            if (k.kind === 'player') {
              const st = ph === 'finished' ? 0 : playerSteer;
              const tgt = ph === 'finished' ? 120 : track.def.topSpeed;
              stepKart(k, st, tgt, sdt, track);
            } else {
              // AI: lookahead on centerline
              const look = 130 + Math.hypot(k.vx, k.vy) * 0.22;
              const aimS = track.samples[k.idx].s + look;
              const aim = sampleAtS(track, aimS);
              const aimLat = clamp(aim.raceOff + k.latOffset, -(track.def.width / 2 - 18), track.def.width / 2 - 18);
              const txp = aim.x + aim.nx * aimLat;
              const typ = aim.y + aim.ny * aimLat;
              let diff = Math.atan2(typ - k.y, txp - k.x) - k.angle;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              const steer = clamp(diff * 2.2, -1, 1);
              k.targetSpeed = track.def.topSpeed;
              stepKart(k, steer, k.targetSpeed, sdt, track);
            }
            checkFinish(k, track);
          }
          // Kart-kart collisions: OBB (56x32) SAT, contact-point impulse with
          // rotation. Off-centre hits spin the kart (angVel) and change its
          // trajectory; equal masses, restitution + tangential scrape friction.
          const ks = kartsRef.current;
          const HL = 28, HW = 16; // half length / half width of the болид
          const INERTIA = (56 * 56 + 32 * 32) / 12; // ~347 (mass = 1)
          for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
            const a = ks[i], b = ks[j];
            const axA = Math.cos(a.angle), ayA = Math.sin(a.angle), bxA = -ayA, byA = axA;
            const axB = Math.cos(b.angle), ayB = Math.sin(b.angle), bxB = -ayB, byB = axB;
            const dx = b.x - a.x, dy = b.y - a.y;
            const axes: [number, number][] = [[axA, ayA], [bxA, byA], [axB, ayB], [bxB, byB]];
            let minOverlap = Infinity; let nx = 1, ny = 0;
            for (const [ux, uy] of axes) {
              const ra = HL * Math.abs(ux * axA + uy * ayA) + HW * Math.abs(ux * bxA + uy * byA);
              const rb = HL * Math.abs(ux * axB + uy * ayB) + HW * Math.abs(ux * bxB + uy * byB);
              const dist = dx * ux + dy * uy;
              const ov = ra + rb - Math.abs(dist);
              if (ov < 0) { minOverlap = -1; break; }
              if (ov < minOverlap) { minOverlap = ov; const s = dist >= 0 ? 1 : -1; nx = ux * s; ny = uy * s; }
            }
            if (minOverlap < 0) continue;
            // contact points (support points toward each other), midpoint
            const supA = (k: Kart, ax: number, ay: number, bx: number, by: number, dirx: number, diry: number) => ({
              x: k.x + ax * Math.sign(dirx * ax + diry * ay) * HL + bx * Math.sign(dirx * bx + diry * by) * HW,
              y: k.y + ay * Math.sign(dirx * ax + diry * ay) * HL + by * Math.sign(dirx * bx + diry * by) * HW,
            });
            const pA = supA(a, axA, ayA, bxA, byA, nx, ny);
            const pB = supA(b, axB, ayB, bxB, byB, -nx, -ny);
            const cxp = (pA.x + pB.x) / 2, cyp = (pA.y + pB.y) / 2;
            const rAx = cxp - a.x, rAy = cyp - a.y, rBx = cxp - b.x, rBy = cyp - b.y;
            const cross = (rx: number, ry: number, fx: number, fy: number) => rx * fy - ry * fx;
            const velAt = (k: Kart, rx: number, ry: number) => ({
              x: k.vx - k.angVel * ry, y: k.vy + k.angVel * rx,
            });
            const vA = velAt(a, rAx, rAy), vB = velAt(b, rBx, rBy);
            const rvx = vB.x - vA.x, rvy = vB.y - vA.y;
            const vn = rvx * nx + rvy * ny;
            const invA = a.kind === 'remote' ? 0 : 1, invB = b.kind === 'remote' ? 0 : 1;
            if (vn < 0 && (invA + invB) > 0) {
              const e = 0.32;
              const rnA = cross(rAx, rAy, nx, ny), rnB = cross(rBx, rBy, nx, ny);
              const denom = invA + invB + (rnA * rnA) / INERTIA + (rnB * rnB) / INERTIA;
              const jimp = -(1 + e) * vn / denom;
              a.vx -= jimp * nx * invA; a.vy -= jimp * ny * invA;
              b.vx += jimp * nx * invB; b.vy += jimp * ny * invB;
              a.angVel -= cross(rAx, rAy, jimp * nx, jimp * ny) / INERTIA * (invA ? 1 : 0);
              b.angVel += cross(rBx, rBy, jimp * nx, jimp * ny) / INERTIA * (invB ? 1 : 0);
              // tangential scrape friction (clamped to 40% of normal impulse)
              const txv = -ny, tyv = nx;
              const vt = rvx * txv + rvy * tyv;
              const rtA = cross(rAx, rAy, txv, tyv), rtB = cross(rBx, rBy, txv, tyv);
              const denomT = invA + invB + (rtA * rtA) / INERTIA + (rtB * rtB) / INERTIA;
              let jt = -vt * 0.4 / denomT;
              jt = clamp(jt, -Math.abs(jimp) * 0.45, Math.abs(jimp) * 0.45);
              a.vx -= jt * txv * invA; a.vy -= jt * tyv * invA;
              b.vx += jt * txv * invB; b.vy += jt * tyv * invB;
              a.angVel -= cross(rAx, rAy, jt * txv, jt * tyv) / INERTIA * (invA ? 1 : 0);
              b.angVel += cross(rBx, rBy, jt * txv, jt * tyv) / INERTIA * (invB ? 1 : 0);
              // player felt it: camera shake + thud
              const impact = -vn;
              if ((a.kind === 'player' || b.kind === 'player') && impact > 45) {
                shakeRef.current = Math.max(shakeRef.current, Math.min(16, impact * 0.045));
                const nowMs = performance.now();
                if (nowMs - lastHitRef.current > 180) { lastHitRef.current = nowMs; beep(78, 0.14, 0.22); }
              }
            }
            // positional separation along the min-overlap axis
            const totInv = invA + invB;
            if (totInv > 0) {
              const push = minOverlap;
              if (invA) { const s = push * (invA / totInv); a.x -= nx * s; a.y -= ny * s; }
              if (invB) { const s = push * (invB / totInv); b.x += nx * s; b.y += ny * s; }
              if (b.kind === 'remote') { b.tx += nx * push; b.ty += ny * push; }
            }
          }
        }
        // remote smoothing
        for (const k of kartsRef.current) {
          if (k.kind !== 'remote') continue;
          k.x += (k.tx - k.x) * Math.min(1, dt * 10);
          k.y += (k.ty - k.y) * Math.min(1, dt * 10);
          let da = k.tAngle - k.angle;
          while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
          k.angle += da * Math.min(1, dt * 10);
          k.vx += (((k as any).tvx ?? 0) - k.vx) * Math.min(1, dt * 8);
          k.vy += (((k as any).tvy ?? 0) - k.vy) * Math.min(1, dt * 8);
          const near = nearestSample(track, k.x, k.y, k.idx);
          k.idx = near.idx; k.lateral = near.lateral;
          const sNow = track.samples[near.idx].s;
          let d = sNow - (k.prevS ?? sNow);
          if (track.def.closed) { if (d > track.length / 2) d -= track.length; if (d < -track.length / 2) d += track.length; }
          k.total += d; k.prevS = sNow;
        }
        // off-track clock: >4s continuously beyond the shoulder ends YOUR race
        if (ph === 'racing' || ph === 'countdown') {
          if (player.surfOff && ph === 'racing') offTimerRef.current += dt;
          else offTimerRef.current = 0;
          if (offTimerRef.current > OFF_TRACK_LIMIT && !player.finished) {
            player.finished = true;
            player.finishTime = raceElapsed();
            dnfRef.current = true;
          }
        }
        // player finish
        if (player.finished && !finishedRef.current && ph === 'racing') {
          finishedRef.current = true;
          phaseRef.current = 'finished'; setPhase('finished');
          beep(880, 0.4, 0.15);
          const place = ranking(kartsRef.current).indexOf(player) + 1;
          topSpeedRef.current = player.topKmh;
          setTimeout(() => onFinishRef.current({
            dnf: dnfRef.current,
            timeMs: player.finishTime, place, totalRacers: kartsRef.current.length, mode,
            topSpeedKmh: Math.round(player.topKmh), trackId, name: playerName || 'Игрок',
          }), 900);
        }
        // wrong way detection
        const pDist = player.total - player.startTotal;
        if (ph === 'racing') {
          if (pDist < prevTotalRef.current - 60) wrongTimerRef.current += dt; else wrongTimerRef.current = 0;
          wrongRef.current = wrongTimerRef.current > 1.2;
        }
        prevTotalRef.current = pDist;
        // engine sound
        const a = audioRef.current;
        if (a && !mutedRef.current) {
          const sp = Math.hypot(player.vx, player.vy);
          a.osc.frequency.value = 65 + (sp / MAX_SPEED) * 210 + (player.drifting ? 25 : 0);
          a.gain.gain.value = ph === 'racing' ? 0.045 : 0.02;
        } else if (a) a.gain.gain.value = 0;
        // HUD @10hz
        hudTimer.current += dt;
        if (hudTimer.current > 0.1) {
          hudTimer.current = 0;
          const rank = ranking(kartsRef.current);
          const lapNow = track.def.closed
            ? clamp(Math.floor(Math.max(0, pDist) / track.length) + 1, 1, track.def.laps)
            : 1;
          setHud({
            pos: rank.indexOf(player) + 1, lap: lapNow, laps: track.def.laps,
            time: elapsed, kmh: Math.round(Math.hypot(player.vx, player.vy) * 0.32),
            off: !player.onRoad, wrong: wrongRef.current, racers: kartsRef.current.length, braking: player.braking, offSecs: Math.round(offTimerRef.current * 10) / 10,
          });
        }
      }

      // marks fade
      for (const m of marksRef.current) m.a -= dt * 0.05;
      marksRef.current = marksRef.current.filter(m => m.a > 0.06);
      dustRef.current = dustRef.current.filter(p => (p.life -= dt * 1.4) > 0);

      // ---------- render: Three.js, camera orientation FIXED (north-up, slight
      // top-down tilt), only its position translates behind the player ----------
      renderFrame(dt);

    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackId, roomCode]);

  useEffect(() => { phaseRef.current = phase; }, [phase]);
  useEffect(() => { mutedRef.current = muted; if (audioRef.current) audioRef.current.gain.gain.value = muted ? 0 : 0.04; }, [muted]);

  const zoneProps = (side: 'left' | 'right') => ({
    onPointerDown: (e: React.PointerEvent) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); setSide(side, true); },
    onPointerUp: () => setSide(side, false),
    onPointerCancel: () => setSide(side, false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  return (
    <div ref={wrapRef} className="fixed inset-0 z-[100] bg-black overflow-hidden select-none touch-none" style={{ touchAction: 'none' }}>
      <div ref={mountRef} className="absolute inset-0" />
      <canvas ref={minimapRef} className="absolute z-10 pointer-events-none rounded-2xl" style={{ top: 'calc(env(safe-area-inset-top) + 118px)', right: 12, width: 150, height: 108 }} />

      {/* touch steering zones */}
      {phase === 'racing' && (
        <>
          <div {...zoneProps('left')} className="absolute left-0 bottom-0 w-1/2 h-[62%] z-20 flex items-end justify-start p-5 pb-24 cursor-pointer">
            <div className={`w-16 h-16 rounded-full flex items-center justify-center transition-all border ${leftOn ? 'bg-white text-black scale-110 border-white' : 'bg-black/30 text-white border-white/25 backdrop-blur-md'}`}><ChevronLeft size={32} strokeWidth={2.8} /></div>
          </div>
          <div {...zoneProps('right')} className="absolute right-0 bottom-0 w-1/2 h-[62%] z-20 flex items-end justify-end p-5 pb-24 cursor-pointer">
            <div className={`w-16 h-16 rounded-full flex items-center justify-center transition-all border ${rightOn ? 'bg-white text-black scale-110 border-white' : 'bg-black/30 text-white border-white/25 backdrop-blur-md'}`}><ChevronRight size={32} strokeWidth={2.8} /></div>
          </div>
        </>
      )}

      {/* HUD */}
      <div className="absolute top-0 inset-x-0 z-30 flex items-start justify-between px-3 pt-[calc(env(safe-area-inset-top)+10px)] pointer-events-none">
        <div className="flex gap-2">
          <div className="bg-black/45 border border-white/10 backdrop-blur-md rounded-2xl px-3 py-2 text-white flex items-center gap-2.5">
            <Trophy size={17} strokeWidth={2.4} className="text-amber-300 shrink-0" />
            <div>
              <div className="text-[9px] uppercase tracking-[0.14em] text-white/50 font-bold">{mode === 'timetrial' ? 'На время' : 'Позиция'}</div>
              <div className="text-lg font-black leading-none tabular-nums">{mode === 'timetrial' ? 'Соло' : <>{hud.pos}<span className="text-white/45 text-[13px]">/{hud.racers}</span></>}</div>
            </div>
          </div>
          <div className="bg-black/45 border border-white/10 backdrop-blur-md rounded-2xl px-3 py-2 text-white flex items-center gap-2.5">
            <Flag size={17} strokeWidth={2.4} className="text-rose-300 shrink-0" />
            <div>
              <div className="text-[9px] uppercase tracking-[0.14em] text-white/50 font-bold">{TRACKS[trackId].closed ? 'Круг' : 'Дистанция'}</div>
              <div className="text-lg font-black leading-none tabular-nums">{TRACKS[trackId].closed ? `${hud.lap}/${hud.laps}` : fmt(hud.time)}</div>
            </div>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2 pointer-events-auto">
          <div className="bg-black/45 border border-white/10 backdrop-blur-md rounded-2xl px-3 py-2 text-white flex items-center gap-2.5">
            <Timer size={17} strokeWidth={2.4} className="text-sky-300 shrink-0" />
            <div>
              <div className="text-[9px] uppercase tracking-[0.14em] text-white/50 font-bold">Время</div>
              <div className="text-lg font-black leading-none tabular-nums">{fmt(hud.time)}</div>
            </div>
          </div>
          <button onClick={() => setMuted(m => !m)} className="bg-black/45 border border-white/10 backdrop-blur-md text-white rounded-full w-9 h-9 flex items-center justify-center pointer-events-auto" aria-label="Звук">
            {muted ? <VolumeX size={17} strokeWidth={2.4} /> : <Volume2 size={17} strokeWidth={2.4} />}
          </button>
        </div>
      </div>

      <div className="absolute bottom-[calc(env(safe-area-inset-bottom)+18px)] left-1/2 -translate-x-1/2 z-30 pointer-events-none">
        <div className="flex items-center gap-2">
          {hud.braking && <div className="bg-red-600/90 backdrop-blur rounded-full px-3 py-1.5 text-white text-[11px] font-black animate-pulse flex items-center gap-1.5"><Hand size={13} strokeWidth={2.8} />В ПОВОРОТЕ</div>}
          <div className="bg-black/50 border border-white/10 backdrop-blur-md rounded-full pl-3 pr-4 py-2 text-white flex items-center gap-2">
            <Gauge size={17} strokeWidth={2.4} className="text-rose-300" />
            <span className="font-black tabular-nums text-[17px] leading-none">{hud.kmh}</span>
            <span className="text-[10px] text-white/50 font-bold uppercase tracking-wide">км/ч</span>
          </div>
        </div>
      </div>

      {hud.offSecs > 0.2 && phase === 'racing' && (
        <div className="absolute top-[22%] left-1/2 -translate-x-1/2 z-30 w-64 pointer-events-none">
          <div className="bg-red-600 text-white font-black px-4 py-1.5 rounded-full text-sm text-center animate-pulse shadow-lg">
            <span className="inline-flex items-center gap-1.5 justify-center"><TriangleAlert size={15} strokeWidth={2.6} />ВНЕ ТРАССЫ · гонка — через {Math.max(0, OFF_TRACK_LIMIT - hud.offSecs).toFixed(1)} с</span>
          </div>
          <div className="h-2 bg-black/50 rounded-full mt-1.5 overflow-hidden">
            <div className="h-full bg-red-500 transition-[width] duration-100" style={{ width: `${100 - (hud.offSecs / OFF_TRACK_LIMIT) * 100}%` }} />
          </div>
        </div>
      )}
      {hud.wrong && phase === 'racing' && (
        <div className="absolute top-[30%] left-1/2 -translate-x-1/2 z-30 bg-red-600 text-white font-black px-4 py-1.5 rounded-full text-sm animate-bounce pointer-events-none flex items-center gap-1.5"><Undo2 size={16} strokeWidth={2.8} />НЕ ТУДА — РАЗВЕРНИСЬ</div>
      )}
      {playerRef.current?.drifting && phase === 'racing' && (
        <div className="absolute top-[38%] left-1/2 -translate-x-1/2 z-30 text-white font-black tracking-widest text-sm drop-shadow pointer-events-none">ДРИФТ!</div>
      )}

      {/* countdown */}
      {phase === 'countdown' && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center pointer-events-none">
          <div key={count} className="text-[84px] font-black text-white drop-shadow-[0_6px_0_rgba(0,0,0,0.45)] animate-ping-once leading-none">
            {count === 0 ? 'GO!' : count}
          </div>
          <div className="text-white/80 font-bold mt-2 bg-black/40 rounded-full px-4 py-1">Держи левую / правую половину экрана — руль</div>
          {mode === 'online' && <div className="text-white font-black mt-2 bg-rose-600/85 rounded-full px-4 py-1.5 text-sm">Твоя машина — под стрелкой с надписью ВЫ</div>}
        </div>
      )}

      {/* lobby (online room) */}
      {phase === 'lobby' && (
        <div className="absolute inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#14161a] text-white rounded-3xl p-5 shadow-2xl">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-widest text-white/50 font-bold"><Users size={14} strokeWidth={2.5} className="text-rose-400" />Онлайн-гонка · комната</div>
            <div className="text-3xl font-black tracking-widest mt-1">{roomCode}</div>
            <p className="text-sm text-white/60 mt-1">Скинь ссылку друзьям — до {racerCount} человек. Остальные места займут живые соперники-боты, чтобы не ждать.</p>
            <div className="mt-4 space-y-1.5">
              {humans.map((n, i) => (
                <div key={i} className="flex items-center gap-2 bg-white/5 rounded-xl px-3 py-2 text-sm font-semibold">
                  <span className="w-2 h-2 rounded-full bg-green-400" />{n} {i === 0 && <span className="text-white/40 font-normal">· в комнате</span>}
                </div>
              ))}
              <div className="text-xs text-white/40 px-1 pt-1">Боты доберут сетку до {racerCount} гонщиков на старте.</div>
            </div>
            <button onClick={startRace} className="mt-5 w-full h-14 rounded-2xl bg-gradient-to-r from-rose-500 to-violet-600 font-black text-lg active:scale-[0.98] transition flex items-center justify-center gap-2.5"><Play size={20} strokeWidth={2.6} fill="white" />Все на старт</button>
            <button
              onClick={() => {
                const link = `${location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/?room=${roomCode}&track=${trackId}`;
                try { navigator.clipboard.writeText(link); } catch { /* noop */ }
                alert('Ссылка скопирована: ' + link);
              }}
              
             className="mt-2 w-full h-11 rounded-2xl bg-white/10 font-bold active:scale-[0.98] flex items-center justify-center gap-2"><Link2 size={16} strokeWidth={2.4} />Скопировать ссылку-приглашение</button>
            <button onClick={onExit} className="mt-2 w-full h-11 rounded-2xl text-white/50 font-semibold flex items-center justify-center gap-2"><LogOut size={15} strokeWidth={2.4} />Выйти</button>
          </div>
        </div>
      )}

      {phase === 'racing' && (
        <div className="absolute top-[calc(env(safe-area-inset-top)+86px)] left-3 z-20 pointer-events-none">
          <div className="text-[10px] text-white/75 font-bold bg-black/40 border border-white/10 rounded-full px-2.5 py-1 backdrop-blur-md flex items-center gap-1"><ChevronLeft size={12} strokeWidth={3} />слева — налево · справа — направо<ChevronRight size={12} strokeWidth={3} /></div>
        </div>
      )}

      <style>{`@keyframes ping-once{0%{transform:scale(1.6);opacity:0}25%{opacity:1}100%{transform:scale(1);opacity:1}} .animate-ping-once{animation:ping-once .45s ease-out}`}</style>
    </div>
  );
}
