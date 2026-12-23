import type express from "express";
import type { Server } from "socket.io";
import type { DrawingPrincipal } from "../../authz/sharing";
import type { SocketState } from "../../server/socketAccess";
import type { SceneChanges } from "./sceneDelta";

export type SavedScene = {
  elements: unknown[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
};

export type SavedSceneDelta = SceneChanges & {
  baseVersion: number;
  appState?: Record<string, unknown>;
  files?: Record<string, unknown>;
};

type SavedSceneBroadcast = {
  io: Server;
  req: express.Request;
  principal: DrawingPrincipal | null;
  drawingId: string;
  version: number;
  readScene: () => SavedScene;
  readDelta: () => SavedSceneDelta | null;
};

const findSenderSocketId = (
  io: Server,
  req: express.Request,
  principal: DrawingPrincipal | null,
  roomSockets: ReadonlySet<string> | undefined,
): string | undefined => {
  const claimed = req.headers["x-socket-id"];
  if (typeof claimed !== "string" || !roomSockets?.has(claimed)) return;
  const socket = io.sockets.sockets?.get(claimed);
  const state = socket?.data as Partial<SocketState> | undefined;
  return principal && state?.principal?.userId === principal.userId
    ? socket?.id
    : undefined;
};

export const broadcastSavedScene = ({
  io,
  req,
  principal,
  drawingId,
  version,
  readScene,
  readDelta,
}: SavedSceneBroadcast): void => {
  const roomId = `drawing_${drawingId}`;
  const rooms = io.sockets?.adapter?.rooms;
  const roomSockets = rooms?.get(roomId);
  const senderId = findSenderSocketId(io, req, principal, roomSockets);
  const listeners = [...(roomSockets ?? [])].filter((id) => id !== senderId);
  if (rooms && listeners.length === 0) return;

  const deltaListeners = listeners.filter((id) => {
    const state = io.sockets.sockets?.get(id)?.data as
      Partial<SocketState> | undefined;
    return state?.sceneDeltaRooms?.has(roomId);
  });
  const delta = deltaListeners.length > 0 ? readDelta() : null;
  if (delta) {
    io.to(deltaListeners).emit("scene-delta", { drawingId, version, ...delta });
    if (deltaListeners.length === listeners.length) return;
  }

  const scene = readScene();
  const excluded = [
    ...(senderId ? [senderId] : []),
    ...(delta ? deltaListeners : []),
  ];
  const room = io.to(roomId);
  (excluded.length > 0
    ? room.except(excluded.length === 1 ? excluded[0] : excluded)
    : room
  ).emit("element-update", {
    drawingId,
    persisted: true,
    version,
    ...scene,
    elementOrder: scene.elements
      .map((element) => (element as { id?: unknown } | null)?.id)
      .filter((id) => typeof id === "string"),
  });
};
