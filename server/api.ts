import express, { type Request, type Response, type NextFunction, type Router } from 'express';
import type { Store } from './db';
import type { RoomManager } from './rooms';
import type { GameMeta, Lang, Question } from '../shared/types';
import { validateCustomCode } from './custom';
import { MAX_BOTS, MAX_PLAYERS } from '../shared/types';
import { getGame } from '../shared/games';

export interface AuthedRequest extends Request {
  user?: { id: string; name: string; email: string };
}

const COOKIE = 'maydan_session';
const MAX_AGE = 30 * 24 * 3600;

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function cookieSecure(): boolean {
  return process.env.COOKIE_SECURE === 'true' || (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false');
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${cookieSecure() ? '; Secure' : ''}`,
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cookieSecure() ? '; Secure' : ''}`);
}

export function userFromRequest(req: Request, store: Store): AuthedRequest['user'] | null {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  const u = store.getUserBySession(token);
  if (!u) return null;
  return { id: u.id, name: u.name, email: u.email };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createApi(store: Store, rooms: RoomManager): Router {
  const r = express.Router();

  r.get('/health', (_req, res) => {
    res.json({ ok: true, name: 'maydan', time: Date.now(), rooms: rooms.rooms.size });
  });

  // ─── auth (also allowed when a stored cookie exists, e.g. demo fallback) ──
  r.use((req: AuthedRequest, _res, next) => {
    req.user = userFromRequest(req, store) || undefined;
    next();
  });

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    next();
  };

  r.post('/auth/register', (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 40);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (name.length < 2) return res.status(400).json({ error: 'name' });
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'email' });
    if (password.length < 6) return res.status(400).json({ error: 'password' });
    if (store.findUserByEmail(email)) return res.status(409).json({ error: 'exists' });
    const u = store.createUser(name, email, password);
    const s = store.createSession(u.id);
    setSessionCookie(res, s.token);
    return res.json({ user: store.publicUser(u) });
  });

  r.post('/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const u = store.verifyUser(email, password);
    if (!u) return res.status(401).json({ error: 'invalid' });
    const s = store.createSession(u.id);
    setSessionCookie(res, s.token);
    return res.json({ user: store.publicUser(u) });
  });

  r.post('/auth/demo', (_req, res) => {
    let u = store.findUserByEmail('demo@maydan.app');
    if (!u) u = store.createUser('Demo Teacher', 'demo@maydan.app', 'maydan123');
    const s = store.createSession(u.id);
    setSessionCookie(res, s.token);
    res.json({ user: store.publicUser(u) });
  });

  r.post('/auth/logout', (req, res) => {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) store.deleteSession(token);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  r.get('/auth/me', (req: AuthedRequest, res) => {
    return res.json({ user: req.user || null });
  });

  // ─── quizzes ──────────────────────────────────────────────────────────────
  r.get('/quizzes', requireAuth, (req: AuthedRequest, res) => {
    res.json({ quizzes: store.listQuizzes(req.user!.id) });
  });

  r.post('/quizzes', requireAuth, (req: AuthedRequest, res) => {
    const quiz = store.saveQuiz(req.user!.id, {
      title: req.body?.title,
      subject: req.body?.subject,
      language: req.body?.language,
      questions: req.body?.questions || [],
    });
    res.json({ quiz });
  });

  r.get('/quizzes/:id', requireAuth, (req: AuthedRequest, res) => {
    const quiz = store.getQuiz(req.params.id, req.user!.id);
    if (!quiz) return res.status(404).json({ error: 'notfound' });
    return res.json({ quiz });
  });

  r.put('/quizzes/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = store.getQuiz(req.params.id, req.user!.id);
    if (!existing) return res.status(404).json({ error: 'notfound' });
    const quiz = store.saveQuiz(req.user!.id, {
      id: existing.id,
      title: req.body?.title ?? existing.title,
      subject: req.body?.subject ?? existing.subject,
      language: req.body?.language ?? existing.language,
      questions: req.body?.questions ?? existing.questions,
    });
    res.json({ quiz });
  });

  r.delete('/quizzes/:id', requireAuth, (req: AuthedRequest, res) => {
    const ok = store.deleteQuiz(req.params.id, req.user!.id);
    if (!ok) return res.status(404).json({ error: 'notfound' });
    return res.json({ ok: true });
  });

  r.post('/quizzes/:id/duplicate', requireAuth, (req: AuthedRequest, res) => {
    const quiz = store.duplicateQuiz(req.params.id, req.user!.id);
    if (!quiz) return res.status(404).json({ error: 'notfound' });
    return res.json({ quiz });
  });

  // Excel / CSV import (the client parses the file and posts normalized rows)
  r.post('/quizzes/import', requireAuth, (req: AuthedRequest, res) => {
    const language: Lang = req.body?.language === 'ar' ? 'ar' : 'en';
    const rows = Array.isArray(req.body?.questions) ? req.body.questions : [];
    if (!rows.length) return res.status(400).json({ error: 'empty' });
    if (rows.length > 400) return res.status(400).json({ error: 'too_many' });
    const questions: Partial<Question>[] = rows.map((q: any) => ({
      prompt: String(q.prompt ?? q.question ?? '').trim(),
      answer: String(q.answer ?? q.correct ?? '').trim(),
      wrong: [q.wrong1 ?? q.wrong?.[0], q.wrong2 ?? q.wrong?.[1], q.wrong3 ?? q.wrong?.[2], q.wrong4 ?? q.wrong?.[3]]
        .map((w: any) => String(w ?? '').trim())
        .filter(Boolean),
    }));
    const valid = questions.filter((q) => q.prompt && q.answer);
    if (!valid.length) return res.status(400).json({ error: 'no_valid_rows' });
    const appendTo = req.body?.appendTo ? store.getQuiz(String(req.body.appendTo), req.user!.id) : null;
    if (appendTo) {
      const merged = [...appendTo.questions, ...valid].slice(0, 400);
      const quiz = store.saveQuiz(req.user!.id, {
        id: appendTo.id,
        title: appendTo.title,
        subject: appendTo.subject,
        language: appendTo.language,
        questions: merged,
      });
      return res.json({ quiz, imported: valid.length, skipped: rows.length - valid.length });
    }
    const title = String(req.body?.title || 'Imported quiz').trim().slice(0, 80) || 'Imported quiz';
    const quiz = store.saveQuiz(req.user!.id, {
      title,
      subject: String(req.body?.subject || '').trim().slice(0, 60),
      language,
      questions: valid,
    });
    return res.json({ quiz, imported: valid.length, skipped: rows.length - valid.length });
  });

  // ─── custom games ─────────────────────────────────────────────────────────
  r.get('/custom-games', requireAuth, (req: AuthedRequest, res) => {
    const list = store.listCustomGames(req.user!.id).map((g) => ({
      ...g,
      gameMeta: store.customGameMeta(g),
    }));
    res.json({ games: list });
  });

  r.post('/custom-games/validate', requireAuth, (req, res) => {
    const code = String(req.body?.code || '');
    const result = validateCustomCode(code);
    res.json(result);
  });

  r.post('/custom-games', requireAuth, (req: AuthedRequest, res) => {
    const code = String(req.body?.code || '');
    const v = validateCustomCode(code);
    if (!v.ok || !v.meta) return res.status(400).json({ error: 'invalid', detail: v.error || 'invalid code' });
    const rec = store.saveCustomGame(req.user!.id, {
      id: req.body?.id ? String(req.body.id) : undefined,
      name: String(req.body?.name || v.meta.name).slice(0, 60),
      engine: v.meta.engine,
      description: req.body?.description !== undefined ? String(req.body.description) : v.meta.description,
      code,
    });
    return res.json({ game: { ...rec, gameMeta: store.resolveGame(`custom:${rec.id}`, req.user!.id) } });
  });

  r.get('/custom-games/:id', requireAuth, (req: AuthedRequest, res) => {
    const rec = store.getCustomGame(req.params.id, req.user!.id);
    if (!rec) return res.status(404).json({ error: 'notfound' });
    return res.json({ game: { ...rec, gameMeta: store.customGameMeta(rec) } });
  });

  r.delete('/custom-games/:id', requireAuth, (req: AuthedRequest, res) => {
    const ok = store.deleteCustomGame(req.params.id, req.user!.id);
    if (!ok) return res.status(404).json({ error: 'notfound' });
    return res.json({ ok: true });
  });

  // ─── stats & history ──────────────────────────────────────────────────────
  r.get('/stats', requireAuth, (req: AuthedRequest, res) => {
    res.json({ stats: store.stats(req.user!.id), recent: store.listHistory(req.user!.id, 5) });
  });

  r.get('/history', requireAuth, (req: AuthedRequest, res) => {
    res.json({ history: store.listHistory(req.user!.id, 80) });
  });

  // ─── rooms ────────────────────────────────────────────────────────────────
  r.post('/rooms', requireAuth, (req: AuthedRequest, res) => {
    const quiz = store.getQuiz(String(req.body?.quizId || ''), req.user!.id);
    if (!quiz) return res.status(404).json({ error: 'quiz_not_found' });
    const gameId = String(req.body?.gameId || 'snowbrawl');
    const game = store.resolveGame(gameId, req.user!.id);
    if (!game) return res.status(404).json({ error: 'game_not_found' });
    const room = rooms.createRoom(req.user!.id, req.user!.name, quiz, game);
    // host defaults chosen on the /host page: format, target, time limit, bots
    const raw = (req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : {}) as Record<string, unknown>;
    const patch: { teams?: boolean; target?: number; durationSec?: number; infiniteEnergy?: boolean } = {};
    if (typeof raw.teams === 'boolean') patch.teams = raw.teams;
    if (Number.isFinite(Number(raw.target))) patch.target = Number(raw.target);
    if (Number.isFinite(Number(raw.durationSec))) patch.durationSec = Number(raw.durationSec);
    if (typeof raw.infiniteEnergy === 'boolean') patch.infiniteEnergy = raw.infiniteEnergy;
    if (Object.keys(patch).length) room.hostSetSettings(patch);
    const botCount = Math.max(0, Math.min(MAX_BOTS, Math.round(Number(raw.bots ?? 0) || 0)));
    const botLevel = Math.max(0, Math.min(2, Math.round(Number(raw.botLevel ?? 1) || 0)));
    for (let i = 0; i < botCount && room.playersMap.size < MAX_PLAYERS; i++) room.hostAddBot(botLevel);
    return res.json({ code: room.code, room: { code: room.code, phase: room.phase, gameId: room.gameId, bots: botCount } });
  });

  r.get('/rooms/:code', (req, res) => {
    const room = rooms.get(req.params.code);
    if (!room) return res.status(404).json({ error: 'notfound' });
    const g = room.game;
    return res.json({
      room: {
        code: room.code,
        hostName: room.hostName,
        phase: room.phase,
        game: { id: g.id, nameEn: g.nameEn, nameAr: g.nameAr, engine: g.engine, icon: g.icon, accent: g.accent, theme: g.theme },
        quizTitle: room.quiz.title,
        questionCount: room.quiz.questions.length,
        playerCount: room.playersMap.size,
        teamsOn: room.teamsOn,
      },
    });
  });

  // API fallback errors (avoid HTML)
  r.use((req, res) => {
    res.status(404).json({ error: 'notfound' });
  });

  return r;
}

// helper for socket layer to resolve game metadata
export function resolveGameForHost(store: Store, gameId: string, hostId: string): GameMeta | null {
  return store.resolveGame(gameId, hostId) || getGame(gameId) || null;
}
