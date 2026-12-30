import type {
  BoardToolPlugin,
  GeometryObjectItem,
  Solid3DToolMode,
  Solid3DObjectData,
  Solid3DEdgePoint,
  Solid3DSegment,
  Solid3DSectionSpec,
  Vec3,
} from '../core/types';
import { tr } from '../core/i18n';

import {
  buildSolid3DMesh,
  getSolid3DOrientation,
  project3D,
  rotateSolid3DOrientation,
  hitTestSolid3DPoint,
  hitTestSolid3DEdge,
  hitTestSolid3DFace,
  hitTestSolid3DBody,
  nextSolid3DPointLabel,
} from '../core/solid3dEngine';

type PluginContext = Parameters<
  NonNullable<BoardToolPlugin['onPointerDown']>
>[1];

type SolidItem = Extract<GeometryObjectItem, { kind: 'solid-3d' }>;
type PointHit = NonNullable<ReturnType<typeof hitTestSolid3DPoint>>;
type EdgeHit = NonNullable<ReturnType<typeof hitTestSolid3DEdge>>;
type EdgeRef = [string, string];

interface ScreenPoint {
  x: number;
  y: number;
}

interface SolidHit {
  solid: SolidItem;
  point: PointHit | null;
  edge: EdgeHit | null;
}

interface PendingPoint {
  id: string;
  position: ScreenPoint;
}

interface HoverState {
  solidId: string;
  pointId?: string;
  edge?: EdgeRef;
  edgeT?: number;
  faceIndex?: number;
  position: ScreenPoint;
}

type DragState =
  | {
      kind: 'orbit' | 'move';
      solidId: string;
      lastX: number;
      lastY: number;
    }
  | {
      kind: 'edge-point';
      solidId: string;
      pointId: string;
    };

const POINT_COLOR = '#dc2626';
const HIGHLIGHT_COLOR = '#2563eb';
const EDGE_HIT_RADIUS = 18;

let selectedSolidId: string | null = null;
let activeMode: Solid3DToolMode | null = null;
let pendingPoints: PendingPoint[] = [];
let hoverState: HoverState | null = null;
let dragState: DragState | null = null;

// -----------------------------------------------------------------------------
// Shared selection state
// -----------------------------------------------------------------------------

export function getSelectedSolid3DId(): string | null {
  return selectedSolidId;
}

export function setSelectedSolid3DId(id: string | null): void {
  if (selectedSolidId === id) return;

  selectedSolidId = id;
  clearInteraction();
}

export function getSolid3DHighlightInfo() {
  return {
    solidId: selectedSolidId,
    selectedSolidId,
    pendingPointIds: pendingPoints.map((point) => point.id),
    hoverSolidId: hoverState?.solidId,
    hoverPointId: hoverState?.pointId,
    hoverEdge: hoverState?.edge,
    hoverFaceIndex: hoverState?.faceIndex,
  };
}

function clearInteraction(): void {
  pendingPoints = [];
  hoverState = null;
  dragState = null;
}

function getMode(ctx: PluginContext): Solid3DToolMode {
  const mode = ctx.getToolSettings().solid3dMode ?? 'orbit';

  if (activeMode !== mode) {
    clearInteraction();
    activeMode = mode;
  }

  if (selectedSolidId !== null && !findSolid(ctx, selectedSolidId)) {
    setSelectedSolid3DId(null);
  }

  return mode;
}

// -----------------------------------------------------------------------------
// Geometry helpers
// -----------------------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function createId(): string {
  return crypto.randomUUID();
}

function getSolids(ctx: PluginContext): SolidItem[] {
  return (ctx.getPage()?.geometryObjects ?? []).filter(
    (item): item is SolidItem => item.kind === 'solid-3d',
  );
}

function findSolid(
  ctx: PluginContext,
  id: string | null,
): SolidItem | null {
  if (id === null) return null;

  return getSolids(ctx).find((item) => item.id === id) ?? null;
}

function getFallbackSolid(ctx: PluginContext): SolidItem | null {
  const selected = findSolid(ctx, selectedSolidId);

  if (selected) return selected;

  const solids = getSolids(ctx);
  return solids[solids.length - 1] ?? null;
}

