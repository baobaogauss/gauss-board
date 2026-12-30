import {
  PX_PER_CM,
  type BoardPluginContext,
  type BoardPointerEvent,
  type BoardToolPlugin,
  type GeometryObjectItem,
  type GeometryToolMode,
} from '../core/types';
import { tr } from '../core/i18n';

import {
  filterHiddenFromScene,
  findNearestIntersection,
  hitTestGeometryCircle,
  hitTestGeometryHost,
  hitTestGeometryPoint,
  hitTestGeometryLinear,
  hitTestGeometryLinearOrCircle,
  nextPointLabel,
  projectPointOntoHost,
  resolveGeometry,
} from '../core/geometryEngine';

type GeometryScene = ReturnType<typeof resolveGeometry>;

interface Position {
  x: number;
  y: number;
}

interface GeometryTarget {
  id: string;
  kind: 'point' | 'linear' | 'circle' | 'axes' | 'snap-host' | 'snap-intersection';
  position: Position;
  snapLabel?: string;
  extraHighlightIds?: string[];
}

interface DragState {
  id: string;
  kind: 'point-free' | 'point-on-object' | 'axes-graph' | 'inequality-system' | 'number-line';
  offsetX: number;
  offsetY: number;
}

const SNAP_RADIUS = 22;
const INTERSECTION_SNAP_RADIUS = 16;
const HOST_SNAP_RADIUS = 18;
const SNAP_RING_RADIUS = 12;

const POINT_PLACING_MODES = new Set<GeometryToolMode>([
  'point',
  'segment',
  'line',
  'midpoint',
  'perp-bisector',
  'sym-point',
  'circle',
  'regular-polygon',
  'perpendicular',
  'parallel',
  'sym-line',
  'measure-length',
  'angle-bisector',
  'angle-measure',
  'circumcircle',
  'incircle',
  'angle-fixed',
  'segment-fixed',
  'circle-radius',
  'ray',
  'vector',
  'tangent',
  'polygon',
]);

const highlightIds = new Set<string>();

let activeMode: GeometryToolMode | null = null;
let activePageId: string | null = null;

let selection: GeometryTarget | null = null;
let secondSelection: GeometryTarget | null = null;
let hoveredTarget: GeometryTarget | null = null;
let hoverPosition: Position | null = null;
let dragState: DragState | null = null;

let pendingItems: GeometryObjectItem[] = [];
let polygonVertexIds: string[] = [];

export function getGeometryHighlightIds(): ReadonlySet<string> {
  return highlightIds;
}

function createId(): string {
  return crypto.randomUUID();
}

function resetState(): void {
  selection = null;
  secondSelection = null;
  hoveredTarget = null;
  hoverPosition = null;
  dragState = null;
  pendingItems = [];
  polygonVertexIds = [];
  highlightIds.clear();
}

function synchronizeState(ctx: BoardPluginContext): void {
  const mode = ctx.getToolSettings().geoMode;
  const pageId = ctx.getPage().id;

  if (mode !== activeMode || pageId !== activePageId) {
    resetState();
    activeMode = mode;
    activePageId = pageId;
  }
}

function refreshHighlights(): void {
  highlightIds.clear();

  if (selection) {
    highlightIds.add(selection.id);
  }

  if (hoveredTarget) {
    highlightIds.add(hoveredTarget.id);
    if (hoveredTarget.extraHighlightIds) {
      for (const hid of hoveredTarget.extraHighlightIds) {
        highlightIds.add(hid);
      }
    }
  }

  if (dragState) {
    highlightIds.add(dragState.id);
  }
}

function getItems(ctx: BoardPluginContext): GeometryObjectItem[] {
  return [...ctx.getPage().geometryObjects, ...pendingItems];
}

function readPosition(value: unknown): Position | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  if (
    'x' in value &&
    'y' in value &&
    typeof value.x === 'number' &&
    typeof value.y === 'number' &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y)
  ) {
    return { x: value.x, y: value.y };
  }

  return null;
}

function getResolvedPointPosition(
  scene: GeometryScene,
  id: string,
): Position | null {
  const point = scene.points.get(id);

  if (!point) {
    return null;
  }

  const directPosition = readPosition(point);

  if (directPosition) {
    return directPosition;
  }

  if ('position' in point) {
    return readPosition(point.position);
  }

  if ('pos' in point) {
    return readPosition(point.pos);
  }

  if ('p' in point) {
    return readPosition(point.p);
  }

  if ('point' in point) {
    return readPosition(point.point);
  }

  return null;
}

function hostKindLabel(kind: 'segment' | 'line' | 'circle' | 'polygon'): string {
  switch (kind) {
    case 'segment':
      return tr('Trên đoạn thẳng', 'On segment');
    case 'line':
      return tr('Trên đường thẳng', 'On line');
    case 'circle':
      return tr('Trên đường tròn', 'On circle');
    case 'polygon':
      return tr('Trên cạnh đa giác', 'On polygon edge');
  }
}

/**
 * Smart GeoGebra-style point placement:
 * 1) Existing point within SNAP_RADIUS -> reuse existing point
 * 2) True crossing of 2 lines/circles within INTERSECTION_SNAP_RADIUS -> create `point-intersection`
 * 3) On any segment/line/circle/polygon edge within HOST_SNAP_RADIUS -> create `point-on-object`
 * 4) Empty board -> create `point-free`
 */
