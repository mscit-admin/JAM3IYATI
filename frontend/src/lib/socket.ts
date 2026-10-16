'use client';
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

/**
 * Shared Socket.IO connection. Auth uses the same httpOnly session cookie (withCredentials).
 * NEXT_PUBLIC_SOCKET_URL: backend origin in development (http://localhost:4000); empty in production
 * when /api/socket.io is reverse-proxied on the same origin.
 */
export function getSocket(): Socket {
  if (!socket) {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL || undefined;
    const opts = { path: '/api/socket.io', withCredentials: true, transports: ['websocket', 'polling'], reconnectionDelayMax: 8000 };
    socket = url ? io(url, opts) : io(opts);
  }
  return socket;
}

export function disconnectSocket() {
  socket?.disconnect();
  socket = null;
}