function pickSolid(
  ctx: PluginContext,
  x: number,
  y: number,
  edgeRadius = EDGE_HIT_RADIUS,
): SolidHit | null {
  const solids = getSolids(ctx);

  for (let index = solids.length - 1; index >= 0; index--) {
    const solid = solids[index];
    const { data } = solid;

    const point = hitTestSolid3DPoint(data, x, y);
    const edge = hitTestSolid3DEdge(data, x, y, edgeRadius);

    if (point || edge || hitTestSolid3DBody(data, x, y)) {
      return { solid, point, edge };
    }
  }

  return null;
}

function updateSolid(
  ctx: PluginContext,
  solid: SolidItem,
  data: Solid3DObjectData,
): void {
  ctx.updateGeometryObject(solid.id, (item) =>
    item.kind === 'solid-3d' ? { ...item, data } : item,
  );
}

function getPointId(hit: PointHit): string | null {
  if ('pointId' in hit && typeof hit.pointId === 'string') {
    return hit.pointId;
  }

  if ('id' in hit && typeof hit.id === 'string') {
    return hit.id;
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readVec3(value: unknown): Vec3 | null {
  if (!isRecord(value)) return null;

  const { x, y, z } = value;

  if (
    typeof x === 'number' &&
    typeof y === 'number' &&
    typeof z === 'number'
  ) {
    return { x, y, z };
  }

  const position = value.position ?? value.point ?? value.pos ?? value.p;

  return position && position !== value ? readVec3(position) : null;
}

function getVertexPosition(
  data: Solid3DObjectData,
  vertexId: string,
): Vec3 | null {
  const mesh: unknown = buildSolid3DMesh(data.preset);

  if (!isRecord(mesh)) return null;

  const { vertices } = mesh;

  if (Array.isArray(vertices)) {
    const vertex: unknown = vertices.find(
      (candidate: unknown) =>
        isRecord(candidate) && candidate.id === vertexId,
    );

    return readVec3(vertex);
  }

  if (vertices instanceof Map) {
    return readVec3(vertices.get(vertexId));
  }

  if (isRecord(vertices)) {
    return readVec3(vertices[vertexId]);
  }

  return null;
}

function interpolate3D(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

function projectEdgePoint(
  data: Solid3DObjectData,
  edgeA: string,
  edgeB: string,
  t: number,
): ScreenPoint | null {
  const a = getVertexPosition(data, edgeA);
  const b = getVertexPosition(data, edgeB);

  if (!a || !b) return null;

  return project3D(interpolate3D(a, b, t), data);
}

function projectPoint(
  data: Solid3DObjectData,
  pointId: string,
): ScreenPoint | null {
  const edgePoint = data.edgePoints.find((point) => point.id === pointId);

  if (edgePoint) {
    return projectEdgePoint(
      data,
      edgePoint.edgeA,
      edgePoint.edgeB,
      edgePoint.t,
    );
  }

  const vertex = getVertexPosition(data, pointId);

  return vertex ? project3D(vertex, data) : null;
}

function projectOntoEdge(
  data: Solid3DObjectData,
  point: Solid3DEdgePoint,
  position: ScreenPoint,
): number | null {
  const a = projectEdgePoint(data, point.edgeA, point.edgeB, 0);
  const b = projectEdgePoint(data, point.edgeA, point.edgeB, 1);

  if (a && b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared > 1e-8) {
      return (
        ((position.x - a.x) * dx + (position.y - a.y) * dy) /
        lengthSquared
      );
    }
  }

  const hit = hitTestSolid3DEdge(
    data,
    position.x,
    position.y,
    EDGE_HIT_RADIUS,
  );

  if (!hit) return null;

  if (hit.edgeA === point.edgeA && hit.edgeB === point.edgeB) {
    return hit.t;
  }

  if (hit.edgeA === point.edgeB && hit.edgeB === point.edgeA) {
    return 1 - hit.t;
  }

  return null;
}

// -----------------------------------------------------------------------------
// Point and section construction
// -----------------------------------------------------------------------------

function createEdgePoint(
  ctx: PluginContext,
  data: Solid3DObjectData,
  hit: EdgeHit,
): Solid3DEdgePoint {
  const ratio = ctx.getToolSettings().solid3dRatio;

  return {
    id: createId(),
    label: nextSolid3DPointLabel(data),
    edgeA: hit.edgeA,
    edgeB: hit.edgeB,
    t: clamp(typeof ratio === 'number' ? ratio : hit.t, 0, 1),
    color: POINT_COLOR,
  };
}

function appendEdgePoint(
  ctx: PluginContext,
  solid: SolidItem,
  hit: EdgeHit,
): Solid3DEdgePoint {
  const point = createEdgePoint(ctx, solid.data, hit);

  updateSolid(ctx, solid, {
    ...solid.data,
    edgePoints: [...solid.data.edgePoints, point],
  });

  return point;
}

function resolveConstructionPoint(
  ctx: PluginContext,
  target: SolidHit,
  position: ScreenPoint,
  allowAutoCreate: boolean,
): PendingPoint | null {
  const { solid, point, edge } = target;

  if (point) {
    const id = getPointId(point);

    if (id !== null) {
      return {
        id,
        position: projectPoint(solid.data, id) ?? position,
      };
    }
  }

  if (!allowAutoCreate || !edge) return null;

  const ratio = ctx.getToolSettings().solid3dRatio;
  const t = clamp(typeof ratio === 'number' ? ratio : edge.t, 0, 1);

  const existing = solid.data.edgePoints.find(
    (candidate) =>
      (candidate.edgeA === edge.edgeA &&
        candidate.edgeB === edge.edgeB &&
        Math.abs(candidate.t - t) < 1e-4) ||
      (candidate.edgeA === edge.edgeB &&
        candidate.edgeB === edge.edgeA &&
        Math.abs(candidate.t - (1 - t)) < 1e-4),
  );

  const edgePoint = existing ?? appendEdgePoint(ctx, solid, edge);

  return {
    id: edgePoint.id,
    position:
      projectEdgePoint(
        solid.data,
        edgePoint.edgeA,
        edgePoint.edgeB,
        edgePoint.t,
      ) ?? position,
  };
}

function appendPendingPoint(point: PendingPoint): boolean {
  if (pendingPoints.some((candidate) => candidate.id === point.id)) {
    return false;
  }

  pendingPoints = [...pendingPoints, point];
  return true;
}

function appendSegment(ctx: PluginContext, solid: SolidItem): void {
  const [from, to] = pendingPoints;

  if (!from || !to || from.id === to.id) return;

  const segment: Solid3DSegment = {
    id: createId(),
    fromId: from.id,
    toId: to.id,
    color: ctx.getToolSettings().geoColor,
    style: 'auto',
  };

  updateSolid(ctx, solid, {
    ...solid.data,
    extraSegments: [...solid.data.extraSegments, segment],
  });

  pendingPoints = [];
}

type SectionReference =
  | { mode: 'three-points' }
  | { mode: 'point-parallel-face'; refFaceIndex: number }
  | { mode: 'two-points-parallel-edge'; refEdge: EdgeRef };

function appendSection(
  ctx: PluginContext,
  solid: SolidItem,
  reference: SectionReference,
): void {
  const section: Solid3DSectionSpec = {
    id: createId(),
    ...reference,
    pointIds: pendingPoints.map((point) => point.id),
    color: ctx.getToolSettings().solid3dSectionColor,
    fillOpacity: 0.28,
    showAuxLines: true,
    cutawayTop: false,
  };

  updateSolid(ctx, solid, {
    ...solid.data,
    sections: [...solid.data.sections, section],
  });

  pendingPoints = [];
  hoverState = null;
}

function handleConstruction(
  ctx: PluginContext,
  target: SolidHit,
  mode: Solid3DToolMode,
  position: ScreenPoint,
): boolean {
  const { solid, edge } = target;

  if (mode === 'section-par-face' && pendingPoints.length === 1) {
    const face = hitTestSolid3DFace(solid.data, position.x, position.y);

    if (!face) return false;

    appendSection(ctx, solid, {
      mode: 'point-parallel-face',
      refFaceIndex: face.faceIndex,
    });

    return true;
  }

  if (mode === 'section-par-edge' && pendingPoints.length === 2) {
    if (!edge) return false;

    appendSection(ctx, solid, {
      mode: 'two-points-parallel-edge',
      refEdge: [edge.edgeA, edge.edgeB],
    });

    return true;
  }

  const point = resolveConstructionPoint(
    ctx,
    target,
    position,
    true,
  );

  if (!point || !appendPendingPoint(point)) return false;

  // Retrieve the current object after any automatically created edge point.
  const currentSolid = findSolid(ctx, solid.id);

  if (!currentSolid) {
    pendingPoints = [];
    return false;
  }

  if (mode === 'connect' && pendingPoints.length === 2) {
    appendSegment(ctx, currentSolid);
  }

  if (mode === 'section-3pts' && pendingPoints.length === 3) {
    appendSection(ctx, currentSolid, {
      mode: 'three-points',
    });
  }

  return true;
}

// -----------------------------------------------------------------------------
// Drag interactions
// -----------------------------------------------------------------------------

function startEdgePointDrag(target: SolidHit): boolean {
  if (!target.point?.isEdgePoint) return false;

  const pointId = getPointId(target.point);

  if (!pointId) return false;

  dragState = {
    kind: 'edge-point',
    solidId: target.solid.id,
    pointId,
  };

  return true;
}

function handleDrag(
  ctx: PluginContext,
  position: ScreenPoint,
): boolean {
  const drag = dragState;

  if (!drag) return false;

  const solid = findSolid(ctx, drag.solidId);

  if (!solid) {
    dragState = null;
    return false;
  }

  const { data } = solid;

  switch (drag.kind) {
    case 'orbit': {
      const dx = position.x - drag.lastX;
      const dy = position.y - drag.lastY;
      const nextOrientation = rotateSolid3DOrientation(
        getSolid3DOrientation(data),
        dx,
        dy,
        0.0085,
      );

      updateSolid(ctx, solid, {
        ...data,
        orientation: nextOrientation,
        yaw: data.yaw + dx * 0.0085,
        pitch: data.pitch + dy * 0.007,
      });

      drag.lastX = position.x;
      drag.lastY = position.y;
      break;
    }

    case 'move': {
      const dx = position.x - drag.lastX;
      const dy = position.y - drag.lastY;

      updateSolid(ctx, solid, {
        ...data,
        cx: data.cx + dx,
        cy: data.cy + dy,
      });

      drag.lastX = position.x;
      drag.lastY = position.y;
      break;
    }

    case 'edge-point': {
      const point = data.edgePoints.find(
        (candidate) => candidate.id === drag.pointId,
      );

      if (!point) {
        dragState = null;
        return false;
      }

      const projectedRatio = projectOntoEdge(data, point, position);

      if (projectedRatio === null) return true;

      const t = clamp(projectedRatio, 0.04, 0.96);

      if (Math.abs(t - point.t) < 1e-6) return true;

      updateSolid(ctx, solid, {
        ...data,
        edgePoints: data.edgePoints.map((candidate) =>
          candidate.id === point.id
            ? { ...candidate, t }
            : candidate,
        ),
      });

      hoverState = {
        solidId: solid.id,
        pointId: point.id,
        position:
          projectEdgePoint(data, point.edgeA, point.edgeB, t) ??
          position,
      };

      break;
    }
  }

  return true;
}

// -----------------------------------------------------------------------------
// Hover and canvas overlay
// -----------------------------------------------------------------------------

function updateHover(
  ctx: PluginContext,
  mode: Solid3DToolMode,
  position: ScreenPoint,
): void {
  hoverState = null;

  const target = pickSolid(ctx, position.x, position.y);

  if (!target) return;

  const { solid, point, edge } = target;

  const awaitingFace =
    mode === 'section-par-face' &&
    pendingPoints.length === 1 &&
    selectedSolidId === solid.id;

  const awaitingEdge =
    mode === 'section-par-edge' &&
    pendingPoints.length === 2 &&
    selectedSolidId === solid.id;

  if (awaitingFace) {
    const face = hitTestSolid3DFace(solid.data, position.x, position.y);

    if (face) {
      hoverState = {
        solidId: solid.id,
        faceIndex: face.faceIndex,
        position,
      };
    }

    return;
  }

  if (!awaitingEdge && point) {
    const pointId = getPointId(point);

    if (pointId !== null) {
      hoverState = {
        solidId: solid.id,
        pointId,
        position: projectPoint(solid.data, pointId) ?? position,
      };

      return;
    }
  }

  if (edge) {
    hoverState = {
      solidId: solid.id,
      edge: [edge.edgeA, edge.edgeB],
      edgeT: edge.t,
      position:
        projectEdgePoint(
          solid.data,
          edge.edgeA,
          edge.edgeB,
          edge.t,
        ) ?? position,
    };
  }
}

function drawHoverRing(
  ctx: CanvasRenderingContext2D,
  position: ScreenPoint,
): void {
  ctx.beginPath();
  ctx.arc(position.x, position.y, 9, 0, Math.PI * 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.strokeStyle = HIGHLIGHT_COLOR;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawSelectionBadge(
  ctx: CanvasRenderingContext2D,
  position: ScreenPoint,
  index: number,
): void {
  const x = position.x + 12;
  const y = position.y - 13;

  ctx.beginPath();
  ctx.arc(position.x, position.y, 7, 0, Math.PI * 2);
  ctx.strokeStyle = HIGHLIGHT_COLOR;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fillStyle = HIGHLIGHT_COLOR;
  ctx.fill();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index + 1), x, y + 0.5);
}

function renderOverlay(
  ctx2d: CanvasRenderingContext2D,
  pluginCtx: PluginContext,
): void {
  getMode(pluginCtx);

  ctx2d.save();
  ctx2d.setLineDash([]);

  if (hoverState) {
    const solid = findSolid(pluginCtx, hoverState.solidId);

    if (solid) {
      let position = hoverState.position;

      if (hoverState.pointId) {
        position =
          projectPoint(solid.data, hoverState.pointId) ?? position;
      } else if (hoverState.edge && hoverState.edgeT !== undefined) {
        position =
          projectEdgePoint(
            solid.data,
            hoverState.edge[0],
            hoverState.edge[1],
            hoverState.edgeT,
          ) ?? position;
      }

      if (hoverState.pointId || hoverState.edge) {
        drawHoverRing(ctx2d, position);
      }
    }
  }

  const selectedSolid = findSolid(pluginCtx, selectedSolidId);

  if (selectedSolid) {
    pendingPoints.forEach((point, index) => {
      const position =
        projectPoint(selectedSolid.data, point.id) ?? point.position;

      drawSelectionBadge(ctx2d, position, index);
    });
  }

  ctx2d.restore();
}

// -----------------------------------------------------------------------------
// Board tool plugin
// -----------------------------------------------------------------------------

export const solid3dPlugin: BoardToolPlugin = {
  id: 'solid3d',
  get label(): string {
    return tr('Không gian 3D', '3D Solid');
  },
  group: 'geometry',
  shortcut: '3',
  availableOnStudentTV: false,
  cursorStyle: 'grab',

  onPointerDown(e, ctx) {
    const mode = getMode(ctx);
    const target = pickSolid(ctx, e.x, e.y);

    if (target) {
      setSelectedSolid3DId(target.solid.id);
    }

    switch (mode) {
      case 'orbit':
      case 'move': {
        const solid = target?.solid ?? getFallbackSolid(ctx);

        if (!solid) return false;

        setSelectedSolid3DId(solid.id);

        if (mode === 'orbit' && target && startEdgePointDrag(target)) {
          return true;
        }

        hoverState = null;

        dragState = {
          kind: mode,
          solidId: solid.id,
          lastX: e.x,
          lastY: e.y,
        };

        return true;
      }

      case 'add-point': {
        if (!target) return false;

        if (startEdgePointDrag(target)) return true;

        if (!target.edge) return false;

        appendEdgePoint(ctx, target.solid, target.edge);

        return true;
      }

      case 'rename': {
        if (!target?.point) return false;
        const ptId = getPointId(target.point);
        if (!ptId) return false;
        window.dispatchEvent(
          new CustomEvent('gauss:rename-point', {
            detail: {
              scope: '3d',
              solidId: target.solid.id,
              pointId: ptId,
              isEdgePoint: Boolean(target.point.isEdgePoint),
              currentLabel: target.point.label,
            },
          }),
        );
        return true;
      }

      case 'connect':
      case 'section-3pts':
      case 'section-par-face':
      case 'section-par-edge': {
        if (!target) return false;

        return handleConstruction(ctx, target, mode, {
          x: e.x,
          y: e.y,
        });
      }
    }
  },

  onPointerMove(e, ctx) {
    const mode = getMode(ctx);
    const position = { x: e.x, y: e.y };

    if (dragState) {
      handleDrag(ctx, position);
      ctx.requestRender();
      return;
    }

    updateHover(ctx, mode, position);
    ctx.requestRender();
  },

  onPointerUp() {
    const wasDragging = dragState !== null;

    dragState = null;

    return wasDragging;
  },

  renderOverlay,

  onCancel() {
    clearInteraction();
    activeMode = null;
  },
};