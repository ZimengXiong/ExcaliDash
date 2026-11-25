import { sanitizeElementText } from "../security";
import { applyImport } from "./applyImport";
import { applyLayout } from "./applyLayout";
import type { LayoutResult } from "./layout";
import type { Op, OpError } from "./opSchemas";
import {
  type Shape,
  arrowLabelAnchor,
  connectRoute,
  laneOffset,
  selfLoopRoute,
} from "./connectGeometry";
import { EDGE_LABEL_FONT_SIZE } from "./layoutText";
import {
  ExcalidrawElement,
  addBoundElement,
  applyStylePatch,
  centreLabelOn,
  createArrowElement,
  fitLabelInContainer,
  createShapeElement,
  createTextElement,
  removeBoundElement,
  touchElement,
} from "./elementFactory";

export type ApplyOpsContext = {
  snapshotElementsByVersion?: Map<number, ExcalidrawElement[]>;
  layoutByOpIndex?: Map<number, LayoutResult>;
};

export type ApplyOpsSuccess = {
  ok: true;
  elements: ExcalidrawElement[];
  results: { opIndex: number; createdIds?: string[] }[];
  changedIds: Set<string>;
  orderChanged: boolean;
};

export type ApplyOpsFailure = { ok: false; errors: OpError[] };

class Scene {
  elements: ExcalidrawElement[];
  private byId = new Map<string, ExcalidrawElement>();
  changed = new Set<string>();
  orderChanged = false;

  constructor(elements: ExcalidrawElement[]) {
    this.elements = elements.map((el) => ({ ...el }));
    for (const el of this.elements) {
      if (typeof el.id === "string") this.byId.set(el.id, el);
    }
  }

  get(id: string): ExcalidrawElement | undefined {
    return this.byId.get(id);
  }

  getLive(id: string): ExcalidrawElement | undefined {
    const el = this.byId.get(id);
    if (!el || el.isDeleted) return undefined;
    return el;
  }

  add(el: ExcalidrawElement): void {
    this.elements.push(el);
    if (typeof el.id === "string") this.byId.set(el.id, el);
    this.changed.add(el.id);
    this.orderChanged = true;
  }

  markChanged(el: ExcalidrawElement): void {
    touchElement(el);
    this.changed.add(el.id);
  }

  boundLabelOf(container: ExcalidrawElement): ExcalidrawElement | undefined {
    const refs = Array.isArray(container.boundElements)
      ? container.boundElements
      : [];
    for (const ref of refs) {
      if (ref?.type === "text" && typeof ref.id === "string") {
        const label = this.byId.get(ref.id);
        if (label && !label.isDeleted) return label;
      }
    }
    return undefined;
  }
}

const applyAddShape = (scene: Scene, op: Extract<Op, { op: "add_shape" }>) => {
  const w = op.w ?? (op.shape === "text" ? 100 : 120);
  const h = op.h ?? (op.shape === "text" ? 25 : 60);
  const createdIds: string[] = [];

  if (op.shape === "text") {
    const text = sanitizeElementText(op.label ?? "");
    const el = createTextElement(op.x, op.y, text);
    if (op.style) {
      const err = applyStylePatch(el, op.style);
      if (err) return { error: err };
    }
    scene.add(el);
    createdIds.push(el.id);
    return { createdIds };
  }

  const el = createShapeElement(op.shape, op.x, op.y, w, h);
  if (op.style) {
    const err = applyStylePatch(el, op.style);
    if (err) return { error: err };
  }
  scene.add(el);
  createdIds.push(el.id);

  if (op.label !== undefined) {
    const text = sanitizeElementText(op.label);
    const label = createTextElement(0, 0, text, el.id);
    fitLabelInContainer(label, el, text);
    addBoundElement(el, { id: label.id, type: "text" });
    scene.add(label);
    createdIds.push(label.id);
  }
  return { createdIds };
};

