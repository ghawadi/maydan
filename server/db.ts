// JSON file backed data store (users, sessions, quizzes, custom games, history).
// Small enough for a classroom platform and keeps deployment to a single container.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { uid } from '../shared/rng';
import { seedQuizzes } from './seed';
import type { CustomGame, CustomMapInfo, GameRecord, GameMeta, Lang, Question, Quiz, User } from '../shared/types';
import { getGame } from '../shared/games';
import { compileCustom, forgetCustom } from './custom';
import { normalizeMeta } from './custom';

export interface Session {
  token: string;
  userId: string;
  expiresAt: number;
  createdAt: number;
}

interface UserRecord extends User {
  passHash: string;
  salt: string;
}

interface DBShape {
  users: UserRecord[];
  sessions: Session[];
  quizzes: Quiz[];
  customGames: CustomGame[];
  history: GameRecord[];
  seeded: boolean;
}

export class Store {
  private db: DBShape;
  private file: string;
  private saveTimer: NodeJS.Timeout | null = null;
  private dirty = false;

  constructor(dataDir: string) {
    let dir = dataDir;
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
    } catch (err) {
      const fallback = path.join(os.tmpdir(), 'maydan-data');
      console.warn(`[db] cannot write to ${dir}, falling back to ${fallback}`);
      dir = fallback;
      fs.mkdirSync(dir, { recursive: true });
    }
    this.file = path.join(dir, 'maydan.json');
    this.db = this.load();
    if (!this.db.seeded) this.seed();
  }

  private load(): DBShape {
    try {
      if (fs.existsSync(this.file)) {
        const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        return {
          users: raw.users || [],
          sessions: raw.sessions || [],
          quizzes: raw.quizzes || [],
          customGames: raw.customGames || [],
          history: raw.history || [],
          seeded: !!raw.seeded,
        };
      }
    } catch (err) {
      console.error('[db] failed to load, starting fresh', err);
    }
    return { users: [], sessions: [], quizzes: [], customGames: [], history: [], seeded: false };
  }

  private seed(): void {
    const demo = this.createUser('Demo Teacher', 'demo@maydan.app', 'maydan123');
    const now = Date.now();
    const quizzes = seedQuizzes(demo.id, now);
    this.db.quizzes.push(...quizzes);
    this.db.seeded = true;
    this.scheduleSave();
    console.log(`[db] seeded demo account demo@maydan.app / maydan123 and ${quizzes.length} sample quizzes`);
  }

  private scheduleSave(): void {
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush();
    }, 250);
  }

  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.db, null, 1), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error('[db] failed to save', err);
    }
  }

  // ─── users & auth ─────────────────────────────────────────────────────────

  private hashPassword(password: string, salt: string): string {
    return crypto.scryptSync(password, salt, 64).toString('hex');
  }

  createUser(name: string, email: string, password: string): UserRecord {
    const salt = crypto.randomBytes(16).toString('hex');
    const rec: UserRecord = {
      id: uid('u'),
      name,
      email: email.toLowerCase(),
      createdAt: Date.now(),
      salt,
      passHash: this.hashPassword(password, salt),
    };
    this.db.users.push(rec);
    this.scheduleSave();
    return rec;
  }

  findUserByEmail(email: string): UserRecord | undefined {
    return this.db.users.find((u) => u.email === email.toLowerCase());
  }

  findUserById(id: string): UserRecord | undefined {
    return this.db.users.find((u) => u.id === id);
  }

  verifyUser(email: string, password: string): UserRecord | null {
    const u = this.findUserByEmail(email);
    if (!u) return null;
    const h = this.hashPassword(password, u.salt);
    const a = Buffer.from(h, 'hex');
    const b = Buffer.from(u.passHash, 'hex');
    if (a.length !== b.length) return null;
    return crypto.timingSafeEqual(a, b) ? u : null;
  }

  createSession(userId: string): Session {
    const token = crypto.randomBytes(32).toString('hex');
    const s: Session = { token, userId, createdAt: Date.now(), expiresAt: Date.now() + 30 * 24 * 3600 * 1000 };
    this.db.sessions.push(s);
    // prune old sessions
    const now = Date.now();
    if (this.db.sessions.length > 2000) this.db.sessions = this.db.sessions.filter((x) => x.expiresAt > now).slice(-1000);
    this.scheduleSave();
    return s;
  }

  getUserBySession(token: string | undefined): UserRecord | null {
    if (!token) return null;
    const s = this.db.sessions.find((x) => x.token === token);
    if (!s) return null;
    if (s.expiresAt < Date.now()) return null;
    return this.findUserById(s.userId) || null;
  }

  deleteSession(token: string): void {
    const n = this.db.sessions.length;
    this.db.sessions = this.db.sessions.filter((s) => s.token !== token);
    if (this.db.sessions.length !== n) this.scheduleSave();
  }

  publicUser(u: UserRecord): User {
    return { id: u.id, name: u.name, email: u.email, createdAt: u.createdAt };
  }

  userCount(): number {
    return this.db.users.length;
  }

  demoUserId(): string | null {
    return this.findUserByEmail('demo@maydan.app')?.id ?? null;
  }

  // ─── quizzes ──────────────────────────────────────────────────────────────

  listQuizzes(ownerId: string): Quiz[] {
    return this.db.quizzes.filter((q) => q.ownerId === ownerId).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getQuiz(id: string, ownerId: string): Quiz | null {
    const q = this.db.quizzes.find((x) => x.id === id && x.ownerId === ownerId);
    return q || null;
  }

  countQuestions(ownerId: string): number {
    return this.listQuizzes(ownerId).reduce((n, q) => n + q.questions.length, 0);
  }

  saveQuiz(ownerId: string, input: { id?: string; title?: string; subject?: string; language?: Lang; questions?: Partial<Question>[] }): Quiz {
    const now = Date.now();
    const cleanQuestions = (input.questions || [])
      .map((q) => ({
        id: q.id && String(q.id).length < 40 ? String(q.id) : uid('q'),
        prompt: String(q.prompt || '').trim().slice(0, 600),
        answer: String(q.answer || '').trim().slice(0, 300),
        wrong: (Array.isArray(q.wrong) ? q.wrong : [])
          .map((w) => String(w || '').trim().slice(0, 300))
          .filter((w) => w.length > 0)
          .slice(0, 4),
      }))
      .filter((q) => q.prompt && q.answer)
      .slice(0, 400);
    const title = String(input.title || 'Untitled quiz').trim().slice(0, 80) || 'Untitled quiz';
    const subject = String(input.subject || '').trim().slice(0, 60);
    const language: Lang = input.language === 'ar' ? 'ar' : 'en';
    let quiz = input.id ? this.db.quizzes.find((x) => x.id === input.id && x.ownerId === ownerId) : undefined;
    if (quiz) {
      quiz.title = title;
      quiz.subject = subject;
      quiz.language = language;
      quiz.questions = cleanQuestions;
      quiz.updatedAt = now;
    } else {
      quiz = { id: uid('qz'), ownerId, title, subject, language, questions: cleanQuestions, createdAt: now, updatedAt: now };
      this.db.quizzes.push(quiz);
    }
    this.scheduleSave();
    return quiz;
  }

  deleteQuiz(id: string, ownerId: string): boolean {
    const n = this.db.quizzes.length;
    this.db.quizzes = this.db.quizzes.filter((q) => !(q.id === id && q.ownerId === ownerId));
    if (this.db.quizzes.length !== n) this.scheduleSave();
    return this.db.quizzes.length !== n;
  }

  duplicateQuiz(id: string, ownerId: string): Quiz | null {
    const q = this.getQuiz(id, ownerId);
    if (!q) return null;
    const now = Date.now();
    const copy: Quiz = {
      ...JSON.parse(JSON.stringify(q)),
      id: uid('qz'),
      title: `${q.title} (copy)`.slice(0, 80),
      createdAt: now,
      updatedAt: now,
    };
    copy.questions = copy.questions.map((x) => ({ ...x, id: uid('q') }));
    this.db.quizzes.push(copy);
    this.scheduleSave();
    return copy;
  }

  // ─── custom games ─────────────────────────────────────────────────────────

  listCustomGames(ownerId: string): CustomGame[] {
    return this.db.customGames.filter((g) => g.ownerId === ownerId).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getCustomGame(id: string, ownerId?: string): CustomGame | null {
    const g = this.db.customGames.find((x) => x.id === id && (ownerId === undefined || x.ownerId === ownerId));
    return g || null;
  }

  saveCustomGame(ownerId: string, input: { id?: string; name: string; engine?: string; description?: string; code: string }): CustomGame {
    const now = Date.now();
    const compiled = compileCustom(input.id ? `custom:${input.id}` : `custom:pending-${now}`, input.code);
    let meta = compiled.compiled?.meta;
    if (!meta) {
      meta = normalizeMeta({ engine: input.engine === '3d' ? '3d' : '2d', name: input.name });
    }
    let rec = input.id ? this.db.customGames.find((g) => g.id === input.id && g.ownerId === ownerId) : undefined;
    const name = String(input.name || meta.name || 'Custom Game').trim().slice(0, 60) || 'Custom Game';
    const description = String(input.description ?? meta.description ?? '').trim().slice(0, 400);
    if (rec) {
      rec.name = name;
      rec.engine = meta.engine;
      rec.description = description;
      rec.code = input.code;
      rec.updatedAt = now;
      rec.summary = meta.nameAr || meta.name;
    } else {
      rec = {
        id: uid('cg'),
        ownerId,
        name,
        engine: meta.engine,
        description,
        code: input.code,
        createdAt: now,
        updatedAt: now,
        summary: meta.nameAr || meta.name,
      };
      this.db.customGames.push(rec);
    }
    forgetCustom(`custom:${rec.id}`);
    compileCustom(`custom:${rec.id}`, rec.code);
    this.scheduleSave();
    return rec;
  }

  deleteCustomGame(id: string, ownerId: string): boolean {
    const n = this.db.customGames.length;
    this.db.customGames = this.db.customGames.filter((g) => !(g.id === id && g.ownerId === ownerId));
    if (this.db.customGames.length !== n) {
      forgetCustom(`custom:${id}`);
      this.scheduleSave();
    }
    return this.db.customGames.length !== n;
  }

  customGameMeta(rec: CustomGame): GameMeta | null {
    const id = `custom:${rec.id}`;
    const c = compileCustom(id, rec.code);
    if (c.compiled) return c.compiled.gameMeta;
    return null;
  }

  /** Resolve a game id for a given owner: native catalog or the owner's custom games. */
  resolveGame(gameId: string, ownerId: string): GameMeta | null {
    if (gameId.startsWith('custom:')) {
      const rec = this.getCustomGame(gameId.slice('custom:'.length), ownerId);
      if (!rec) return null;
      return this.customGameMeta(rec);
    }
    return getGame(gameId) || null;
  }

  customCode(gameId: string): string {
    if (!gameId.startsWith('custom:')) return '';
    const rec = this.getCustomGame(gameId.slice('custom:'.length));
    return rec?.code || '';
  }

  customMapInfo(rec: CustomGame): CustomMapInfo {
    const c = compileCustom(`custom:${rec.id}`, rec.code);
    const m = c.compiled?.meta;
    return { engine: m?.engine || rec.engine, theme: m?.theme || 'neon', cols: m?.cols, rows: m?.rows, density: m?.density };
  }

  // ─── history ──────────────────────────────────────────────────────────────

  addRecord(rec: GameRecord): void {
    this.db.history.push(rec);
    if (this.db.history.length > 5000) this.db.history = this.db.history.slice(-4000);
    this.scheduleSave();
  }

  listHistory(ownerId: string, limit = 50): GameRecord[] {
    return this.db.history
      .filter((r) => r.ownerId === ownerId)
      .sort((a, b) => b.endedAt - a.endedAt)
      .slice(0, limit);
  }

  stats(ownerId: string): { quizzes: number; questions: number; customGames: number; gamesHosted: number; playersTaught: number; playSeconds: number } {
    const quizzes = this.listQuizzes(ownerId);
    const history = this.db.history.filter((r) => r.ownerId === ownerId);
    const players = new Set<string>();
    let secs = 0;
    for (const h of history) {
      secs += h.durationSec;
      for (const p of h.players) if (!p.isBot) players.add(`${h.id}:${p.name}`);
    }
    return {
      quizzes: quizzes.length,
      questions: quizzes.reduce((n, q) => n + q.questions.length, 0),
      customGames: this.listCustomGames(ownerId).length,
      gamesHosted: history.length,
      playersTaught: history.reduce((n, h) => n + h.players.filter((p) => !p.isBot).length, 0),
      playSeconds: secs,
    };
  }
}

// re-export for convenience
export type { DBShape };
