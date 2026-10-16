import type { Server } from 'socket.io';

// Thin indirection so business modules can emit without importing the socket server.
let io: Server | null = null;
export function setIo(server: Server | null) { io = server; }

/** Private, per-user channel. */
export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(`user:${userId}`).emit(event, payload);
}
/**
 * Association-wide channel. ONLY non-private data may be sent here
 * (aggregates, draw results, voting outcomes) — never member-level balances.
 */
export function emitToAssociation(associationId: string, event: string, payload: unknown) {
  io?.to(`assoc:${associationId}`).emit(event, payload);
}
/** Association admin channel (private follow-up data allowed). */
export function emitToAssociationAdmins(associationId: string, event: string, payload: unknown) {
  io?.to(`assoc-admin:${associationId}`).emit(event, payload);
}