function ensurePointAt(
  x: number,
  y: number,
  ctx: BoardPluginContext,
  scene: GeometryScene,
  pendingItems: GeometryObjectItem[],
): string {
  const existing = hitTestGeometryPoint(scene, x, y, SNAP_RADIUS);

  if (existing) {
    return existing.id;
  }

  const allItems = [...ctx.getPage().geometryObjects, ...pendingItems];

  const interHit = findNearestIntersection(scene, x, y, INTERSECTION_SNAP_RADIUS);
  if (interHit) {
    const id = createId();
    pendingItems.push({
      id,
      kind: 'point-intersection',
      label: nextPointLabel(allItems),
      color: '#d97706',
      objAId: interHit.objAId,
      objBId: interHit.objBId,
      index: interHit.index,
    });
    return id;
  }

  const hostHit = hitTestGeometryHost(scene, x, y, HOST_SNAP_RADIUS);
  if (hostHit) {
    const id = createId();
    pendingItems.push({
      id,
      kind: 'point-on-object',
      label: nextPointLabel(allItems),
      color: '#059669',
      hostId: hostHit.hostId,
      param: hostHit.param,
    });
    return id;
  }

  const id = createId();

  pendingItems.push({
    id,
    kind: 'point-free',
    label: nextPointLabel(allItems),
    color: ctx.getToolSettings().geoColor,
    x,
    y,
  });

  return id;
}

function findSmartPointHoverTarget(
  position: Position,
  scene: GeometryScene,
  pointTarget: GeometryTarget | null,
): GeometryTarget | null {
  if (pointTarget) {
    return pointTarget;
  }
  const interHit = findNearestIntersection(
    scene,
    position.x,
    position.y,
    INTERSECTION_SNAP_RADIUS,
  );
  if (interHit) {
    return {
      id: interHit.objAId,
      kind: 'snap-intersection',
      position: { x: interHit.x, y: interHit.y },
      snapLabel: tr('Giao điểm', 'Intersection'),
      extraHighlightIds: [interHit.objBId],
    };
  }
  const hostHit = hitTestGeometryHost(
    scene,
    position.x,
    position.y,
    HOST_SNAP_RADIUS,
  );
  if (hostHit) {
    return {
      id: hostHit.hostId,
      kind: 'snap-host',
      position: { x: hostHit.x, y: hostHit.y },
      snapLabel: hostKindLabel(hostHit.hostKind),
    };
  }
  return null;
}

function makePointTarget(
  scene: GeometryScene,
  id: string,
  fallback: Position,
): GeometryTarget {
  return {
    id,
    kind: 'point',
    position:
      getResolvedPointPosition(scene, id) ??
      fallback,
  };
}

function findTarget(
  position: Position,
  mode: GeometryToolMode,
  scene: GeometryScene,
  items: GeometryObjectItem[],
): GeometryTarget | null {
  const { x, y } = position;

  const point = hitTestGeometryPoint(scene, x, y, SNAP_RADIUS);
  const linear = hitTestGeometryLinear(scene, x, y);

  const pointTarget = point
    ? makePointTarget(scene, point.id, position)
    : null;

  const linearTarget: GeometryTarget | null = linear
    ? {
        id: linear.id,
        kind: 'linear',
        position,
      }
    : null;

  switch (mode) {
    case 'move': {
      if (
        pointTarget &&
        items.some(
          item =>
            item.id === pointTarget.id &&
            (item.kind === 'point-free' || item.kind === 'point-on-object'),
        )
      ) {
        return pointTarget;
      }

      let nearestAxes: GeometryTarget | null = null;
      let nearestDistance = SNAP_RADIUS;

      for (const item of items) {
        if (item.kind !== 'axes-graph') {
          continue;
        }

        const distance = Math.hypot(
          x - item.originX,
          y - item.originY,
        );

        if (distance <= nearestDistance) {
          nearestDistance = distance;
          nearestAxes = {
            id: item.id,
            kind: 'axes',
            position: {
              x: item.originX,
              y: item.originY,
            },
          };
        }
      }

      return nearestAxes;
    }

    case 'midpoint':
    case 'perp-bisector': {
      if (pointTarget) {
        return pointTarget;
      }

      if (
        !selection &&
        linearTarget &&
        items.some(
          item =>
            item.id === linearTarget.id &&
            item.kind === 'segment',
        )
      ) {
        return linearTarget;
      }

      return null;
    }

    case 'perpendicular':
    case 'parallel':
      if (selection?.kind === 'point') {
        return linearTarget;
      }

      if (selection?.kind === 'linear') {
        return pointTarget;
      }

      return pointTarget ?? linearTarget;

    case 'sym-line':
      return selection ? linearTarget : pointTarget;

    case 'point-on-object': {
      const hostHit = hitTestGeometryHost(scene, x, y, HOST_SNAP_RADIUS);
      if (!hostHit) {
        return null;
      }
      return {
        id: hostHit.hostId,
        kind: 'snap-host',
        position: { x: hostHit.x, y: hostHit.y },
        snapLabel: hostKindLabel(hostHit.hostKind),
      };
    }

    case 'toggle-hidden': {
      if (pointTarget) return pointTarget;
      const target = hitTestGeometryLinearOrCircle(scene, x, y, 16);
      if (target) {
        return {
          id: target.id,
          kind: target.kind === 'line' ? 'linear' : 'circle',
          position,
        };
      }
      return null;
    }

    case 'intersection':
    case 'toggle-dashed': {
      const target = hitTestGeometryLinearOrCircle(scene, x, y);

      if (!target) {
        return null;
      }

      return {
        id: target.id,
        kind: target.kind === 'line' ? 'linear' : 'circle',
        position,
      };
    }

    case 'measure-length': {
      if (pointTarget) {
        return pointTarget;
      }
      if (
        !selection &&
        linearTarget &&
        items.some((item) => item.id === linearTarget.id && item.kind === 'segment')
      ) {
        return linearTarget;
      }
      return findSmartPointHoverTarget(position, scene, null);
    }

    case 'rename':
    case 'trace-locus':
      return pointTarget;

    case 'angle-bisector':
    case 'angle-measure':
    case 'circumcircle':
      return findSmartPointHoverTarget(position, scene, pointTarget);

    case 'axes-graph':
      return null;

    default:
      return POINT_PLACING_MODES.has(mode)
        ? findSmartPointHoverTarget(position, scene, pointTarget)
        : pointTarget;
  }
}

