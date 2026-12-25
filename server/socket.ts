import type { Server, Socket } from 'socket.io';
import type { Store } from './db';
import type { Room, RoomManager } from './rooms';
import type { InputFrame } from '../shared/types';
import { parseCookies } from './api';

export function setupSockets(io: Server, store: Store, manager: RoomManager): void {
  io.use((socket, next) => {
    try {
      const token = parseCookies(socket.handshake.headers.cookie)['maydan_session'];
      const u = store.getUserBySession(token);
      socket.data.user = u ? { id: u.id, name: u.name } : null;
    } catch {
      socket.data.user = null;
    }
    socket.data.isHost = false;
    next();
  });

  io.on('connection', (socket: Socket) => {
    const roomOf = (): Room | undefined => {
      const code = socket.data.roomCode as string | undefined;
      return code ? manager.get(code) : undefined;
    };
    const hostRoom = (): Room | null => {
      const room = roomOf();
      if (!room) return null;
      if (!socket.data.isHost) return null;
      const user = socket.data.user as { id: string } | null;
      if (!user || user.id !== room.hostId) return null;
      return room;
    };
    const ack = (cb: unknown, payload: unknown): void => {
      if (typeof cb === 'function') (cb as (p: unknown) => void)(payload);
    };

    socket.on('host:join', (payload: { code?: string }, cb) => {
      const room = manager.get(String(payload?.code || ''));
      if (!room) return ack(cb, { ok: false, error: 'notfound' });
      const user = socket.data.user as { id: string } | null;
      if (!user || user.id !== room.hostId) return ack(cb, { ok: false, error: 'forbidden' });
      socket.data.isHost = true;
      return ack(cb, room.attachHost(socket));
    });

    socket.on('player:join', (payload: { code?: string; name?: string; skin?: string; key?: string }, cb) => {
      const code = String(payload?.code || '').toUpperCase();
      const room = manager.get(code);
      if (!room) return ack(cb, { ok: false, error: 'notfound' });
      const prevCode = socket.data.roomCode as string | undefined;
      if (prevCode && prevCode !== code) {
        manager.get(prevCode)?.onDisconnect(socket);
      }
      const res = room.attachPlayer(socket, payload?.name || '', payload?.skin || '', payload?.key || '');
      if (!res.ok) return ack(cb, { ok: false, error: res.error });
      return ack(cb, res.welcome);
    });

    socket.on('input', (frame: InputFrame) => {
      roomOf()?.onInput(socket, frame);
    });

    socket.on('question:answer', (payload: { qid?: string; answer?: string }, cb) => {
      const room = roomOf();
      if (!room) return ack(cb, { ok: false, error: 'room' });
      const res = room.onAnswer(socket, payload?.qid, payload?.answer);
      socket.emit('question:result', { qid: payload?.qid, ...res });
      return ack(cb, res);
    });

    socket.on('host:setGame', (p: { gameId?: string }, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      const game = store.resolveGame(String(p?.gameId || ''), room.hostId);
      if (!game) return ack(cb, { ok: false, error: 'game' });
      return ack(cb, room.hostSetGame(game));
    });

    socket.on('host:setSettings', (p: { settings?: Record<string, unknown> }, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostSetSettings(p?.settings || {}));
    });

    socket.on('host:addBot', (p: { level?: number }, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostAddBot(Number(p?.level ?? 1)));
    });

    socket.on('host:kick', (p: { pid?: string }, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostKick(String(p?.pid || '')));
    });

    socket.on('host:shuffleTeams', (_p: unknown, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostShuffleTeams());
    });

    socket.on('host:setTeam', (p: { pid?: string; team?: number }, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostSetTeam(String(p?.pid || ''), Number(p?.team)));
    });

    socket.on('host:setQuiz', (p: { quizId?: string }, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      const quiz = store.getQuiz(String(p?.quizId || ''), room.hostId);
      if (!quiz) return ack(cb, { ok: false, error: 'quiz' });
      return ack(cb, room.hostSetQuiz(quiz));
    });

    socket.on('host:start', (_p: unknown, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostStart());
    });

    socket.on('host:end', (_p: unknown, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostEnd());
    });

    socket.on('host:backToLobby', (_p: unknown, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostBackToLobby());
    });

    socket.on('host:rematch', (_p: unknown, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostRematch());
    });

    socket.on('host:joinAsPlayer', (_p: unknown, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostJoinAsPlayer(socket));
    });

    socket.on('host:leaveAsPlayer', (_p: unknown, cb) => {
      const room = hostRoom();
      if (!room) return ack(cb, { ok: false, error: 'forbidden' });
      return ack(cb, room.hostLeaveAsPlayer(socket));
    });

    socket.on('leave', () => {
      const room = roomOf();
      if (room) room.playerLeave(socket);
    });

    socket.on('disconnect', () => {
      const room = roomOf();
      if (room) room.onDisconnect(socket);
    });
  });
}
