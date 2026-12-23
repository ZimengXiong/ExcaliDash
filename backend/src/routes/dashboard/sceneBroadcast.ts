import type express from "express";
import type { DrawingPrincipal } from "../../authz/sharing";
import type { SocketState } from "../../server/socketAccess";
import type { DashboardRouteDeps } from "./types";
import type { applySceneUpdateTx } from "./sceneUpdate";

type CommittedScene = Awaited<ReturnType<typeof applySceneUpdateTx>>;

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
  { drawing, scene }: CommittedScene,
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

  const roomId = `drawing_${drawing.id}`;
  const rooms = io.sockets?.adapter?.rooms;
  const roomSockets = rooms?.get(roomId);
  const rawSocketId = req.headers["x-socket-id"];
  const senderSocket =
    typeof rawSocketId === "string" && roomSockets?.has(rawSocketId)
      ? io.sockets.sockets?.get(rawSocketId)
      : undefined;
  const socketState = senderSocket?.data as Partial<SocketState> | undefined;
  // A header alone cannot prove ownership of a socket. With anonymous
  // saves, broadcast to the entire room.
  const senderSocketId =
    principal && socketState?.principal?.userId === principal.userId
      ? senderSocket?.id
      : undefined;
  const listenerCount = (roomSockets?.size ?? 0) - (senderSocketId ? 1 : 0);
  if (!rooms || listenerCount > 0) {
    // A peer can join after the realtime delta but before this autosave.
    // Deliver the committed scene so that edit is eventually received.
    const elements = parseJsonField<unknown>(scene.elements, []);
    const savedElements = Array.isArray(elements) ? elements : [];
    const room = io.to(roomId);
    (senderSocketId ? room.except(senderSocketId) : room).emit(
      "element-update",
      {
        drawingId: drawing.id,
        persisted: true,
        version: drawing.version,
        elements: savedElements,
        appState: parseJsonField(scene.appState, {}),
        files: parseJsonField(scene.files, {}),
        elementOrder: savedElements
          .map((element: { id?: unknown } | null) => element?.id)
          .filter((elementId: unknown) => typeof elementId === "string"),
      },
    );
  }
};