function refreshHover(
  ctx: BoardPluginContext,
  position: Position,
): void {
  const items = getItems(ctx);
  const settings = ctx.getToolSettings();
  const fullScene = resolveGeometry(items);
  const scene =
    settings.geoMode === 'toggle-hidden' || settings.showHiddenGeometry
      ? fullScene
      : filterHiddenFromScene(fullScene, items);

  hoverPosition = position;
  hoveredTarget = findTarget(
    position,
    settings.geoMode,
    scene,
    items,
  );

  refreshHighlights();
}

function finishConstruction(
  ctx: BoardPluginContext,
  objects: GeometryObjectItem[],
): void {
  const items = [...pendingItems, ...objects];

  if (items.length > 0) {
    ctx.addGeometryObjects(items);
  }

  pendingItems = [];
  selection = null;

  refreshHighlights();
}

function getSourceLabel(
  ctx: BoardPluginContext,
  sourceId: string,
): string {
  const source = getItems(ctx).find(item => item.id === sourceId);

  return source && 'label' in source
    ? source.label
    : 'A';
}

function getPolygonSides(ctx: BoardPluginContext): number {
  return Math.max(
    3,
    Math.min(12, ctx.getToolSettings().regularPolygonSides),
  );
}

function beginPointSelection(
  position: Position,
  ctx: BoardPluginContext,
  scene: GeometryScene,
): void {
  const id = ensurePointAt(
    position.x,
    position.y,
    ctx,
    scene,
    pendingItems,
  );
  const updatedScene = resolveGeometry(getItems(ctx));

  selection = makePointTarget(updatedScene, id, position);
}

function handleTwoPointConstruction(
  mode:
    | 'segment'
    | 'ray'
    | 'vector'
    | 'line'
    | 'midpoint'
    | 'perp-bisector'
    | 'sym-point'
    | 'circle'
    | 'regular-polygon',
  position: Position,
  ctx: BoardPluginContext,
  scene: GeometryScene,
): void {
  const { geoColor: color } = ctx.getToolSettings();

  if (
    !selection &&
    (mode === 'midpoint' || mode === 'perp-bisector') &&
    hoveredTarget?.kind === 'linear'
  ) {
    const segment = getItems(ctx).find(
      item =>
        item.id === hoveredTarget?.id &&
        item.kind === 'segment',
    );

    if (segment?.kind === 'segment') {
      const { aId, bId } = segment;

      if (mode === 'midpoint') {
        finishConstruction(ctx, [
          {
            id: createId(),
            kind: 'point-midpoint',
            label: nextPointLabel(getItems(ctx)),
            color,
            aId,
            bId,
            showTicks: true,
          },
        ]);
      } else {
        finishConstruction(ctx, [
          {
            id: createId(),
            kind: 'perp-bisector',
            color,
            aId,
            bId,
            showRightAngle: true,
          },
        ]);
      }

      return;
    }
  }

  if (!selection) {
    beginPointSelection(position, ctx, scene);
    return;
  }

  const aId = selection.id;
  const bId = ensurePointAt(
    position.x,
    position.y,
    ctx,
    scene,
    pendingItems,
  );

  if (aId === bId) {
    return;
  }

  const id = createId();
  let object: GeometryObjectItem;

  switch (mode) {
    case 'segment':
      object = {
        id,
        kind: 'segment',
        color,
        aId,
        bId,
      };
      break;

    case 'ray':
      object = {
        id,
        kind: 'ray',
        color,
        originId: aId,
        throughId: bId,
      };
      break;

    case 'vector':
      object = {
        id,
        kind: 'vector',
        color,
        aId,
        bId,
      };
      break;

    case 'line':
      object = {
        id,
        kind: 'line',
        color,
        aId,
        bId,
      };
      break;

    case 'midpoint':
      object = {
        id,
        kind: 'point-midpoint',
        label: nextPointLabel(getItems(ctx)),
        color,
        aId,
        bId,
        showTicks: true,
      };
      break;

    case 'perp-bisector':
      object = {
        id,
        kind: 'perp-bisector',
        color,
        aId,
        bId,
        showRightAngle: true,
      };
      break;

    case 'sym-point':
      object = {
        id,
        kind: 'point-sym-point',
        label: `${getSourceLabel(ctx, aId)}'`,
        color,
        sourceId: aId,
        centerId: bId,
      };
      break;

    case 'circle':
      object = {
        id,
        kind: 'circle',
        color,
        centerId: aId,
        throughId: bId,
      };
      break;

    case 'regular-polygon':
      object = {
        id,
        kind: 'regular-polygon',
        color,
        aId,
        bId,
        sides: getPolygonSides(ctx),
        fillOpacity: 0.14,
      };
      break;
  }

  finishConstruction(ctx, [object]);
}

