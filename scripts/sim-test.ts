// End-to-end simulation test: drives real socket.io clients through every
// native mode + every custom sample against a running server.
//   npx tsx server/index.ts        (terminal 1, PORT=3000 DATA_DIR=.tmp-data)
//   npx tsx scripts/sim-test.ts    (terminal 2)

import { io, type Socket } from 'socket.io-client';
import { GAMES } from '../shared/games';
import { CUSTOM_SAMPLES } from '../shared/customSamples';
import type { ClientQuestion, RoomMeta, Snapshot } from '../shared/types';

const BASE = process.env.TEST_BASE || 'http://127.0.0.1:3000';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface ApiRes {
  status: number;
  data: any;
  cookie: string;
}

async function api(path: string, opts: { method?: string; body?: any; cookie?: string } = {}): Promise<ApiRes> {
  const res = await fetch(`${BASE}/api${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  const rawCookies = typeof (res.headers as any).getSetCookie === 'function' ? (res.headers as any).getSetCookie() : [res.headers.get('set-cookie') || ''];
  const cookie = rawCookies
    .filter(Boolean)
    .map((c: string) => c.split(';')[0])
    .join('; ');
  return { status: res.status, data, cookie };
}

function connect(cookie: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = io(BASE, { transports: ['websocket'], extraHeaders: { Cookie: cookie }, reconnection: false, timeout: 5000 });
    s.on('connect', () => resolve(s));
    s.on('connect_error', (e) => reject(e));
  });
}

function emitAck<T = any>(s: Socket, ev: string, payload: any): Promise<T> {
  return new Promise((resolve) => {
    s.emit(ev, payload, (res: T) => resolve(res));
    setTimeout(() => resolve({ ok: false, error: 'ack_timeout' } as any), 4000);
  });
}

interface Ctx {
  quiz: any;
}

async function runGame(cookie: string, quizId: string, gameId: string, label: string, playMs = 6500): Promise<{ ok: boolean; errors: string[]; notes: string[]; maxHZ?: number; moved?: number; answerCorrect?: boolean }> {
  const errors: string[] = [];
  const notes: string[] = [];
  const created = await api('/rooms', { method: 'POST', cookie, body: { quizId, gameId } });
  if (created.status !== 200) {
    errors.push(`create room failed ${created.status} ${JSON.stringify(created.data)}`);
    return { ok: false, errors, notes };
  }
  const code = created.data.code as string;
  const host = await connect(cookie);
  const welcome = await emitAck(host, 'host:join', { code });
  if (!welcome?.ok) {
    errors.push(`host:join failed ${JSON.stringify(welcome)}`);
    host.close();
    return { ok: false, errors, notes };
  }
  let meta: RoomMeta = welcome.meta;
  const snaps: { at: number; snap: Snapshot }[] = [];
  host.on('room:meta', (m: RoomMeta) => {
    meta = m;
  });
  host.on('snap', (s: Snapshot) => {
    if (snaps.length < 4000) snaps.push({ at: Date.now(), snap: s });
  });

  // players
  const players: { sock: Socket; pid: string | null; seq: number }[] = [];
  for (let i = 0; i < 2; i++) {
    const sock = await connect(cookie);
    const key = `sim_${code}_${i}`;
    const w = await emitAck(sock, 'player:join', { code, name: `Tester${i + 1}`, skin: i === 0 ? 'salem' : 'rashid', key });
    if (!w?.ok) {
      errors.push(`player join failed ${JSON.stringify(w)}`);
      continue;
    }
    players.push({ sock, pid: w.pid, seq: 0 });
    sock.on('question:result', (r: any) => {
      (sock as any).__qResult = r;
    });
  }
  if (!players.length) {
    errors.push('no players joined');
    host.close();
    return { ok: false, errors, notes };
  }
  // add bots through the real host UI path
  await emitAck(host, 'host:addBot', { level: 1 });
  await emitAck(host, 'host:addBot', { level: 2 });

  // verify lobby preview map & snapshot
  await sleep(300);
  if (!meta.map || !Array.isArray(meta.map.walls)) errors.push('lobby map missing');
  if (meta.map && meta.map.walls.length !== meta.map.cols * meta.map.rows) errors.push('map wall array size mismatch');
  if (meta.map && meta.map.spawns.length < 2) errors.push('map has too few spawns');
  if (!snaps.some((x) => x.snap.mode && x.snap.mode.lobby)) errors.push('no lobby snapshots');
  notes.push(`map ${meta.map?.cols}x${meta.map?.rows} theme=${meta.map?.theme} spawns=${meta.map?.spawns.length} pads=${meta.map?.interactives.length}`);

  // host joins as player in lobby (tests host-as-player)
  await emitAck(host, 'host:joinAsPlayer', {});

  // start
  const started = await emitAck(host, 'host:start', {});
  if (!started?.ok) errors.push(`host:start failed ${JSON.stringify(started)}`);
  const snapStart = snaps.length;
  // wait for playing
  const t0 = Date.now();
  let sawCountdown = false;
  while (Date.now() - t0 < 9000) {
    if (meta.phase === 'countdown') sawCountdown = true;
    if (meta.phase === 'playing') break;
    await sleep(60);
  }
  if (meta.phase !== 'playing') errors.push(`never entered playing (phase=${meta.phase})`);
  if (!sawCountdown) notes.push('(no countdown meta observed)');

  const playStart = Date.now();
  const playStartSnapIdx = snaps.length;
  let answerCorrect = false;
  // question answering check (first player answers using the real answer text)
  const quiz = await api(`/quizzes/${quizId}`, { cookie });
  const serverQuestions = quiz.data.quiz.questions as { id: string; answer: string }[];
  const q0 = serverQuestions[0];
  if (players[0]) {
    const ans = await emitAck<any>(players[0].sock, 'question:answer', { qid: q0.id, answer: q0.answer });
    if (!ans?.ok || !ans.correct) errors.push(`correct answer rejected ${JSON.stringify(ans)}`);
    await sleep(1500);
    if (players[0]) {
      const wrongOpt = serverQuestions[1] ? serverQuestions[1].answer : 'zzz';
      const q1 = serverQuestions[1];
      if (q1) {
        const res = await emitAck<any>(players[0].sock, 'question:answer', { qid: q1.id, answer: '__definitely_wrong__' });
        void wrongOpt;
        if (!res?.ok || res.correct) errors.push(`wrong answer mishandled ${JSON.stringify(res)}`);
      }
    }
    // correct answer only gives Super energy (no quiz points)
    const p0id = players[0]?.pid;
    const lastSnap = snaps[snaps.length - 1]?.snap;
    const me0 = lastSnap?.players.find((p) => p.id === p0id) as any;
    if (me0 && (me0.qs || 0) !== 0) errors.push('quiz points were awarded for an answer');
    if (me0 && (me0.sup || 0) < 25) errors.push(`correct answer did not charge Super (sup=${me0.sup})`);
    else if (me0) answerCorrect = true;
  }

  // input loop
  const dirs = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
  ];
  while (Date.now() - playStart < playMs) {
    const t = (Date.now() - playStart) / 1000;
    const d = dirs[Math.floor(t / 0.9) % dirs.length];
    players.forEach((pl, idx) => {
      if (pl.seq % 3 === 0 && pl.sock.connected) {
        // nothing special
      }
      pl.seq++;
      const fresh =
        pl.seq % 5 === 1
          ? { seq: pl.seq, mx: d[0], my: d[1], atk: Math.floor(t * 2.2 + idx) % 2 === 0, jump: Math.floor(t * 2.4) % 3 === 0, dash: Math.floor(t * 1.4 + idx) % 3 === 0, sup: Math.floor(t * 0.7) % 3 === 0 }
          : { seq: pl.seq, mx: d[0], my: d[1], atk: Math.floor(t * 2.2 + idx) % 2 === 0, jump: false, dash: false, sup: false };
      pl.sock.emit('input', fresh);
    });
    await sleep(33);
  }
  const playEnd = Date.now();
  const playSnaps = snaps.slice(playStartSnapIdx);
  const playHZ = playSnaps.length / Math.max(0.5, (playEnd - playStart) / 1000);
  if (playHZ < 12) errors.push(`low snapshot rate ${playHZ.toFixed(1)} Hz`);
  if (meta.phase === 'playing') {
    // movement checks from actual player views
    const p0 = players[0]?.pid;
    const samples = playSnaps.map((x) => x.snap.players.find((p) => p.id === p0)).filter(Boolean) as any[];
    if (samples.length > 5) {
      let moved = 0;
      for (let i = 1; i < samples.length; i++) moved += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
      notes.push(`moved=${moved.toFixed(1)} units, snapshots=${playSnaps.length}`);
      const maxQ = Math.max(0, ...samples.map((s) => s.qs || 0));
      if (maxQ !== 0) errors.push('quiz points must stay 0 (questions only give energy)');
      if (moved < 0.5) errors.push('player did not move (prediction/input broken?)');
      const last = samples[samples.length - 1];
      if (!last.ack || last.ack < 10) errors.push(`inputs not acknowledged (ack=${last.ack})`);
    } else errors.push('no snapshots for local player');
    const anyFx = playSnaps.some((x) => x.snap.fx && x.snap.fx.length > 0);
    notes.push(`fxEvents=${anyFx ? 'yes' : 'no'}`);
    const modeKeys = Object.keys(playSnaps[Math.floor(playSnaps.length / 2)]?.snap.mode || {}).join(',');
    notes.push(`mode={${modeKeys.slice(0, 90)}}`);
  }

  // end game
  if (meta.phase === 'playing' || meta.phase === 'countdown') {
    const ended = await emitAck(host, 'host:end', {});
    if (!ended?.ok) errors.push(`host:end failed ${JSON.stringify(ended)}`);
  }
  await sleep(350);
  if (meta.phase !== 'ended') errors.push(`phase after end = ${meta.phase}`);
  if (!meta.results || !meta.results.standings?.length) errors.push('missing results');
  else {
    const w = meta.results.standings.find((r) => r.winner);
    notes.push(`winner=${w ? w.name + ' (' + w.score + ')' : 'draw'} players=${meta.results.standings.length} reason=${meta.results.reason}`);
  }
  // backdrop: rematch flow (fast check for a couple games)
  players.forEach((p) => p.sock.close());
  host.close();
  await sleep(120);
  return { ok: errors.length === 0, errors, notes, maxHZ: playHZ, answerCorrect };
}

async function main(): Promise<void> {
  const health = await api('/health');
  if (!health.data?.ok) throw new Error('server not healthy: ' + JSON.stringify(health.data));
  const demo = await api('/auth/demo', { method: 'POST' });
  if (demo.status !== 200) throw new Error('demo login failed ' + JSON.stringify(demo.data));
  const cookie = demo.cookie;
  const quizzes = await api('/quizzes', { cookie });
  const quiz = quizzes.data.quizzes[0];
  console.log(`[sim] logged in as ${demo.data.user.name}; using quiz "${quiz.title}" (${quiz.questions.length} questions)`);

  const only = process.argv[2] ? process.argv[2].split(',') : null;
  let fails = 0;
  const results: { label: string; ok: boolean; errors: string[]; notes: string[] }[] = [];

  // validate & register custom samples first
  const customIds: { id: string; label: string }[] = [];
  if (!only || only.includes('custom')) {
    for (const sample of CUSTOM_SAMPLES) {
      const v = await api('/custom-games/validate', { method: 'POST', cookie, body: { code: sample.code } });
      if (!v.data?.ok) {
        console.log(`[sim] ✗ custom validate ${sample.titleEn}: ${v.data?.error}`);
        fails++;
        continue;
      }
      const saved = await api('/custom-games', { method: 'POST', cookie, body: { code: sample.code, name: sample.titleEn } });
      if (saved.status !== 200) {
        console.log(`[sim] ✗ custom save ${sample.titleEn}: ${JSON.stringify(saved.data)}`);
        fails++;
        continue;
      }
      customIds.push({ id: 'custom:' + saved.data.game.id, label: `custom:${sample.titleEn}` });
      console.log(`[sim] ✓ custom validate+save ${sample.titleEn} → ${saved.data.game.id}`);
    }
  }

  for (const g of GAMES) {
    if (only && !only.includes(g.id)) continue;
    const playMs = g.engine === '3d' ? 8000 : 6500;
    const r = await runGame(cookie, quiz.id, g.id, g.id, playMs);
    results.push({ label: `${g.id} (${g.engine})`, ...r });
    console.log(`[sim] ${r.ok ? '✓' : '✗'} ${g.id.padEnd(10)} ${r.ok ? '' : 'ERRORS: ' + r.errors.join(' | ')}`);
    console.log(`        ${r.notes.join(' · ')}`);
    if (!r.ok) fails++;
    await sleep(250);
  }
  for (const c of customIds) {
    if (only && !only.includes(c.id) && !only.includes('custom')) continue;
    const r = await runGame(cookie, quiz.id, c.id, c.label, 6500);
    results.push({ label: c.label, ...r });
    console.log(`[sim] ${r.ok ? '✓' : '✗'} ${c.label.padEnd(26)} ${r.ok ? '' : 'ERRORS: ' + r.errors.join(' | ')}`);
    console.log(`        ${r.notes.join(' · ')}`);
    if (!r.ok) fails++;
    await sleep(250);
  }

  // ── dedicated checks: host settings, infinite-energy option, host leave-as-player ──
  if (!only || only.includes('options')) {
    const optErrors: string[] = [];
    const created = await api('/rooms', {
      method: 'POST',
      cookie,
      body: { quizId: quiz.id, gameId: 'snowbrawl', settings: { teams: false, target: 7, durationSec: 120, bots: 2, botLevel: 2, infiniteEnergy: true } },
    });
    if (created.status !== 200) optErrors.push(`create failed ${created.status}`);
    const code = created.data?.code as string;
    const host = await connect(cookie);
    let meta: RoomMeta = (await emitAck<any>(host, 'host:join', { code })).meta;
    let lastSnap: Snapshot | null = null;
    let hostYou: string | null | undefined = undefined;
    host.on('room:meta', (m: RoomMeta) => (meta = m));
    host.on('snap', (s: Snapshot) => (lastSnap = s));
    host.on('room:you', (p: { pid: string | null }) => (hostYou = p.pid));
    await sleep(350);
    if (meta.settings.infiniteEnergy !== true) optErrors.push('infiniteEnergy setting not applied');
    if (meta.settings.target !== 7) optErrors.push(`target setting not applied (${meta.settings.target})`);
    if (meta.settings.durationSec !== 120) optErrors.push(`duration setting not applied (${meta.settings.durationSec})`);
    if (meta.players.filter((p) => p.isBot).length !== 2) optErrors.push('bots setting not applied');
    if (meta.players.filter((p) => p.isBot && p.botLevel === 2).length !== 2) optErrors.push('botLevel setting not applied');
    // host joins then cancels playing in the lobby
    await emitAck(host, 'host:joinAsPlayer', {});
    await sleep(200);
    if (!meta.hostPlayerId) optErrors.push('host did not join as player');
    await emitAck(host, 'host:leaveAsPlayer', {});
    await sleep(250);
    if (meta.hostPlayerId) optErrors.push('host player slot not cleared');
    if (hostYou !== null) optErrors.push(`host room:you pid not cleared (${JSON.stringify(hostYou)})`);
    if (meta.players.some((p) => p.host)) optErrors.push('host entity still in player list');
    // start and confirm everyone stays at 100 Super without answering
    await emitAck(host, 'host:start', {});
    const tw = Date.now();
    while (Date.now() - tw < 9000 && meta.phase !== 'playing') await sleep(60);
    await sleep(1200);
    const snap = lastSnap as Snapshot | null;
    if (!snap) optErrors.push('no snapshot in infinite energy game');
    else {
      const alive = snap.players.filter((p) => p.alive);
      if (!alive.length) optErrors.push('no alive players');
      if (alive.some((p) => p.sup < 100)) optErrors.push('infinite energy did not keep Super full');
      if (alive.some((p) => (p as any).qs > 0)) optErrors.push('quiz points appeared in infinite energy game');
    }
    await emitAck(host, 'host:end', {});
    host.close();
    console.log(`[sim] ${optErrors.length ? '✗' : '✓'} options       ${optErrors.length ? 'ERRORS: ' + optErrors.join(' | ') : 'host settings + infinite energy + cancel host-player OK'}`);
    if (optErrors.length) fails++;
  }

  console.log(`\n[sim] done: ${results.length} games, ${fails} failure(s)`);
  process.exit(fails > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error('[sim] fatal', e);
  process.exit(2);
});