/** Arrows already joining these two shapes, in either direction. */
const arrowsBetween = (scene: Scene, a: string, b: string): number => {
  let count = 0;
  for (const el of scene.elements) {
    if (el.isDeleted || (el.type !== "arrow" && el.type !== "line")) continue;
    const s = el.startBinding?.elementId;
    const e = el.endBinding?.elementId;
    if ((s === a && e === b) || (s === b && e === a)) count += 1;
    else if (
      a === b &&
      (el.customData as { selfLoopOf?: unknown } | undefined)?.selfLoopOf === a
    )
      count += 1;
  }
  return count;
};

const shapeOf = (el: ExcalidrawElement): Shape => ({
  type: String(el.type),
  x: Number(el.x ?? 0),
  y: Number(el.y ?? 0),
  width: Number(el.width ?? 0),
  height: Number(el.height ?? 0),
});

const round = (p: { x: number; y: number }) => ({
  x: Math.round(p.x),
  y: Math.round(p.y),
});

const applyConnect = (scene: Scene, op: Extract<Op, { op: "connect" }>) => {
  const from = scene.getLive(op.fromId);
  if (!from) {
    return { error: notFound(op.fromId) };
  }
  const to = scene.getLive(op.toId);
  if (!to) {
    return { error: notFound(op.toId) };
  }
  const arrowType = op.arrowType ?? "arrow";
  const nth = arrowsBetween(scene, from.id, to.id);

  let arrow: ExcalidrawElement;
  if (from.id === to.id) {
    // Binding both ends to one shape makes Excalidraw collapse the arrow onto a
    // single point, so a self-connection keeps its own arc and stays unbound.
    const points = selfLoopRoute(shapeOf(from), nth).map(round);
    const head = points[0];
    arrow = createArrowElement(
      head.x,
      head.y,
      points.map((p) => [p.x - head.x, p.y - head.y] as [number, number]),
      arrowType,
    );
    arrow.customData = { selfLoopOf: from.id };
  } else {
    const route = connectRoute(
      shapeOf(from),
      shapeOf(to),
      op.routing ?? "straight",
      laneOffset(nth),
    );
    const points = route.points.map(round);
    const head = points[0];
    arrow = createArrowElement(
      head.x,
      head.y,
      points.map((p) => [p.x - head.x, p.y - head.y] as [number, number]),
      arrowType,
    );
    // Clearance is baked into the points, so the binding gap stays minimal: a
    // larger gap makes Excalidraw re-project the tip and kink it.
    arrow.startBinding = { elementId: from.id, focus: 0, gap: 1 };
    arrow.endBinding = { elementId: to.id, focus: 0, gap: 1 };
    if (route.elbowed) {
      arrow.elbowed = true;
      arrow.roundness = null;
      arrow.fixedSegments = null;
      arrow.startIsSpecial = null;
      arrow.endIsSpecial = null;
      arrow.startBinding.fixedPoint = route.start.fixedPoint ?? null;
      arrow.endBinding.fixedPoint = route.end.fixedPoint ?? null;
    }
  }
  if (op.style) {
    const err = applyStylePatch(arrow, op.style);
    if (err) return { error: err };
  }
  scene.add(arrow);

  addBoundElement(from, { id: arrow.id, type: "arrow" });
  scene.markChanged(from);
  if (to.id !== from.id) {
    addBoundElement(to, { id: arrow.id, type: "arrow" });
    scene.markChanged(to);
  }

  const createdIds = [arrow.id];
  if (op.label !== undefined) {
    const label = createTextElement(
      0,
      0,
      sanitizeElementText(op.label),
      arrow.id,
      EDGE_LABEL_FONT_SIZE,
    );
    const anchor = arrowLabelAnchor(
      (arrow.points as [number, number][]).map(([x, y]) => ({
        x: arrow.x + x,
        y: arrow.y + y,
      })),
    );
    centreLabelOn(label, anchor.x, anchor.y);
    addBoundElement(arrow, { id: label.id, type: "text" });
    scene.add(label);
    createdIds.push(label.id);
  }
  return { createdIds };
};