function handleLinearConstruction(
  mode: 'perpendicular' | 'parallel',
  position: Position,
  ctx: BoardPluginContext,
  scene: GeometryScene,
): void {
  const linear = hitTestGeometryLinear(
    scene,
    position.x,
    position.y,
  );

  if (!selection) {
    if (hoveredTarget?.kind === 'linear') {
      selection = hoveredTarget;
    } else {
      beginPointSelection(position, ctx, scene);
    }

    return;
  }

  let throughId: string;
  let refLineId: string;

  if (selection.kind === 'linear') {
    refLineId = selection.id;

    throughId = ensurePointAt(
      position.x,
      position.y,
      ctx,
      scene,
      pendingItems,
    );
  } else {
    if (!linear) {
      return;
    }

    throughId = selection.id;
    refLineId = linear.id;
  }

  const base = {
    id: createId(),
    color: ctx.getToolSettings().geoColor,
    throughId,
    refLineId,
  };

  const object: GeometryObjectItem =
    mode === 'perpendicular'
      ? {
          ...base,
          kind: 'perpendicular',
          showRightAngle: true,
        }
      : {
          ...base,
          kind: 'parallel',
        };

  finishConstruction(ctx, [object]);
}

function handleLineSymmetry(
  position: Position,
  ctx: BoardPluginContext,
  scene: GeometryScene,
): void {
  if (!selection) {
    beginPointSelection(position, ctx, scene);
    return;
  }

  const axis = hitTestGeometryLinear(
    scene,
    position.x,
    position.y,
  );

  if (!axis) {
    return;
  }

  const sourceId = selection.id;

  finishConstruction(ctx, [
    {
      id: createId(),
      kind: 'point-sym-line',
      label: `${getSourceLabel(ctx, sourceId)}'`,
      color: ctx.getToolSettings().geoColor,
      sourceId,
      axisId: axis.id,
    },
  ]);
}

function handleIntersection(
  position: Position,
  ctx: BoardPluginContext,
  scene: GeometryScene,
): void {
  const target = hitTestGeometryLinearOrCircle(
    scene,
    position.x,
    position.y,
  );

  if (!target) {
    return;
  }

  if (!selection) {
    selection = {
      id: target.id,
      kind: target.kind === 'line' ? 'linear' : 'circle',
      position,
    };

    return;
  }

  if (selection.id === target.id) {
    return;
  }

  const items = getItems(ctx);
  const color = ctx.getToolSettings().geoColor;

  const first: GeometryObjectItem = {
    id: createId(),
    kind: 'point-intersection',
    label: nextPointLabel(items),
    color,
    objAId: selection.id,
    objBId: target.id,
    index: 0,
  };

  const second: GeometryObjectItem = {
    id: createId(),
    kind: 'point-intersection',
    label: nextPointLabel([...items, first]),
    color,
    objAId: selection.id,
    objBId: target.id,
    index: 1,
  };

  const resolved = resolveGeometry([...items, first, second]);

  const objects =
    resolved.points.has(first.id) &&
    resolved.points.has(second.id)
      ? [first, second]
      : [first];

  finishConstruction(ctx, objects);
}

function beginDrag(
  position: Position,
  ctx: BoardPluginContext,
): void {
  if (!hoveredTarget) {
    return;
  }

  const target = ctx.getPage().geometryObjects.find(
    item => item.id === hoveredTarget?.id,
  );

  if (target?.kind === 'point-free') {
    dragState = {
      id: target.id,
      kind: 'point-free',
      offsetX: position.x - target.x,
      offsetY: position.y - target.y,
    };
  } else if (target?.kind === 'point-on-object') {
    dragState = {
      id: target.id,
      kind: 'point-on-object',
      offsetX: 0,
      offsetY: 0,
    };
  } else if (target?.kind === 'axes-graph') {
    dragState = {
      id: target.id,
      kind: 'axes-graph',
      offsetX: position.x - target.originX,
      offsetY: position.y - target.originY,
    };
  } else if (target?.kind === 'inequality-system') {
    dragState = {
      id: target.id,
      kind: 'inequality-system',
      offsetX: position.x - target.originX,
      offsetY: position.y - target.originY,
    };
  } else if (target?.kind === 'number-line') {
    dragState = {
      id: target.id,
      kind: 'number-line',
      offsetX: position.x - target.x,
      offsetY: position.y - target.y,
    };
  }
}

