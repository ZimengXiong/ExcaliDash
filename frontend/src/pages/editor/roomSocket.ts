import type { Socket } from "socket.io-client";

export type SceneUpdateMessage = {
  drawingId: string;
  elements?: any[];
  files?: Record<string, any>;
  elementOrder?: string[];
  userId?: string;
};

export type RoomSocket = {
  readonly id: string | undefined;
  emit: (event: "element-update", message: SceneUpdateMessage) => void;
  emitVolatile: (event: string, payload: unknown) => void;
  setJoined: (joined: boolean) => void;
  setPeersSortByIndex: (sorts: boolean) => void;
};

export const createRoomSocket = (
  socket: Pick<Socket, "id" | "emit"> & Partial<Pick<Socket, "volatile">>,
): RoomSocket => {
  let joined = false;
  let peersSortByIndex = false;
  let waiting: SceneUpdateMessage | null = null;
  const waitingElements = new Map<string, any>();

  const hold = ({ elements, files, ...message }: SceneUpdateMessage) => {
    for (const element of elements ?? []) {
      waitingElements.set(element.id, element);
    }
    waiting = {
      ...waiting,
      ...message,
      elementOrder: message.elementOrder ?? waiting?.elementOrder,
      files: files ? { ...waiting?.files, ...files } : waiting?.files,
    };
  };

  const send = (message: SceneUpdateMessage) => {
    if (!peersSortByIndex) {
      socket.emit("element-update", message);
      return;
    }
    const { elementOrder: _order, ...ordered } = message;
    socket.emit("element-update", ordered);
  };

  return {
    get id() {
      return socket.id;
    },
    emit: (_event, message) => {
      if (joined) send(message);
      else hold(message);
    },
    emitVolatile: (event, payload) => {
      (socket.volatile ?? socket).emit(event, payload);
    },
    setJoined: (next) => {
      joined = next;
      if (!joined || !waiting) return;
      send({ ...waiting, elements: [...waitingElements.values()] });
      waiting = null;
      waitingElements.clear();
    },
    setPeersSortByIndex: (sorts) => {
      peersSortByIndex = sorts;
    },
  };
};