const applySetText = (scene: Scene, op: Extract<Op, { op: "set_text" }>) => {
  const el = scene.getLive(op.id);
  if (!el) return { error: notFound(op.id) };
  const text = sanitizeElementText(op.text);

  const container =
    el.type === "text" && typeof el.containerId === "string"
      ? scene.getLive(el.containerId)
      : undefined;
  if (container && !Array.isArray(container.points)) {
    if (fitLabelInContainer(el, container, text)) scene.markChanged(container);
    scene.markChanged(el);
    return {};
  }

  if (el.type === "text") {
    el.text = text;
    el.originalText = text;
    const size = createTextElement(0, 0, text, null, el.fontSize ?? 20);
    el.width = size.width;
    el.height = size.height;
    scene.markChanged(el);
    return {};
  }

  const label = scene.boundLabelOf(el);
  if (label) {
    if (Array.isArray(el.points)) {
      label.text = text;
      label.originalText = text;
      const old = { x: label.x + label.width / 2, y: label.y + label.height / 2 };
      const size = createTextElement(0, 0, text, el.id, label.fontSize ?? 20);
      label.width = size.width;
      label.height = size.height;
      centreLabelOn(label, old.x, old.y);
    } else if (fitLabelInContainer(label, el, text)) {
      scene.markChanged(el);
    }
    scene.markChanged(label);
    return {};
  }

  const created = createTextElement(0, 0, text, el.id);
  if (Array.isArray(el.points)) {
    const anchor = arrowLabelAnchor(
      (el.points as [number, number][]).map(([x, y]) => ({
        x: (el.x ?? 0) + x,
        y: (el.y ?? 0) + y,
      })),
    );
    centreLabelOn(created, anchor.x, anchor.y);
  } else {
    fitLabelInContainer(created, el, text);
  }
  addBoundElement(el, { id: created.id, type: "text" });
  scene.markChanged(el);
  scene.add(created);
  return { createdIds: [created.id] };
};

const applySetStyle = (scene: Scene, op: Extract<Op, { op: "set_style" }>) => {
  const el = scene.getLive(op.id);
  if (!el) return { error: notFound(op.id) };
  const err = applyStylePatch(el, op.style);
  if (err) return { error: err };
  scene.markChanged(el);
  return {};
};

const detachedLabelOf = (scene: Scene, el: ExcalidrawElement) => {
  const custom = el.customData as { layoutLabelId?: unknown } | undefined;
  return typeof custom?.layoutLabelId === "string"
    ? scene.getLive(custom.layoutLabelId)
    : undefined;
};

const applyMove = (scene: Scene, op: Extract<Op, { op: "move" }>) => {
  const el = scene.getLive(op.id);
  if (!el) return { error: notFound(op.id) };
  const dx = op.x !== undefined ? op.x - (el.x ?? 0) : (op.dx ?? 0);
  const dy = op.y !== undefined ? op.y - (el.y ?? 0) : (op.dy ?? 0);

  el.x = (el.x ?? 0) + dx;
  el.y = (el.y ?? 0) + dy;
  scene.markChanged(el);

  for (const label of [scene.boundLabelOf(el), detachedLabelOf(scene, el)]) {
    if (!label) continue;
    label.x = (label.x ?? 0) + dx;
    label.y = (label.y ?? 0) + dy;
    scene.markChanged(label);
  }
  return {};
};

const applyDelete = (scene: Scene, op: Extract<Op, { op: "delete" }>) => {
  const el = scene.getLive(op.id);
  if (!el) return { error: notFound(op.id) };

  el.isDeleted = true;
  scene.markChanged(el);

  for (const label of [scene.boundLabelOf(el), detachedLabelOf(scene, el)]) {
    if (!label) continue;
    label.isDeleted = true;
    scene.markChanged(label);
  }

  for (const other of scene.elements) {
    if (other.id === el.id || other.isDeleted) continue;
    let touched = false;
    if (other.startBinding?.elementId === el.id) {
      other.startBinding = null;
      touched = true;
    }
    if (other.endBinding?.elementId === el.id) {
      other.endBinding = null;
      touched = true;
    }
    if (
      Array.isArray(other.boundElements) &&
      other.boundElements.some((b: any) => b?.id === el.id)
    ) {
      removeBoundElement(other, el.id);
      touched = true;
    }
    if (touched) scene.markChanged(other);
  }
  return {};
};