function updateDrag(
  position: Position,
  ctx: BoardPluginContext,
): void {
  const drag = dragState;

  if (!drag) {
    return;
  }

  const x = position.x - drag.offsetX;
  const y = position.y - drag.offsetY;

  if (drag.kind === 'point-on-object') {
    const items = getItems(ctx);
    const scene = resolveGeometry(items);
    const cur = items.find((i) => i.id === drag.id);
    if (cur && cur.kind === 'point-on-object') {
      const nextParam = projectPointOntoHost(scene, cur.hostId, position.x, position.y);
      if (nextParam !== null) {
        ctx.updateGeometryObject(drag.id, (item) =>
          item.kind === 'point-on-object' ? { ...item, param: nextParam } : item,
        );
      }
    }
    return;
  }

  ctx.updateGeometryObject(drag.id, item => {
    if (drag.kind === 'point-free' && item.kind === 'point-free') {
      return {
        ...item,
        x,
        y,
      };
    }

    if (drag.kind === 'axes-graph' && item.kind === 'axes-graph') {
      return {
        ...item,
        originX: x,
        originY: y,
      };
    }

    if (drag.kind === 'inequality-system' && item.kind === 'inequality-system') {
      return {
        ...item,
        originX: x,
        originY: y,
      };
    }

    if (drag.kind === 'number-line' && item.kind === 'number-line') {
      return {
        ...item,
        x,
        y,
      };
    }

    return item;
  });
}

function drawRegularPolygonPreview(
  ctx2d: CanvasRenderingContext2D,
  a: Position,
  b: Position,
  sides: number,
): void {
  const edgeLength = Math.hypot(b.x - a.x, b.y - a.y);

  if (edgeLength < 0.001) {
    return;
  }

  const exteriorAngle = (2 * Math.PI) / sides;

  let angle = Math.atan2(b.y - a.y, b.x - a.x);
  let x = b.x;
  let y = b.y;

  ctx2d.beginPath();
  ctx2d.moveTo(a.x, a.y);
  ctx2d.lineTo(b.x, b.y);

  for (let i = 2; i < sides; i++) {
    angle -= exteriorAngle;
    x += Math.cos(angle) * edgeLength;
    y += Math.sin(angle) * edgeLength;

    ctx2d.lineTo(x, y);
  }

  ctx2d.closePath();
  ctx2d.stroke();
}

function drawConstructionPreview(
  ctx2d: CanvasRenderingContext2D,
  ctx: BoardPluginContext,
  scene: GeometryScene,
): void {
  if (
    !selection ||
    selection.kind !== 'point' ||
    !hoverPosition
  ) {
    return;
  }

  const settings = ctx.getToolSettings();

  const start =
    getResolvedPointPosition(scene, selection.id) ??
    selection.position;

  const end =
    hoveredTarget &&
    (hoveredTarget.kind === 'point' ||
      hoveredTarget.kind === 'snap-host' ||
      hoveredTarget.kind === 'snap-intersection')
      ? hoveredTarget.position
      : hoverPosition;

  const distance = Math.hypot(
    end.x - start.x,
    end.y - start.y,
  );

  if (distance < 0.001) {
    return;
  }

  ctx2d.save();

  ctx2d.strokeStyle = settings.geoColor;
  ctx2d.globalAlpha = 0.55;
  ctx2d.lineWidth = 2;
  ctx2d.lineCap = 'round';
  ctx2d.lineJoin = 'round';
  ctx2d.setLineDash([8, 6]);

  switch (settings.geoMode) {
    case 'circle':
      ctx2d.beginPath();
      ctx2d.arc(start.x, start.y, distance, 0, Math.PI * 2);
      ctx2d.stroke();
      break;

    case 'regular-polygon':
      drawRegularPolygonPreview(
        ctx2d,
        start,
        end,
        getPolygonSides(ctx),
      );
      break;

    default:
      ctx2d.beginPath();
      ctx2d.moveTo(start.x, start.y);
      ctx2d.lineTo(end.x, end.y);
      ctx2d.stroke();
      break;
  }

  ctx2d.restore();
}

function drawSnapRing(
  ctx2d: CanvasRenderingContext2D,
  position: Position,
  color: string,
  radius = SNAP_RING_RADIUS,
): void {
  ctx2d.save();

  ctx2d.globalAlpha = 1;
  ctx2d.setLineDash([]);
  ctx2d.beginPath();
  ctx2d.arc(position.x, position.y, radius, 0, Math.PI * 2);

  ctx2d.strokeStyle = '#ffffff';
  ctx2d.lineWidth = 4.5;
  ctx2d.stroke();

  ctx2d.strokeStyle = color;
  ctx2d.lineWidth = 2.5;
  ctx2d.stroke();

  ctx2d.restore();
}

