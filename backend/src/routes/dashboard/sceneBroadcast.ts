import type express from "express";
import type { Server } from "socket.io";
import type { DrawingPrincipal } from "../../authz/sharing";
import type { SocketState } from "../../server/socketAccess";
import { diffElements, diffFiles, type SceneChanges } from "./sceneDelta";
import type { applySceneUpdateTx } from "./sceneUpdate";
import type { DashboardRouteDeps } from "./types";

type CommittedScene = Awaited<ReturnType<typeof applySceneUpdateTx>>;

type SavedScene = {
  elements: unknown[];
  appState: Record<string, unknown>;
  files: Record<string, unknown>;
};

type SavedSceneDelta = SceneChanges & {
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

const broadcastSavedScene = ({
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

export const broadcastCommittedScene = async (
  {
    io,
    parseJsonField,
    revalidateDrawingAccess,
  }: Pick<
    DashboardRouteDeps,
    "io" | "parseJsonField" | "revalidateDrawingAccess"
  >,
  req: express.Request,
  principal: DrawingPrincipal | null,
  { drawing, scene, previous }: CommittedScene,
  readChanges?: (previousElements: unknown[]) => SceneChanges | null,
): Promise<void> => {
  // Revalidate before each saved-scene broadcast so a passive listener
  // cannot keep access after revocation.
  if (revalidateDrawingAccess) {
    try {
      await revalidateDrawingAccess(drawing.id);
    } catch (err) {
      console.error("Failed to revalidate live drawing access:", err);
      return;
    }
  }
  if (!io) return;

  const parseList = (raw: string) => {
    const value = parseJsonField<unknown>(raw, []);
    return Array.isArray(value) ? value : [];
  };
  const parseRecord = (raw: string) =>
    parseJsonField<Record<string, unknown>>(raw, {});
  const readElementChanges = (): SceneChanges | null => {
    if (scene.elements === previous.elements) {
      return { upserts: [], removedIds: [] };
    }
    const previousElements = parseList(previous.elements);
    return readChanges
      ? readChanges(previousElements)
      : diffElements(previousElements, parseList(scene.elements));
  };

  broadcastSavedScene({
    io,
    req,
    principal,
    drawingId: drawing.id,
    version: drawing.version,
    readScene: () => ({
      elements: parseList(scene.elements),
      appState: parseRecord(scene.appState),
      files: parseRecord(scene.files),
    }),
    readDelta: () => {
      const changes = readElementChanges();
      if (!changes) return null;
      const delta: SavedSceneDelta = {
        baseVersion: previous.version,
        ...changes,
      };
      if (scene.appState !== previous.appState) {
        delta.appState = parseRecord(scene.appState);
      }
      if (scene.files !== previous.files) {
        delta.files = diffFiles(
          parseRecord(previous.files),
          parseRecord(scene.files),
        );
      }
      return delta;
    },
  });
};