const applyRevert = (
  scene: Scene,
  op: Extract<Op, { op: "revert_to_snapshot" }>,
  ctx: ApplyOpsContext,
) => {
  const snapshot = ctx.snapshotElementsByVersion?.get(op.version);
  if (!snapshot) {
    return {
      error: {
        code: "SNAPSHOT_NOT_FOUND" as const,
        message: `No snapshot at version ${op.version}`,
      },
    };
  }
  const snapById = new Map<string, ExcalidrawElement>();
  for (const el of snapshot) {
    if (typeof el.id === "string") snapById.set(el.id, el);
  }
  // Element-level compensating update: for every id that differs between the
  // snapshot and the current scene, restore the snapshot copy; ids created
  // after the snapshot are tombstoned.
  const touchedIds = new Set<string>([
    ...snapById.keys(),
    ...scene.elements.map((el) => el.id),
  ]);
  for (const id of touchedIds) {
    const snap = snapById.get(id);
    const cur = scene.get(id);
    if (snap && cur) {
      Object.assign(cur, { ...snap });
      scene.markChanged(cur);
    } else if (snap && !cur) {
      const restored = { ...snap };
      scene.add(restored);
    } else if (!snap && cur && !cur.isDeleted) {
      cur.isDeleted = true;
      scene.markChanged(cur);
    }
  }
  return {};
};

const notFound = (elementId: string): Omit<OpError, "opIndex"> => ({
  code: "ELEMENT_NOT_FOUND",
  message: `Element "${elementId}" not found`,
  elementId,
});

type OpResult = { createdIds?: string[]; error?: Omit<OpError, "opIndex"> };

const dispatch = (
  scene: Scene,
  op: Op,
  ctx: ApplyOpsContext,
  opIndex: number,
): OpResult => {
  switch (op.op) {
    case "add_shape":
      return applyAddShape(scene, op);
    case "layout":
      return applyLayout(scene, op, ctx.layoutByOpIndex?.get(opIndex));
    case "connect":
      return applyConnect(scene, op);
    case "set_text":
      return applySetText(scene, op);
    case "set_style":
      return applySetStyle(scene, op);
    case "move":
      return applyMove(scene, op);
    case "delete":
      return applyDelete(scene, op);
    case "import_elements":
      return applyImport(scene, op);
    case "revert_to_snapshot":
      return applyRevert(scene, op, ctx);
    default:
      return { error: { code: "INVALID_OP", message: "Unknown op" } };
  }
};

/**
 * Validate and apply an op batch against a scene in memory. The whole batch is
 * atomic: if any op fails, no partial scene is returned — only the collected
 * errors. All id/seed/versionNonce/binding integrity is owned here.
 */
export const applyOps = (input: {
  ops: Op[];
  elements: ExcalidrawElement[];
  ctx?: ApplyOpsContext;
}): ApplyOpsSuccess | ApplyOpsFailure => {
  const scene = new Scene(input.elements);
  const ctx = input.ctx ?? {};
  const results: { opIndex: number; createdIds?: string[] }[] = [];
  const errors: OpError[] = [];

  input.ops.forEach((op, opIndex) => {
    const out = dispatch(scene, op, ctx, opIndex);
    if (out.error) {
      errors.push({ ...out.error, opIndex });
      return;
    }
    results.push({ opIndex, createdIds: out.createdIds });
  });

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    elements: scene.elements,
    results,
    changedIds: scene.changed,
    orderChanged: scene.orderChanged,
  };
};