function handlePointerDown(
  e: BoardPointerEvent,
  ctx: BoardPluginContext,
): void {
  synchronizeState(ctx);

  const settings = ctx.getToolSettings();
  const position = { x: e.x, y: e.y };

  const items = getItems(ctx);
  const fullScene = resolveGeometry(items);
  const scene =
    settings.geoMode === 'toggle-hidden' || settings.showHiddenGeometry
      ? fullScene
      : filterHiddenFromScene(fullScene, items);

  hoverPosition = position;
  hoveredTarget = findTarget(
    position,
    settings.geoMode,
    scene,
    items,
  );

  switch (settings.geoMode) {
    case 'move':
      beginDrag(position, ctx);
      break;

    case 'point':
      ensurePointAt(e.x, e.y, ctx, scene, pendingItems);
      finishConstruction(ctx, []);
      break;

    case 'point-on-object': {
      const hostHit = hitTestGeometryHost(scene, e.x, e.y, HOST_SNAP_RADIUS);
      if (hostHit) {
        finishConstruction(ctx, [
          {
            id: createId(),
            kind: 'point-on-object',
            label: nextPointLabel(getItems(ctx)),
            color: '#059669',
            hostId: hostHit.hostId,
            param: hostHit.param,
          },
        ]);
      }
      break;
    }

    case 'rename': {
      const pt = hitTestGeometryPoint(scene, e.x, e.y, SNAP_RADIUS);
      if (pt) {
        window.dispatchEvent(
          new CustomEvent('gauss:rename-point', {
            detail: {
              scope: '2d',
              id: pt.id,
              currentLabel: pt.label,
            },
          }),
        );
      }
      break;
    }

    case 'trace-locus': {
      const pt = hitTestGeometryPoint(scene, e.x, e.y, SNAP_RADIUS);
      if (pt) {
        ctx.updateGeometryObject(pt.id, (item) => {
          if ('label' in item) {
            return {
              ...item,
              traceEnabled: !item.traceEnabled,
              traceColor: item.traceColor ?? '#e11d48',
            };
          }
          return item;
        });
      }
      break;
    }

    case 'toggle-hidden': {
      // Hit-test points first, then lines/circles, then polygons -> toggle hidden WITHOUT deleting dependent intersections!
      const hitPt = hitTestGeometryPoint(scene, e.x, e.y, 16);
      if (hitPt) {
        ctx.updateGeometryObject(hitPt.id, (item) => ({
          ...item,
          hidden: !item.hidden,
        }));
        break;
      }
      const hitLinearOrCirc = hitTestGeometryLinearOrCircle(scene, e.x, e.y, 16);
      if (hitLinearOrCirc) {
        ctx.updateGeometryObject(hitLinearOrCirc.id, (item) => ({
          ...item,
          hidden: !item.hidden,
        }));
        break;
      }
      for (const poly of scene.polygons.values()) {
        const verts = poly.vertices;
        let hitEdge = false;
        for (let i = 0; i < verts.length; i += 1) {
          const a = verts[i]!;
          const b = verts[(i + 1) % verts.length]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const len2 = dx * dx + dy * dy;
          const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((e.x - a.x) * dx + (e.y - a.y) * dy) / len2)) : 0;
          if (Math.hypot(e.x - (a.x + t * dx), e.y - (a.y + t * dy)) <= 16) {
            hitEdge = true;
            break;
          }
        }
        if (hitEdge) {
          ctx.updateGeometryObject(poly.id, (item) => ({
            ...item,
            hidden: !item.hidden,
          }));
          break;
        }
      }
      break;
    }

    case 'toggle-dashed': {
      const hit = hitTestGeometryLinearOrCircle(scene, e.x, e.y, 16);
      if (hit) {
        ctx.updateGeometryObject(hit.id, (item) => {
          if (
            item.kind === 'segment' ||
            item.kind === 'line' ||
            item.kind === 'ray' ||
            item.kind === 'vector' ||
            item.kind === 'perpendicular' ||
            item.kind === 'parallel' ||
            item.kind === 'perp-bisector' ||
            item.kind === 'angle-bisector' ||
            item.kind === 'circle' ||
            item.kind === 'circle-radius' ||
            item.kind === 'circumcircle' ||
            item.kind === 'incircle' ||
            item.kind === 'tangent' ||
            item.kind === 'polygon'
          ) {
            return { ...item, dashed: !item.dashed };
          }
          return item;
        });
      }
      break;
    }

    case 'measure-length': {
      if (!selection && hoveredTarget?.kind === 'linear') {
        const seg = items.find((i) => i.id === hoveredTarget?.id && i.kind === 'segment');
        if (seg?.kind === 'segment') {
          finishConstruction(ctx, [
            {
              id: createId(),
              kind: 'measure-length',
              color: settings.geoColor,
              aId: seg.aId,
              bId: seg.bId,
            },
          ]);
          break;
        }
      }
      if (!selection) {
        beginPointSelection(position, ctx, scene);
      } else {
        const aId = selection.id;
        const bId = ensurePointAt(position.x, position.y, ctx, scene, pendingItems);
        if (aId !== bId) {
          finishConstruction(ctx, [
            {
              id: createId(),
              kind: 'measure-length',
              color: settings.geoColor,
              aId,
              bId,
            },
          ]);
        }
      }
      break;
    }

    case 'angle-bisector':
    case 'angle-measure':
    case 'circumcircle':
    case 'incircle': {
      const ptId = ensurePointAt(position.x, position.y, ctx, scene, pendingItems);
      if (!selection) {
        selection = { id: ptId, kind: 'point', position };
      } else if (!secondSelection) {
        if (ptId !== selection.id) {
          secondSelection = { id: ptId, kind: 'point', position };
        }
      } else if (ptId !== selection.id && ptId !== secondSelection.id) {
        const aId = selection.id;
        const bId = secondSelection.id;
        const cId = ptId;
        if (settings.geoMode === 'angle-bisector') {
          finishConstruction(ctx, [
            {
              id: createId(),
              kind: 'angle-bisector',
              color: settings.geoColor,
              aId,
              vertexId: bId,
              cId,
            },
          ]);
        } else if (settings.geoMode === 'angle-measure') {
          finishConstruction(ctx, [
            {
              id: createId(),
              kind: 'angle-measure',
              color: '#ea580c',
              aId,
              vertexId: bId,
              cId,
            },
          ]);
        } else if (settings.geoMode === 'incircle') {
          finishConstruction(ctx, [
            {
              id: createId(),
              kind: 'incircle',
              color: settings.geoColor,
              aId,
              bId,
              cId,
              showCenter: true,
            },
          ]);
        } else {
          finishConstruction(ctx, [
            {
              id: createId(),
              kind: 'circumcircle',
              color: settings.geoColor,
              aId,
              bId,
              cId,
              showCenter: true,
            },
          ]);
        }
      }
      break;
    }

    case 'angle-fixed': {
      const ptId = ensurePointAt(position.x, position.y, ctx, scene, pendingItems);
      if (!selection) {
        selection = { id: ptId, kind: 'point', position };
      } else if (ptId !== selection.id) {
        const aId = selection.id;
        const bId = ptId;
        const cId = createId();
        const existingAndPending = [...getItems(ctx), ...pendingItems];
        const cLabel = nextPointLabel(existingAndPending);
        const deg = Number.isFinite(settings.geoFixedAngleDeg)
          ? settings.geoFixedAngleDeg
          : 60;
        const clockwise = Boolean(settings.geoFixedAngleClockwise);
        finishConstruction(ctx, [
          {
            id: createId(),
            kind: 'segment',
            color: settings.geoColor,
            aId,
            bId,
          },
          {
            id: cId,
            kind: 'point-rotated',
            label: cLabel,
            color: settings.geoColor,
            sourceId: aId,
            centerId: bId,
            angleDeg: deg,
            clockwise,
          },
          {
            id: createId(),
            kind: 'segment',
            color: settings.geoColor,
            aId: bId,
            bId: cId,
          },
          {
            id: createId(),
            kind: 'angle-measure',
            color: '#ea580c',
            aId,
            vertexId: bId,
            cId,
          },
        ]);
      }
      break;
    }

    case 'segment-fixed': {
      if (!selection) {
        const aId = ensurePointAt(position.x, position.y, ctx, scene, pendingItems);
        selection = { id: aId, kind: 'point', position };
      } else {
        const aId = selection.id;
        const aPos = scene.points.get(aId) ?? selection.position;
        const dx = position.x - aPos.x;
        const dy = position.y - aPos.y;
        const d = Math.hypot(dx, dy);
        const ux = d > 1e-4 ? dx / d : 1;
        const uy = d > 1e-4 ? dy / d : 0;
        const lenPx = Math.max(
          10,
          (Number.isFinite(settings.geoFixedLengthCm) ? settings.geoFixedLengthCm : 4) *
            PX_PER_CM,
        );
        const bId = createId();
        const bLabel = nextPointLabel([...getItems(ctx), ...pendingItems]);
        finishConstruction(ctx, [
          {
            id: bId,
            kind: 'point-free',
            label: bLabel,
            color: settings.geoColor,
            x: aPos.x + ux * lenPx,
            y: aPos.y + uy * lenPx,
          },
          {
            id: createId(),
            kind: 'segment',
            color: settings.geoColor,
            aId,
            bId,
          },
          {
            id: createId(),
            kind: 'measure-length',
            color: '#0284c7',
            aId,
            bId,
          },
        ]);
      }
      break;
    }

    case 'circle-radius': {
      const centerId = ensurePointAt(position.x, position.y, ctx, scene, pendingItems);
      const rCm = Number.isFinite(settings.geoFixedRadiusCm)
        ? Math.max(0.2, settings.geoFixedRadiusCm)
        : 3;
      finishConstruction(ctx, [
        {
          id: createId(),
          kind: 'circle-radius',
          color: settings.geoColor,
          centerId,
          radiusCm: rCm,
        },
      ]);
      break;
    }

    case 'tangent': {
      const hitCirc = hitTestGeometryCircle(scene, position.x, position.y);
      if (!selection) {
        if (hitCirc) {
          selection = {
            id: hitCirc.id,
            kind: 'circle',
            position: { x: hitCirc.cx, y: hitCirc.cy },
          };
        } else {
          const ptId = ensurePointAt(position.x, position.y, ctx, scene, pendingItems);
          selection = { id: ptId, kind: 'point', position };
        }
      } else if (selection.kind === 'point' && hitCirc) {
        finishConstruction(ctx, [
          {
            id: createId(),
            kind: 'tangent',
            color: settings.geoColor,
            pointId: selection.id,
            circleId: hitCirc.id,
            branch: 0,
          },
          {
            id: createId(),
            kind: 'tangent',
            color: settings.geoColor,
            pointId: selection.id,
            circleId: hitCirc.id,
            branch: 1,
          },
        ]);
      } else if (selection.kind === 'circle') {
        const ptId = ensurePointAt(position.x, position.y, ctx, scene, pendingItems);
        finishConstruction(ctx, [
          {
            id: createId(),
            kind: 'tangent',
            color: settings.geoColor,
            pointId: ptId,
            circleId: selection.id,
            branch: 0,
          },
          {
            id: createId(),
            kind: 'tangent',
            color: settings.geoColor,
            pointId: ptId,
            circleId: selection.id,
            branch: 1,
          },
        ]);
      }
      break;
    }

    case 'polygon': {
      const ptId = ensurePointAt(position.x, position.y, ctx, scene, pendingItems);
      if (polygonVertexIds.length >= 3 && ptId === polygonVertexIds[0]) {
        const vids = [...polygonVertexIds];
        polygonVertexIds = [];
        finishConstruction(ctx, [
          {
            id: createId(),
            kind: 'polygon',
            color: settings.geoColor,
            vertexIds: vids,
            fillOpacity: 0.16,
          },
        ]);
      } else if (!polygonVertexIds.includes(ptId)) {
        polygonVertexIds.push(ptId);
        selection = { id: ptId, kind: 'point', position };
      }
      break;
    }

    case 'segment':
    case 'ray':
    case 'vector':
    case 'line':
    case 'midpoint':
    case 'perp-bisector':
    case 'sym-point':
    case 'circle':
    case 'regular-polygon':
      handleTwoPointConstruction(
        settings.geoMode,
        position,
        ctx,
        scene,
      );
      break;

    case 'perpendicular':
    case 'parallel':
      handleLinearConstruction(
        settings.geoMode,
        position,
        ctx,
        scene,
      );
      break;

    case 'sym-line':
      handleLineSymmetry(position, ctx, scene);
      break;

    case 'intersection':
      handleIntersection(position, ctx, scene);
      break;

    case 'axes-graph':
      finishConstruction(ctx, [
        {
          id: createId(),
          kind: 'axes-graph',
          color: settings.geoColor,
          originX: e.x,
          originY: e.y,
          unitPx: 60,
          xMin: -6,
          xMax: 6,
          yMin: -4,
          yMax: 4,
          functions: [
            {
              id: createId(),
              expr: settings.graphExpr || 'x^2 - 2*x - 3',
              color: '#2563eb',
            },
          ],
        },
      ]);
      break;
  }

  refreshHover(ctx, position);
  ctx.requestRender();
}

