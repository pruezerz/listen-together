import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '@listen-together/shared';
import { getAccessToken } from './supabase';

export type TypedClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socketInstance: TypedClientSocket | null = null;
let connectedUserId: string | null = null;

export function getSocket(): TypedClientSocket {
  if (!socketInstance) {
    socketInstance = io({
      autoConnect: false,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      auth: (cb) => cb({ token: getAccessToken() }),
    });
  }
  return socketInstance;
}

export function syncSocketAuth(token: string | null, userId: string | null): void {
  if (!token || !userId) {
    connectedUserId = null;
    socketInstance?.disconnect();
    return;
  }

  const socket = getSocket();
  if (connectedUserId && connectedUserId !== userId && (socket.connected || socket.active)) {
    socket.disconnect();
  }
  connectedUserId = userId;
  if (!socket.connected) {
    socket.connect();
  }
}