export const geometryPlugin: BoardToolPlugin = {
  id: 'geometry',
  get label(): string {
    return tr('Hình học', 'Geometry');
  },
  group: 'geometry',
  shortcut: 'G',
  availableOnStudentTV: false,
  cursorStyle: 'crosshair',

  onPointerDown: handlePointerDown,

  onPointerMove(e, ctx) {
    synchronizeState(ctx);

    const position = { x: e.x, y: e.y };

    if (
      ctx.getToolSettings().geoMode === 'move' &&
      dragState
    ) {
      updateDrag(position, ctx);
    }

    refreshHover(ctx, position);
    ctx.requestRender();
  },

  onPointerUp(e, ctx) {
    synchronizeState(ctx);

    const position = { x: e.x, y: e.y };

    if (dragState) {
      updateDrag(position, ctx);
      dragState = null;
    }

    refreshHover(ctx, position);
    ctx.requestRender();
  },

  onCancel(ctx) {
    resetState();

    activeMode = null;
    activePageId = null;

    ctx.requestRender();
  },

  renderOverlay(ctx2d, pluginCtx) {
    synchronizeState(pluginCtx);

    const { geoColor } = pluginCtx.getToolSettings();
    const scene = resolveGeometry(getItems(pluginCtx));

    drawConstructionPreview(ctx2d, pluginCtx, scene);

    if (selection?.kind === 'point') {
      const position =
        getResolvedPointPosition(scene, selection.id) ??
        selection.position;

      drawSnapRing(ctx2d, position, geoColor, 9);
    }

    if (hoveredTarget) {
      const position =
        hoveredTarget.kind === 'point'
          ? getResolvedPointPosition(scene, hoveredTarget.id) ??
            hoveredTarget.position
          : hoveredTarget.position;

      const ringColor =
        hoveredTarget.kind === 'snap-intersection'
          ? '#d97706'
          : hoveredTarget.kind === 'snap-host'
            ? '#10b981'
            : geoColor;

      drawSnapRing(ctx2d, position, ringColor);

      if (hoveredTarget.snapLabel) {
        ctx2d.save();
        ctx2d.font = '600 12px "Segoe UI", system-ui, sans-serif';
        const tw = ctx2d.measureText(hoveredTarget.snapLabel).width;
        const bw = tw + 14;
        const bh = 22;
        const bx = position.x + 14;
        const by = position.y - 30;
        ctx2d.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx2d.beginPath();
        ctx2d.roundRect(bx, by, bw, bh, 6);
        ctx2d.fill();
        ctx2d.strokeStyle = ringColor;
        ctx2d.lineWidth = 1.4;
        ctx2d.stroke();
        ctx2d.fillStyle = '#f8fafc';
        ctx2d.textAlign = 'center';
        ctx2d.textBaseline = 'middle';
        ctx2d.fillText(hoveredTarget.snapLabel, bx + bw / 2, by + bh / 2);
        ctx2d.restore();
      }
    }
  },
};