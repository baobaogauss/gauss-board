import {
  EMPTY_MULTI_SELECTION,
  type BoardImageItem,
  type BoardPage,
  type BoardPluginContext,
  type BoardPointerEvent,
  type BoardToolPlugin,
  type GeometryObjectItem,
  type LatexItem,
  type MultiSelection,
  type Quaternion,
  type StrokeItem,
  type WindowRole,
} from '../core/types';
import { getLatexBounds, hitTestLatexNode } from '../core/latexEngine';
import {
  isPdfExpandableImage,
  scalePdfImageItem,
} from '../core/pdfGapEngine';
import { tr } from '../core/i18n';
import { formatProblemForBoxWidth } from '../core/tutor/problemFormatter';
import { getAlgebraWidgetBounds } from '../core/algebraEngine';
import {
  buildSolid3DMesh,
  getSolid3DBounds,
  getSolid3DOrientation,
  hitTestSolid3DBody,
  hitTestSolid3DEdge,
  hitTestSolid3DExtraSegment,
  hitTestSolid3DPoint,
  project3D,
  rotateSolid3DOrientation,
  solid3DEdgeKey,
} from '../core/solid3dEngine';
import {
  filterHiddenFromScene,
  hitTestGeometryPoint,
  projectPointOntoHost,
  resolveGeometry,
} from '../core/geometryEngine';

const MIN_IMAGE_SIZE = 80;
const MIN_LATEX_FONT_SIZE = 20;
const MAX_LATEX_FONT_SIZE = 140;
const HANDLE_HIT_SIZE = 20;
const HANDLE_DRAW_SIZE = 13;
const ROTATE_HANDLE_OFFSET = 34;
const ROTATE_HANDLE_RADIUS = 14;
const SELECTION_COLOR = '#2563eb';
const LASSO_COLOR = '#6366f1';
const ROTATE_COLOR = '#10b981';

type CornerDirection = -1 | 1;

export interface SelectionBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Corner {
  x: number;
  y: number;
  directionX: CornerDirection;
  directionY: CornerDirection;
}

type AlgebraWidgetItem = Extract<
  GeometryObjectItem,
  { kind: 'axes-graph' | 'inequality-system' | 'number-line' | 'variation-table' }
>;

type Solid3DItem = Extract<GeometryObjectItem, { kind: 'solid-3d' }>;

function isAlgebraWidget(item: GeometryObjectItem): item is AlgebraWidgetItem {
  return (
    item.kind === 'axes-graph' ||
    item.kind === 'inequality-system' ||
    item.kind === 'number-line' ||
    item.kind === 'variation-table'
  );
}

function is2DGeometryItem(item: GeometryObjectItem): boolean {
  return item.kind !== 'solid-3d' && !isAlgebraWidget(item);
}

function selectionCount(sel: MultiSelection): number {
  return (
    sel.strokeIds.length +
    sel.imageIds.length +
    sel.latexIds.length +
    sel.geoIds.length
  );
}

// -----------------------------------------------------------------------------
// 2D Dependency DAG Helpers
// -----------------------------------------------------------------------------

function getReferencedGeoIds(item: GeometryObjectItem): string[] {
  const refs: string[] = [];
  const rec = item as Record<string, unknown>;
  const keys = [
    'aId',
    'bId',
    'cId',
    'centerId',
    'throughId',
    'vertexId',
    'sourceId',
    'axisId',
    'refLineId',
    'hostId',
    'objAId',
    'objBId',
    'obj1Id',
    'obj2Id',
  ];
  for (const k of keys) {
    const val = rec[k];
    if (typeof val === 'string' && val.length > 0) {
      refs.push(val);
    }
  }
  return refs;
}

export function collectConnected2DComponent(
  items: readonly GeometryObjectItem[],
  seedId: string,
): { componentIds: Set<string>; freePointIds: Set<string> } {
  const byId = new Map<string, GeometryObjectItem>();
  const adj = new Map<string, Set<string>>();

  for (const item of items) {
    if (!is2DGeometryItem(item)) continue;
    byId.set(item.id, item);
    if (!adj.has(item.id)) adj.set(item.id, new Set());
  }

  for (const item of byId.values()) {
    for (const refId of getReferencedGeoIds(item)) {
      if (!byId.has(refId)) continue;
      adj.get(item.id)!.add(refId);
      adj.get(refId)!.add(item.id);
    }
  }

  const componentIds = new Set<string>();
  const freePointIds = new Set<string>();
  if (!byId.has(seedId)) return { componentIds, freePointIds };

  const queue: string[] = [seedId];
  componentIds.add(seedId);

  while (queue.length > 0) {
    const curId = queue.shift()!;
    const item = byId.get(curId);
    if (item?.kind === 'point-free') {
      freePointIds.add(curId);
    }
    const neighbors = adj.get(curId);
    if (!neighbors) continue;
    for (const nextId of neighbors) {
      if (!componentIds.has(nextId)) {
        componentIds.add(nextId);
        queue.push(nextId);
      }
    }
  }

  return { componentIds, freePointIds };
}

/**
 * Strict downstream dependency deletion:
 * Deleting a single 2D segment/circle/line deletes ONLY that object and objects
 * that strictly depend ON it (e.g. a point-on-object locked onto that segment),
 * NEVER its parent vertices or sibling edges of a polygon/triangle!
 */
export function collectGeoDeleteIds(
  items: readonly GeometryObjectItem[],
  targetId: string,
): string[] {
  const target = items.find((i) => i.id === targetId);
  if (!target) return [];
  if (target.kind === 'solid-3d' || isAlgebraWidget(target)) {
    return [targetId];
  }
  const toDelete = new Set<string>([targetId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of items) {
      if (toDelete.has(item.id)) continue;
      const refs = getReferencedGeoIds(item);
      if (refs.some((r) => toDelete.has(r))) {
        toDelete.add(item.id);
        changed = true;
      }
    }
  }
  return Array.from(toDelete);
}

// -----------------------------------------------------------------------------
// Bounds & Hit-Test Utilities (Strokes, Images, LaTeX, 2D, 3D, Algebra)
// -----------------------------------------------------------------------------

export function getStrokeBounds(stroke: StrokeItem): SelectionBounds | null {
  const pad = Math.max(6, stroke.size * 0.75);
  if (stroke.shape?.type === 'line') {
    const minX = Math.min(stroke.shape.x1, stroke.shape.x2);
    const maxX = Math.max(stroke.shape.x1, stroke.shape.x2);
    const minY = Math.min(stroke.shape.y1, stroke.shape.y2);
    const maxY = Math.max(stroke.shape.y1, stroke.shape.y2);
    return {
      x: minX - pad,
      y: minY - pad,
      width: Math.max(14, maxX - minX + pad * 2),
      height: Math.max(14, maxY - minY + pad * 2),
    };
  }
  if (stroke.shape?.type === 'circle') {
    const { cx, cy, r } = stroke.shape;
    return {
      x: cx - r - pad,
      y: cy - r - pad,
      width: Math.max(16, (r + pad) * 2),
      height: Math.max(16, (r + pad) * 2),
    };
  }
  if (stroke.points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of stroke.points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  return {
    x: minX - pad,
    y: minY - pad,
    width: Math.max(14, maxX - minX + pad * 2),
    height: Math.max(14, maxY - minY + pad * 2),
  };
}

function getSingle2DItemBounds(
  scene: ReturnType<typeof resolveGeometry>,
  id: string,
): SelectionBounds | null {
  const pad = 14;
  const pt = scene.points.get(id);
  if (pt) {
    return { x: pt.x - pad, y: pt.y - pad, width: pad * 2, height: pad * 2 };
  }
  const line = scene.lines.get(id);
  if (line) {
    const minX = Math.min(line.x1, line.x2);
    const maxX = Math.max(line.x1, line.x2);
    const minY = Math.min(line.y1, line.y2);
    const maxY = Math.max(line.y1, line.y2);
    return {
      x: minX - pad,
      y: minY - pad,
      width: Math.max(28, maxX - minX + pad * 2),
      height: Math.max(28, maxY - minY + pad * 2),
    };
  }
  const circle = scene.circles.get(id);
  if (circle) {
    return {
      x: circle.cx - circle.r - pad,
      y: circle.cy - circle.r - pad,
      width: (circle.r + pad) * 2,
      height: (circle.r + pad) * 2,
    };
  }
  const poly = scene.polygons.get(id);
  if (poly && poly.vertices.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const v of poly.vertices) {
      if (v.x < minX) minX = v.x;
      if (v.y < minY) minY = v.y;
      if (v.x > maxX) maxX = v.x;
      if (v.y > maxY) maxY = v.y;
    }
    return {
      x: minX - pad,
      y: minY - pad,
      width: Math.max(28, maxX - minX + pad * 2),
      height: Math.max(28, maxY - minY + pad * 2),
    };
  }
  const am = scene.angleMeasures.find((m) => m.id === id);
  if (am) {
    return { x: am.vertex.x - 48, y: am.vertex.y - 48, width: 96, height: 96 };
  }
  const lm = scene.lengthMeasures.find((m) => m.id === id);
  if (lm) {
    const mx = (lm.a.x + lm.b.x) / 2;
    const my = (lm.a.y + lm.b.y) / 2 - 14;
    return { x: mx - 42, y: my - 18, width: 84, height: 36 };
  }
  return null;
}

function unionBounds(list: SelectionBounds[]): SelectionBounds | null {
  if (list.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of list) {
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function getMultiSelectionBounds(
  page: BoardPage,
  sel: MultiSelection,
): SelectionBounds | null {
  const boxes: SelectionBounds[] = [];

  if (sel.strokeIds.length > 0) {
    const sSet = new Set(sel.strokeIds);
    for (const s of page.strokes) {
      if (!sSet.has(s.id)) continue;
      const b = getStrokeBounds(s);
      if (b) boxes.push(b);
    }
  }
  if (sel.imageIds.length > 0) {
    const iSet = new Set(sel.imageIds);
    for (const img of page.images) {
      if (iSet.has(img.id)) {
        boxes.push({ x: img.x, y: img.y, width: img.width, height: img.height });
      }
    }
  }
  if (sel.latexIds.length > 0) {
    const lSet = new Set(sel.latexIds);
    for (const node of page.latexNodes) {
      if (lSet.has(node.id)) boxes.push(getLatexBounds(node));
    }
  }
  if (sel.geoIds.length > 0) {
    const gSet = new Set(sel.geoIds);
    let scene: ReturnType<typeof resolveGeometry> | null = null;
    for (const g of page.geometryObjects) {
      if (!gSet.has(g.id)) continue;
      if (g.kind === 'solid-3d') {
        boxes.push(getSolid3DBounds(g.data));
      } else if (isAlgebraWidget(g)) {
        boxes.push(getAlgebraWidgetBounds(g));
      } else {
        if (!scene) scene = resolveGeometry(page.geometryObjects);
        const b = getSingle2DItemBounds(scene, g.id);
        if (b) boxes.push(b);
      }
    }
  }

  return unionBounds(boxes);
}

function rectsIntersect(a: SelectionBounds, b: SelectionBounds): boolean {
  return (
    a.x <= b.x + b.width &&
    a.x + a.width >= b.x &&
    a.y <= b.y + b.height &&
    a.y + a.height >= b.y
  );
}

function containsRect(bounds: SelectionBounds, x: number, y: number): boolean {
  return (
    x >= bounds.x &&
    x <= bounds.x + bounds.width &&
    y >= bounds.y &&
    y <= bounds.y + bounds.height
  );
}

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function pointInPolygon(
  x: number,
  y: number,
  verts: ReadonlyArray<{ x: number; y: number }>,
): boolean {
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const xi = verts[i]!.x;
    const yi = verts[i]!.y;
    const xj = verts[j]!.x;
    const yj = verts[j]!.y;
    const intersect =
      yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function hitTestStroke(stroke: StrokeItem, x: number, y: number, tol = 12): boolean {
  const b = getStrokeBounds(stroke);
  if (!b || !containsRect({ x: b.x - tol, y: b.y - tol, width: b.width + tol * 2, height: b.height + tol * 2 }, x, y)) {
    return false;
  }
  const hitR = Math.max(tol, stroke.size * 0.65 + 6);
  if (stroke.shape?.type === 'line') {
    return distToSegment(x, y, stroke.shape.x1, stroke.shape.y1, stroke.shape.x2, stroke.shape.y2) <= hitR;
  }
  if (stroke.shape?.type === 'circle') {
    return Math.abs(Math.hypot(x - stroke.shape.cx, y - stroke.shape.cy) - stroke.shape.r) <= hitR;
  }
  const pts = stroke.points;
  if (pts.length === 1) {
    return Math.hypot(x - pts[0]!.x, y - pts[0]!.y) <= hitR;
  }
  for (let i = 1; i < pts.length; i += 1) {
    if (distToSegment(x, y, pts[i - 1]!.x, pts[i - 1]!.y, pts[i]!.x, pts[i]!.y) <= hitR) {
      return true;
    }
  }
  return false;
}

function strokeIntersectsRect(stroke: StrokeItem, rect: SelectionBounds): boolean {
  const b = getStrokeBounds(stroke);
  if (!b || !rectsIntersect(b, rect)) return false;
  if (stroke.shape?.type === 'line') {
    for (let k = 0; k <= 8; k += 1) {
      const t = k / 8;
      const px = stroke.shape.x1 + (stroke.shape.x2 - stroke.shape.x1) * t;
      const py = stroke.shape.y1 + (stroke.shape.y2 - stroke.shape.y1) * t;
      if (containsRect(rect, px, py)) return true;
    }
    return false;
  }
  if (stroke.shape?.type === 'circle') {
    return true;
  }
  for (const pt of stroke.points) {
    if (containsRect(rect, pt.x, pt.y)) return true;
  }
  return false;
}

function strokeInsideLasso(
  stroke: StrokeItem,
  lasso: ReadonlyArray<{ x: number; y: number }>,
  lassoBox: SelectionBounds,
): boolean {
  const b = getStrokeBounds(stroke);
  if (!b || !rectsIntersect(b, lassoBox)) return false;
  if (stroke.shape?.type === 'line') {
    let hits = 0;
    for (let k = 0; k <= 6; k += 1) {
      const t = k / 6;
      const px = stroke.shape.x1 + (stroke.shape.x2 - stroke.shape.x1) * t;
      const py = stroke.shape.y1 + (stroke.shape.y2 - stroke.shape.y1) * t;
      if (pointInPolygon(px, py, lasso)) hits += 1;
    }
    return hits >= 2;
  }
  if (stroke.shape?.type === 'circle') {
    return pointInPolygon(stroke.shape.cx, stroke.shape.cy, lasso);
  }
  if (stroke.points.length === 0) return false;
  let insideCount = 0;
  const step = Math.max(1, Math.floor(stroke.points.length / 40));
  let sampled = 0;
  for (let i = 0; i < stroke.points.length; i += step) {
    sampled += 1;
    if (pointInPolygon(stroke.points[i]!.x, stroke.points[i]!.y, lasso)) {
      insideCount += 1;
    }
  }
  return insideCount / Math.max(1, sampled) >= 0.35;
}

function rectInsideLasso(
  box: SelectionBounds,
  lasso: ReadonlyArray<{ x: number; y: number }>,
  lassoBox: SelectionBounds,
): boolean {
  if (!rectsIntersect(box, lassoBox)) return false;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  if (pointInPolygon(cx, cy, lasso)) return true;
  let cornersInside = 0;
  for (const c of [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x, y: box.y + box.height },
    { x: box.x + box.width, y: box.y + box.height },
  ]) {
    if (pointInPolygon(c.x, c.y, lasso)) cornersInside += 1;
  }
  return cornersInside >= 2;
}

function collectMarqueeSelection(
  page: BoardPage,
  rect: SelectionBounds,
): MultiSelection {
  const strokeIds: string[] = [];
  const imageIds: string[] = [];
  const latexIds: string[] = [];
  const geoSet = new Set<string>();

  for (const s of page.strokes) {
    if (strokeIntersectsRect(s, rect)) strokeIds.push(s.id);
  }
  for (const img of page.images) {
    if (rectsIntersect(img, rect)) imageIds.push(img.id);
  }
  for (const node of page.latexNodes) {
    if (rectsIntersect(getLatexBounds(node), rect)) latexIds.push(node.id);
  }

  const scene = resolveGeometry(page.geometryObjects);
  for (const g of page.geometryObjects) {
    if (g.kind === 'solid-3d') {
      if (rectsIntersect(getSolid3DBounds(g.data), rect)) geoSet.add(g.id);
    } else if (isAlgebraWidget(g)) {
      if (rectsIntersect(getAlgebraWidgetBounds(g), rect)) geoSet.add(g.id);
    } else {
      const pt = scene.points.get(g.id);
      if (pt && containsRect(rect, pt.x, pt.y)) {
        const comp = collectConnected2DComponent(page.geometryObjects, g.id);
        for (const cid of comp.componentIds) geoSet.add(cid);
      }
    }
  }

  return {
    strokeIds,
    imageIds,
    latexIds,
    geoIds: Array.from(geoSet),
  };
}

function collectLassoSelection(
  page: BoardPage,
  lasso: ReadonlyArray<{ x: number; y: number }>,
): MultiSelection {
  if (lasso.length < 3) return { ...EMPTY_MULTI_SELECTION };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of lasso) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const lassoBox: SelectionBounds = {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };

  const strokeIds: string[] = [];
  const imageIds: string[] = [];
  const latexIds: string[] = [];
  const geoSet = new Set<string>();

  for (const s of page.strokes) {
    if (strokeInsideLasso(s, lasso, lassoBox)) strokeIds.push(s.id);
  }
  for (const img of page.images) {
    if (rectInsideLasso(img, lasso, lassoBox)) imageIds.push(img.id);
  }
  for (const node of page.latexNodes) {
    if (rectInsideLasso(getLatexBounds(node), lasso, lassoBox)) {
      latexIds.push(node.id);
    }
  }

  const scene = resolveGeometry(page.geometryObjects);
  for (const g of page.geometryObjects) {
    if (g.kind === 'solid-3d') {
      if (rectInsideLasso(getSolid3DBounds(g.data), lasso, lassoBox)) {
        geoSet.add(g.id);
      }
    } else if (isAlgebraWidget(g)) {
      if (rectInsideLasso(getAlgebraWidgetBounds(g), lasso, lassoBox)) {
        geoSet.add(g.id);
      }
    } else {
      const pt = scene.points.get(g.id);
      if (pt && pointInPolygon(pt.x, pt.y, lasso)) {
        const comp = collectConnected2DComponent(page.geometryObjects, g.id);
        for (const cid of comp.componentIds) geoSet.add(cid);
      }
    }
  }

  return {
    strokeIds,
    imageIds,
    latexIds,
    geoIds: Array.from(geoSet),
  };
}

type Hit2DKind =
  | 'point-free'
  | 'point-on-object'
  | 'point-derived'
  | 'length-measure'
  | 'angle-measure'
  | 'circle'
  | 'line'
  | 'polygon';

function hitTest2DFigure(
  items: GeometryObjectItem[],
  x: number,
  y: number,
  tol = 14,
  includeHidden = false,
): { id: string; hitKind: Hit2DKind } | null {
  const fullScene = resolveGeometry(items);
  const scene = includeHidden ? fullScene : filterHiddenFromScene(fullScene, items);

  // 1. Points first (free, point-on-object, midpoint, intersection, etc.)
  const hitPt = hitTestGeometryPoint(scene, x, y, 16);
  if (hitPt) {
    const raw = items.find((i) => i.id === hitPt.id);
    if (raw?.kind === 'point-free') {
      return { id: raw.id, hitKind: 'point-free' };
    }
    if (raw?.kind === 'point-on-object') {
      return { id: raw.id, hitKind: 'point-on-object' };
    }
    if (raw) {
      return { id: raw.id, hitKind: 'point-derived' };
    }
  }

  // 2. Length measure badges & angle measure arcs
  for (const lm of scene.lengthMeasures) {
    const mx = (lm.a.x + lm.b.x) / 2;
    const my = (lm.a.y + lm.b.y) / 2 - 14;
    if (Math.abs(x - mx) <= 44 && Math.abs(y - my) <= 18) {
      return { id: lm.id, hitKind: 'length-measure' };
    }
  }
  for (const am of scene.angleMeasures) {
    if (Math.hypot(x - am.vertex.x, y - am.vertex.y) <= 44) {
      return { id: am.id, hitKind: 'angle-measure' };
    }
  }

  // 3. Circles (rim)
  let bestCircle: { id: string; d: number } | null = null;
  for (const circle of scene.circles.values()) {
    const d = Math.abs(Math.hypot(x - circle.cx, y - circle.cy) - circle.r);
    if (d <= tol && (!bestCircle || d < bestCircle.d)) {
      bestCircle = { id: circle.id, d };
    }
  }

  // 4. Lines & Segments (prefer nearest edge!)
  let bestLine: { id: string; d: number } | null = null;
  for (const line of scene.lines.values()) {
    let d = Infinity;
    if (line.infinite) {
      const dx = line.x2 - line.x1;
      const dy = line.y2 - line.y1;
      const len = Math.hypot(dx, dy);
      if (len > 1e-4) {
        d = Math.abs((x - line.x1) * dy - (y - line.y1) * dx) / len;
      }
    } else {
      d = distToSegment(x, y, line.x1, line.y1, line.x2, line.y2);
    }
    if (d <= tol && (!bestLine || d < bestLine.d)) {
      bestLine = { id: line.id, d };
    }
  }

  if (bestLine && bestCircle) {
    return bestLine.d <= bestCircle.d
      ? { id: bestLine.id, hitKind: 'line' }
      : { id: bestCircle.id, hitKind: 'circle' };
  }
  if (bestLine) return { id: bestLine.id, hitKind: 'line' };
  if (bestCircle) return { id: bestCircle.id, hitKind: 'circle' };

  // 5. Polygons (edge or interior)
  for (const poly of scene.polygons.values()) {
    if (pointInPolygon(x, y, poly.vertices)) {
      return { id: poly.id, hitKind: 'polygon' };
    }
  }

  // 6. Circle interior fallback
  for (const circle of scene.circles.values()) {
    if (Math.hypot(x - circle.cx, y - circle.cy) <= circle.r) {
      return { id: circle.id, hitKind: 'circle' };
    }
  }

  return null;
}

// -----------------------------------------------------------------------------
// Selection Handle Geometry
// -----------------------------------------------------------------------------

function getCorners(bounds: SelectionBounds): Corner[] {
  return [
    { x: bounds.x, y: bounds.y, directionX: -1, directionY: -1 },
    { x: bounds.x + bounds.width, y: bounds.y, directionX: 1, directionY: -1 },
    { x: bounds.x, y: bounds.y + bounds.height, directionX: -1, directionY: 1 },
    {
      x: bounds.x + bounds.width,
      y: bounds.y + bounds.height,
      directionX: 1,
      directionY: 1,
    },
  ];
}

function findCorner(
  bounds: SelectionBounds,
  x: number,
  y: number,
  zoom = 1,
): Corner | undefined {
  const halfSize = (HANDLE_HIT_SIZE / 2) / Math.max(0.4, Math.min(2.5, zoom));
  return getCorners(bounds).find(
    (corner) =>
      Math.abs(corner.x - x) <= halfSize &&
      Math.abs(corner.y - y) <= halfSize,
  );
}

function findSideHandle(
  bounds: SelectionBounds,
  x: number,
  y: number,
  zoom = 1,
): 'west' | 'east' | undefined {
  const invZ = 1 / Math.max(0.4, Math.min(2.5, zoom));
  const hitW = 14 * invZ;
  const hitH = Math.min(bounds.height * 0.36, 20 * invZ);
  const midY = bounds.y + bounds.height / 2;
  if (Math.abs(y - midY) > hitH) return undefined;
  if (Math.abs(x - bounds.x) <= hitW) return 'west';
  if (Math.abs(x - (bounds.x + bounds.width)) <= hitW) return 'east';
  return undefined;
}

function getSolidRotateHandlePos(bounds: SelectionBounds): { x: number; y: number } {
  return {
    x: bounds.x + bounds.width / 2,
    y: bounds.y - ROTATE_HANDLE_OFFSET,
  };
}

function hitTestSolidRotateHandle(
  bounds: SelectionBounds,
  x: number,
  y: number,
  zoom = 1,
): boolean {
  const handle = getSolidRotateHandlePos(bounds);
  const hitR = (ROTATE_HANDLE_RADIUS + 6) / Math.max(0.4, Math.min(2.5, zoom));
  return Math.hypot(x - handle.x, y - handle.y) <= hitR;
}

// -----------------------------------------------------------------------------
// Unified Drag State Machine (Single + Multi-Group + Marquee + Lasso)
// -----------------------------------------------------------------------------

interface DragBase {
  editId?: string;
  pageId: string;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
}

type SelectionDrag =
  | (DragBase & {
      kind: 'marquee';
    })
  | (DragBase & {
      kind: 'lasso';
      points: Array<{ x: number; y: number }>;
    })
  | (DragBase & {
      kind: 'move-group' | 'resize-group';
      editId: string;
      selection: MultiSelection;
      freePointIds: Set<string>;
      originStrokes: StrokeItem[];
      originImages: BoardImageItem[];
      originNodes: LatexItem[];
      originGeo: GeometryObjectItem[];
      bounds: SelectionBounds;
      directionX?: CornerDirection;
      directionY?: CornerDirection;
    })
  | (DragBase & {
      kind: 'reflow-latex-width';
      editId: string;
      nodeId: string;
      edge: 'west' | 'east';
      rawSourceText: string;
      originNodes: LatexItem[];
      bounds: SelectionBounds;
      lastReflowAt: number;
      lastWidth: number;
    })
  | (DragBase & {
      kind: 'rotate-solid3d';
      editId: string;
      solid: Solid3DItem;
      originGeo: GeometryObjectItem[];
      originOrientation: Quaternion;
      bounds: SelectionBounds;
    })
  | (DragBase & {
      kind: 'move-2d-point';
      editId: string;
      pointId: string;
      originX: number;
      originY: number;
      originGeo: GeometryObjectItem[];
    })
  | (DragBase & {
      kind: 'slide-2d-point';
      editId: string;
      pointId: string;
      hostId: string;
      originGeo: GeometryObjectItem[];
    })
  | (DragBase & {
      kind: 'slide-3d-edge-point';
      editId: string;
      solidId: string;
      pointId: string;
      edgeA: string;
      edgeB: string;
      originGeo: GeometryObjectItem[];
    });

const drags = new Map<WindowRole, SelectionDrag>();
let last3DPointClick: { solidId: string; pointId: string; time: number } | null = null;

function collectSelected2DFreePoints(
  geoItems: GeometryObjectItem[],
  geoIds: string[],
): Set<string> {
  const byId = new Map(geoItems.map((g) => [g.id, g]));
  const freeIds = new Set<string>();
  const visited = new Set<string>();

  const collectUpstreamFree = (id: string): void => {
    if (visited.has(id)) return;
    visited.add(id);
    const item = byId.get(id);
    if (!item || !is2DGeometryItem(item)) return;
    if (item.kind === 'point-free') {
      freeIds.add(item.id);
      return;
    }
    for (const refId of getReferencedGeoIds(item)) {
      collectUpstreamFree(refId);
    }
  };

  for (const id of geoIds) {
    collectUpstreamFree(id);
  }
  return freeIds;
}

function startGroupDrag(
  kind: 'move-group' | 'resize-group',
  page: BoardPage,
  sel: MultiSelection,
  bounds: SelectionBounds,
  event: BoardPointerEvent,
  ctx: BoardPluginContext,
  corner?: Corner,
): void {
  const editId = ctx.beginEdit(page.id);
  const freePointIds = collectSelected2DFreePoints(
    page.geometryObjects,
    sel.geoIds,
  );
  drags.set(ctx.role, {
    kind,
    editId,
    pageId: page.id,
    selection: structuredClone(sel),
    freePointIds,
    originStrokes: structuredClone(page.strokes),
    originImages: structuredClone(page.images),
    originNodes: structuredClone(page.latexNodes),
    originGeo: structuredClone(page.geometryObjects),
    bounds,
    directionX: corner?.directionX,
    directionY: corner?.directionY,
    startX: event.x,
    startY: event.y,
    lastX: event.x,
    lastY: event.y,
  });
}

function applyDragPreview(
  drag: SelectionDrag,
  event: BoardPointerEvent,
  ctx: BoardPluginContext,
): void {
  if (drag.lastX === event.x && drag.lastY === event.y) return;
  const stepDx = event.x - drag.lastX;
  const stepDy = event.y - drag.lastY;
  drag.lastX = event.x;
  drag.lastY = event.y;

  if (drag.kind === 'marquee') {
    ctx.requestRender();
    return;
  }

  if (drag.kind === 'reflow-latex-width') {
    const now = performance.now();
    const dx = event.x - drag.startX;
    const origW = Math.max(220, drag.bounds.width);
    const origRight = drag.bounds.x + origW;
    const nextWidth = Math.round(
      Math.max(260, Math.min(1560, origW + (drag.edge === 'east' ? dx : -dx))),
    );
    if (
      Math.abs(nextWidth - drag.lastWidth) < 10 &&
      now - drag.lastReflowAt < 50
    ) {
      return;
    }
    if (now - drag.lastReflowAt < 45 && event.type === 'move') {
      return;
    }
    drag.lastReflowAt = now;
    drag.lastWidth = nextWidth;

    const nextX = drag.edge === 'west' ? origRight - nextWidth : drag.bounds.x;
    const nextNodes = drag.originNodes.map((n) => {
      if (n.id !== drag.nodeId) return n;
      const tex = formatProblemForBoxWidth(
        drag.rawSourceText,
        nextWidth,
        n.fontSize,
        n.renderStyle,
      );
      return {
        ...n,
        x: nextX,
        boxWidth: nextWidth,
        tex,
      };
    });
    ctx.previewEdit(drag.editId, { latexNodes: nextNodes });
    return;
  }

  if (drag.kind === 'lasso') {
    const prev = drag.points[drag.points.length - 1];
    if (!prev || Math.hypot(event.x - prev.x, event.y - prev.y) >= 4) {
      drag.points.push({ x: event.x, y: event.y });
    }
    ctx.requestRender();
    return;
  }

  const dx = event.x - drag.startX;
  const dy = event.y - drag.startY;

  if (drag.kind === 'rotate-solid3d') {
    drag.originOrientation = rotateSolid3DOrientation(
      drag.originOrientation,
      stepDx,
      stepDy,
      0.009,
    );
    const nextGeo = drag.originGeo.map((obj) =>
      obj.id === drag.solid.id && obj.kind === 'solid-3d'
        ? {
            ...obj,
            data: {
              ...drag.solid.data,
              orientation: drag.originOrientation,
              yaw: drag.solid.data.yaw + dx * 0.009,
              pitch: drag.solid.data.pitch + dy * 0.007,
            },
          }
        : obj,
    );
    ctx.previewEdit(drag.editId, { geometryObjects: nextGeo });
    return;
  }

  if (drag.kind === 'move-2d-point') {
    const nextGeo = drag.originGeo.map((obj) =>
      obj.id === drag.pointId && obj.kind === 'point-free'
        ? { ...obj, x: drag.originX + dx, y: drag.originY + dy }
        : obj,
    );
    ctx.previewEdit(drag.editId, { geometryObjects: nextGeo });
    return;
  }

  if (drag.kind === 'slide-2d-point') {
    const scene = resolveGeometry(drag.originGeo);
    const nextParam = projectPointOntoHost(scene, drag.hostId, event.x, event.y);
    if (nextParam !== null) {
      const nextGeo = drag.originGeo.map((obj) =>
        obj.id === drag.pointId && obj.kind === 'point-on-object'
          ? { ...obj, param: nextParam }
          : obj,
      );
      ctx.previewEdit(drag.editId, { geometryObjects: nextGeo });
    }
    return;
  }

  if (drag.kind === 'slide-3d-edge-point') {
    const solid = drag.originGeo.find(
      (g): g is Solid3DItem => g.id === drag.solidId && g.kind === 'solid-3d',
    );
    if (solid) {
      const mesh = buildSolid3DMesh(solid.data.preset);
      const va = mesh.vertices[drag.edgeA];
      const vb = mesh.vertices[drag.edgeB];
      if (va && vb) {
        const pa = project3D(va, solid.data);
        const pb = project3D(vb, solid.data);
        const dx2 = pb.x - pa.x;
        const dy2 = pb.y - pa.y;
        const lenSq = dx2 * dx2 + dy2 * dy2;
        if (lenSq > 1e-6) {
          const t = Math.max(
            0.04,
            Math.min(0.96, ((event.x - pa.x) * dx2 + (event.y - pa.y) * dy2) / lenSq),
          );
          const nextGeo = drag.originGeo.map((obj) =>
            obj.id === drag.solidId && obj.kind === 'solid-3d'
              ? {
                  ...obj,
                  data: {
                    ...obj.data,
                    edgePoints: obj.data.edgePoints.map((ep) =>
                      ep.id === drag.pointId ? { ...ep, t } : ep,
                    ),
                  },
                }
              : obj,
          );
          ctx.previewEdit(drag.editId, { geometryObjects: nextGeo });
        }
      }
    }
    return;
  }

  const strokeSet = new Set(drag.selection.strokeIds);
  const imageSet = new Set(drag.selection.imageIds);
  const latexSet = new Set(drag.selection.latexIds);
  const geoSet = new Set(drag.selection.geoIds);

  if (drag.kind === 'move-group') {
    const patch: {
      strokes?: StrokeItem[];
      images?: BoardImageItem[];
      latexNodes?: LatexItem[];
      geometryObjects?: GeometryObjectItem[];
    } = {};

    if (strokeSet.size > 0) {
      patch.strokes = drag.originStrokes.map((s) => {
        if (!strokeSet.has(s.id)) return s;
        return {
          ...s,
          points: s.points.map((pt) => ({ ...pt, x: pt.x + dx, y: pt.y + dy })),
          ...(s.shape?.type === 'line'
            ? {
                shape: {
                  type: 'line' as const,
                  x1: s.shape.x1 + dx,
                  y1: s.shape.y1 + dy,
                  x2: s.shape.x2 + dx,
                  y2: s.shape.y2 + dy,
                },
              }
            : s.shape?.type === 'circle'
              ? {
                  shape: {
                    type: 'circle' as const,
                    cx: s.shape.cx + dx,
                    cy: s.shape.cy + dy,
                    r: s.shape.r,
                  },
                }
              : {}),
        };
      });
    }

    if (imageSet.size > 0) {
      patch.images = drag.originImages.map((img) =>
        imageSet.has(img.id)
          ? { ...img, x: img.x + dx, y: img.y + dy }
          : img,
      );
    }

    if (latexSet.size > 0) {
      patch.latexNodes = drag.originNodes.map((n) =>
        latexSet.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n,
      );
    }

    if (geoSet.size > 0 || drag.freePointIds.size > 0) {
      patch.geometryObjects = drag.originGeo.map((obj) => {
        if (obj.kind === 'point-free' && drag.freePointIds.has(obj.id)) {
          return { ...obj, x: obj.x + dx, y: obj.y + dy };
        }
        if (!geoSet.has(obj.id)) return obj;
        if (obj.kind === 'solid-3d') {
          return {
            ...obj,
            data: { ...obj.data, cx: obj.data.cx + dx, cy: obj.data.cy + dy },
          };
        }
        if (obj.kind === 'axes-graph' || obj.kind === 'inequality-system') {
          return { ...obj, originX: obj.originX + dx, originY: obj.originY + dy };
        }
        if (obj.kind === 'number-line' || obj.kind === 'variation-table') {
          return { ...obj, x: obj.x + dx, y: obj.y + dy };
        }
        return obj;
      });
    }

    ctx.previewEdit(drag.editId, patch);
    return;
  }

  // Unified Proportional (or Shift-Free) Group / Single Resize around opposite anchor corner
  const dirX = drag.directionX!;
  const dirY = drag.directionY!;
  const origW = Math.max(1, drag.bounds.width);
  const origH = Math.max(1, drag.bounds.height);
  const anchorX = dirX === -1 ? drag.bounds.x + origW : drag.bounds.x;
  const anchorY = dirY === -1 ? drag.bounds.y + origH : drag.bounds.y;

  const isSingleVariationTable =
    selectionCount(drag.selection) === 1 &&
    drag.selection.geoIds.length === 1 &&
    drag.originGeo.find((g) => g.id === drag.selection.geoIds[0])?.kind === 'variation-table';

  const freeAxes = event.shiftKey || isSingleVariationTable;
  let sx: number;
  let sy: number;
  if (freeAxes) {
    sx = Math.max(0.2, Math.min(5, (origW + dirX * dx) / origW));
    sy = Math.max(0.2, Math.min(5, (origH + dirY * dy) / origH));
  } else {
    const diagX = dirX * origW;
    const diagY = dirY * origH;
    const delta = (dx * diagX + dy * diagY) / (diagX * diagX + diagY * diagY);
    const s = Math.max(0.2, Math.min(5, 1 + delta));
    sx = s;
    sy = s;
  }
  const sUniform = Math.sqrt(sx * sy);

  const patch: {
    strokes?: StrokeItem[];
    images?: BoardImageItem[];
    latexNodes?: LatexItem[];
    geometryObjects?: GeometryObjectItem[];
  } = {};

  if (strokeSet.size > 0) {
    patch.strokes = drag.originStrokes.map((s) => {
      if (!strokeSet.has(s.id)) return s;
      return {
        ...s,
        size: Math.max(1.5, Math.min(48, s.size * sUniform)),
        points: s.points.map((pt) => ({
          ...pt,
          x: anchorX + (pt.x - anchorX) * sx,
          y: anchorY + (pt.y - anchorY) * sy,
        })),
        ...(s.shape?.type === 'line'
          ? {
              shape: {
                type: 'line' as const,
                x1: anchorX + (s.shape.x1 - anchorX) * sx,
                y1: anchorY + (s.shape.y1 - anchorY) * sy,
                x2: anchorX + (s.shape.x2 - anchorX) * sx,
                y2: anchorY + (s.shape.y2 - anchorY) * sy,
              },
            }
          : s.shape?.type === 'circle'
            ? {
                shape: {
                  type: 'circle' as const,
                  cx: anchorX + (s.shape.cx - anchorX) * sx,
                  cy: anchorY + (s.shape.cy - anchorY) * sy,
                  r: Math.max(6, s.shape.r * sUniform),
                },
              }
            : {}),
      };
    });
  }

  if (imageSet.size > 0) {
    const hasPdfInSelection = drag.originImages.some(
      (img) => imageSet.has(img.id) && isPdfExpandableImage(img),
    );
    const effSx = hasPdfInSelection ? sUniform : sx;
    const effSy = hasPdfInSelection ? sUniform : sy;
    patch.images = drag.originImages.map((img) => {
      if (!imageSet.has(img.id)) return img;
      const w = Math.max(MIN_IMAGE_SIZE, img.width * effSx);
      const h = Math.max(MIN_IMAGE_SIZE, img.height * effSy);
      const x = anchorX + (img.x - anchorX) * effSx;
      const y = anchorY + (img.y - anchorY) * effSy;
      return scalePdfImageItem(img, x, y, w, h);
    });
  }

  if (latexSet.size > 0) {
    patch.latexNodes = drag.originNodes.map((n) => {
      if (!latexSet.has(n.id)) return n;
      const baseFont = n.fontSize || 40;
      const fontSize = Math.max(
        MIN_LATEX_FONT_SIZE,
        Math.min(MAX_LATEX_FONT_SIZE, Math.round(baseFont * sUniform)),
      );
      const realS = fontSize / baseFont;
      const b = getLatexBounds(n);
      return {
        ...n,
        fontSize,
        width: Math.max(48, Math.round(b.width * realS)),
        height: Math.max(36, Math.round(b.height * realS)),
        x: anchorX + (n.x - anchorX) * sx,
        y: anchorY + (n.y - anchorY) * sy,
      };
    });
  }

  if (geoSet.size > 0 || drag.freePointIds.size > 0) {
    patch.geometryObjects = drag.originGeo.map((obj) => {
      if (obj.kind === 'point-free' && drag.freePointIds.has(obj.id)) {
        return {
          ...obj,
          x: anchorX + (obj.x - anchorX) * sUniform,
          y: anchorY + (obj.y - anchorY) * sUniform,
        };
      }
      if (!geoSet.has(obj.id)) return obj;
      if (obj.kind === 'solid-3d') {
        const nextScale = Math.max(40, Math.min(420, obj.data.scale * sUniform));
        const realS = nextScale / obj.data.scale;
        return {
          ...obj,
          data: {
            ...obj.data,
            scale: nextScale,
            cx: anchorX + (obj.data.cx - anchorX) * realS,
            cy: anchorY + (obj.data.cy - anchorY) * realS,
          },
        };
      }
      if (obj.kind === 'axes-graph' || obj.kind === 'inequality-system') {
        const origUx = obj.unitPx;
        const origUy = obj.unitPxY ?? obj.unitPx;
        const nextUx = Math.max(20, Math.min(200, origUx * sx));
        const nextUy = Math.max(20, Math.min(200, origUy * sy));
        const realSx = nextUx / origUx;
        const realSy = nextUy / origUy;
        return {
          ...obj,
          unitPx: nextUx,
          unitPxY: Math.abs(nextUy - nextUx) < 0.05 ? undefined : nextUy,
          originX: anchorX + (obj.originX - anchorX) * realSx,
          originY: anchorY + (obj.originY - anchorY) * realSy,
        };
      }
      if (obj.kind === 'variation-table') {
        const newW = Math.max(360, Math.min(1800, obj.width * sx));
        const newH = Math.max(190, Math.min(960, obj.height * sy));
        const x = dirX === -1 ? anchorX - newW : anchorX + (obj.x - anchorX) * sx;
        const y = dirY === -1 ? anchorY - newH : anchorY + (obj.y - anchorY) * sy;
        return { ...obj, x, y, width: newW, height: newH };
      }
      if (obj.kind === 'number-line') {
        const origH = obj.height ?? 184;
        const newW = Math.max(260, Math.min(1700, obj.width * sx));
        const newH = Math.max(150, Math.min(280, origH * sy));
        const x = dirX === -1 ? anchorX - newW : anchorX + (obj.x - anchorX) * sx;
        const y = dirY === -1 ? anchorY - newH : anchorY + (obj.y - anchorY) * sy;
        return { ...obj, x, y, width: newW, height: newH };
      }
      return obj;
    });
  }

  ctx.previewEdit(drag.editId, patch);
}

// -----------------------------------------------------------------------------
// Overlay Renderer
// -----------------------------------------------------------------------------

function drawSelectionFrame(
  ctx: CanvasRenderingContext2D,
  bounds: SelectionBounds,
  options?: {
    showRotateHandle?: boolean;
    showSideHandles?: boolean;
    badgeText?: string;
    zoom?: number;
  },
): void {
  const invZ = 1 / Math.max(0.5, Math.min(2.5, options?.zoom ?? 1));
  const handleSize = HANDLE_DRAW_SIZE * invZ;
  const halfHandle = handleSize / 2;

  ctx.save();
  try {
    ctx.strokeStyle = SELECTION_COLOR;
    ctx.lineWidth = 2 * invZ;
    ctx.setLineDash([7 * invZ, 5 * invZ]);
    ctx.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);

    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = SELECTION_COLOR;
    ctx.lineWidth = 2 * invZ;

    for (const corner of getCorners(bounds)) {
      ctx.fillRect(
        corner.x - halfHandle,
        corner.y - halfHandle,
        handleSize,
        handleSize,
      );
      ctx.strokeRect(
        corner.x - halfHandle,
        corner.y - halfHandle,
        handleSize,
        handleSize,
      );
    }

    // Word/PowerPoint-style West & East width-reflow handles for editable Problem box!
    if (options?.showSideHandles) {
      const pillW = 8 * invZ;
      const pillH = Math.min(bounds.height * 0.55, 22 * invZ);
      const midY = bounds.y + bounds.height / 2;
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8 * invZ;
      for (const sx of [bounds.x, bounds.x + bounds.width]) {
        ctx.beginPath();
        ctx.roundRect(sx - pillW / 2, midY - pillH / 2, pillW, pillH, 4 * invZ);
        ctx.fill();
        ctx.stroke();
      }
    }

    if (options?.showRotateHandle) {
      const topMidX = bounds.x + bounds.width / 2;
      const handle = getSolidRotateHandlePos(bounds);
      const r = ROTATE_HANDLE_RADIUS * invZ;

      ctx.strokeStyle = ROTATE_COLOR;
      ctx.lineWidth = 2 * invZ;
      ctx.beginPath();
      ctx.moveTo(topMidX, bounds.y);
      ctx.lineTo(handle.x, handle.y + r);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(handle.x, handle.y, r, 0, Math.PI * 2);
      ctx.fillStyle = ROTATE_COLOR;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * invZ;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(handle.x, handle.y, r * 0.52, -Math.PI * 0.75, Math.PI * 0.65);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * invZ;
      ctx.stroke();
      const ax = handle.x + Math.cos(Math.PI * 0.65) * (r * 0.52);
      const ay = handle.y + Math.sin(Math.PI * 0.65) * (r * 0.52);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - 4 * invZ, ay - 3 * invZ);
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax + 3.5 * invZ, ay - 3.5 * invZ);
      ctx.stroke();
    }

    if (options?.badgeText) {
      const fontSize = Math.round(11.5 * invZ);
      ctx.font = `600 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
      const textW = ctx.measureText(options.badgeText).width;
      const bw = textW + 14 * invZ;
      const bh = 21 * invZ;
      const bx = options.showRotateHandle
        ? bounds.x + (bounds.width - bw) / 2
        : bounds.x + bounds.width - bw;
      const by = options.showRotateHandle
        ? bounds.y + bounds.height + 10 * invZ
        : bounds.y - bh - 6 * invZ;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 6 * invZ);
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(options.badgeText, bx + bw / 2, by + bh / 2);
    }
  } finally {
    ctx.restore();
  }
}

function toggleInSelection(
  current: MultiSelection,
  collection: keyof MultiSelection,
  ids: string[],
): MultiSelection {
  const next: MultiSelection = {
    strokeIds: [...current.strokeIds],
    imageIds: [...current.imageIds],
    latexIds: [...current.latexIds],
    geoIds: [...current.geoIds],
  };
  const set = new Set(next[collection]);
  const allPresent = ids.every((id) => set.has(id));
  if (allPresent) {
    for (const id of ids) set.delete(id);
  } else {
    for (const id of ids) set.add(id);
  }
  next[collection] = Array.from(set);
  return next;
}

// -----------------------------------------------------------------------------
// Plugin Export
// -----------------------------------------------------------------------------

export const selectPlugin: BoardToolPlugin = {
  id: 'select',
  get label(): string {
    return tr('Chọn', 'Select');
  },
  group: 'utility',
  shortcut: 'V',
  availableOnStudentTV: true,
  cursorStyle: 'default',

  onPointerDown(event, ctx): void {
    const page = ctx.getPage();
    const zoom = ctx.getViewport().zoom;
    const isRightClick = event.button === 2;
    const selectMode = ctx.getToolSettings().selectMode ?? 'rect';
    const currentSel = ctx.getSelection();
    const selTotal = selectionCount(currentSel);
    const activeBounds =
      selTotal > 0 ? getMultiSelectionBounds(page, currentSel) : null;

    // -------------------------------------------------------------------------
    // Priority 1: Active selection handles (3D rotate handle & 4 resize corners)
    // -------------------------------------------------------------------------
    if (activeBounds && !isRightClick && !currentSel.solidSubTarget) {
      const singleSolid =
        selTotal === 1 && currentSel.geoIds.length === 1
          ? page.geometryObjects.find(
              (g): g is Solid3DItem =>
                g.id === currentSel.geoIds[0] && g.kind === 'solid-3d',
            )
          : undefined;

      if (
        singleSolid &&
        hitTestSolidRotateHandle(activeBounds, event.x, event.y, zoom)
      ) {
        const editId = ctx.beginEdit(page.id);
        drags.set(ctx.role, {
          kind: 'rotate-solid3d',
          editId,
          pageId: page.id,
          solid: structuredClone(singleSolid),
          originGeo: structuredClone(page.geometryObjects),
          originOrientation: getSolid3DOrientation(singleSolid.data),
          bounds: activeBounds,
          startX: event.x,
          startY: event.y,
          lastX: event.x,
          lastY: event.y,
        });
        return;
      }

      const isSingle2DItem =
        selTotal === 1 &&
        currentSel.geoIds.length === 1 &&
        page.geometryObjects.some(
          (g) => g.id === currentSel.geoIds[0] && is2DGeometryItem(g),
        );

      const corner = isSingle2DItem
        ? undefined
        : findCorner(activeBounds, event.x, event.y, zoom);
      if (corner) {
        startGroupDrag(
          'resize-group',
          page,
          currentSel,
          activeBounds,
          event,
          ctx,
          corner,
        );
        return;
      }

      // West / East side handles on a single reflowable LaTeX problem box!
      if (selTotal === 1 && currentSel.latexIds.length === 1) {
        const lNode = page.latexNodes.find((n) => n.id === currentSel.latexIds[0]);
        if (lNode?.rawSourceText) {
          const side = findSideHandle(activeBounds, event.x, event.y, zoom);
          if (side) {
            const editId = ctx.beginEdit(page.id);
            drags.set(ctx.role, {
              kind: 'reflow-latex-width',
              editId,
              pageId: page.id,
              nodeId: lNode.id,
              edge: side,
              rawSourceText: lNode.rawSourceText,
              originNodes: structuredClone(page.latexNodes),
              bounds: activeBounds,
              lastReflowAt: 0,
              lastWidth: activeBounds.width,
              startX: event.x,
              startY: event.y,
              lastX: event.x,
              lastY: event.y,
            });
            return;
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // Priority 2: Right-click drag anywhere on a 3D solid → instant 360° Rotate
    // -------------------------------------------------------------------------
    if (isRightClick) {
      for (let i = page.geometryObjects.length - 1; i >= 0; i -= 1) {
        const obj = page.geometryObjects[i]!;
        if (obj.kind !== 'solid-3d') continue;
        const bounds = getSolid3DBounds(obj.data);
        if (
          hitTestSolid3DBody(obj.data, event.x, event.y) ||
          containsRect(bounds, event.x, event.y)
        ) {
          ctx.setSelection({
            strokeIds: [],
            imageIds: [],
            latexIds: [],
            geoIds: [obj.id],
          });
          const editId = ctx.beginEdit(page.id);
          drags.set(ctx.role, {
            kind: 'rotate-solid3d',
            editId,
            pageId: page.id,
            solid: structuredClone(obj),
            originGeo: structuredClone(page.geometryObjects),
            originOrientation: getSolid3DOrientation(obj.data),
            bounds,
            startX: event.x,
            startY: event.y,
            lastX: event.x,
            lastY: event.y,
          });
          ctx.requestRender();
          return;
        }
      }
      return;
    }

    // -------------------------------------------------------------------------
    // Priority 3: Clicking inside an existing MULTI-selection group box moves the group!
    // Also: if a single algebra/variation/latex widget is already selected and clicked
    // inside its bounds (without Shift), keep dragging it instead of picking objects behind it!
    // -------------------------------------------------------------------------
    if (selTotal > 1 && activeBounds && !event.shiftKey && containsRect(activeBounds, event.x, event.y)) {
      startGroupDrag('move-group', page, currentSel, activeBounds, event, ctx);
      return;
    }

    if (
      selTotal === 1 &&
      activeBounds &&
      !event.shiftKey &&
      containsRect(activeBounds, event.x, event.y) &&
      currentSel.geoIds.length === 1
    ) {
      const selGeo = page.geometryObjects.find((g) => g.id === currentSel.geoIds[0]);
      if (selGeo && isAlgebraWidget(selGeo)) {
        startGroupDrag('move-group', page, currentSel, activeBounds, event, ctx);
        return;
      }
    }

    // -------------------------------------------------------------------------
    // In Lasso mode, dragging outside an active selection immediately starts a Freehand Lasso!
    // (Unless user clicks directly on a single already-selected object to drag it.)
    // -------------------------------------------------------------------------
    if (
      selectMode === 'lasso' &&
      !(activeBounds && containsRect(activeBounds, event.x, event.y))
    ) {
      drags.set(ctx.role, {
        kind: 'lasso',
        pageId: page.id,
        points: [{ x: event.x, y: event.y }],
        startX: event.x,
        startY: event.y,
        lastX: event.x,
        lastY: event.y,
      });
      ctx.requestRender();
      return;
    }

    // -------------------------------------------------------------------------
    // Priority 4: Single-item hit-testing (LaTeX -> 2D -> 3D -> Algebra -> Strokes -> Images)
    // -------------------------------------------------------------------------
    const hitLatex = hitTestLatexNode(page.latexNodes, event.x, event.y);
    if (hitLatex) {
      const nextSel: MultiSelection = event.shiftKey
        ? toggleInSelection(currentSel, 'latexIds', [hitLatex.id])
        : { strokeIds: [], imageIds: [], latexIds: [hitLatex.id], geoIds: [] };
      ctx.setSelection(nextSel);
      if (!event.shiftKey) {
        const b = getMultiSelectionBounds(page, nextSel);
        if (b) startGroupDrag('move-group', page, nextSel, b, event, ctx);
      }
      ctx.requestRender();
      return;
    }

    const hit2D = hitTest2DFigure(
      page.geometryObjects,
      event.x,
      event.y,
      14,
      Boolean(ctx.getToolSettings().showHiddenGeometry),
    );
    if (hit2D) {
      // Shift+Click toggles this exact single 2D object in/out of selection!
      if (event.shiftKey) {
        const nextSel = toggleInSelection(currentSel, 'geoIds', [hit2D.id]);
        ctx.setSelection(nextSel);
        ctx.requestRender();
        return;
      }

      // Single click selects ONLY this exact individual 2D object (never forces whole figure!)
      const nextSel: MultiSelection = {
        strokeIds: [],
        imageIds: [],
        latexIds: [],
        geoIds: [hit2D.id],
      };
      ctx.setSelection(nextSel);

      if (hit2D.hitKind === 'point-free') {
        const pt = page.geometryObjects.find(
          (g): g is Extract<GeometryObjectItem, { kind: 'point-free' }> =>
            g.id === hit2D.id && g.kind === 'point-free',
        );
        if (pt) {
          const editId = ctx.beginEdit(page.id);
          drags.set(ctx.role, {
            kind: 'move-2d-point',
            editId,
            pageId: page.id,
            pointId: pt.id,
            originX: pt.x,
            originY: pt.y,
            originGeo: structuredClone(page.geometryObjects),
            startX: event.x,
            startY: event.y,
            lastX: event.x,
            lastY: event.y,
          });
        }
      } else if (hit2D.hitKind === 'point-on-object') {
        const pt = page.geometryObjects.find(
          (g): g is Extract<GeometryObjectItem, { kind: 'point-on-object' }> =>
            g.id === hit2D.id && g.kind === 'point-on-object',
        );
        if (pt) {
          const editId = ctx.beginEdit(page.id);
          drags.set(ctx.role, {
            kind: 'slide-2d-point',
            editId,
            pageId: page.id,
            pointId: pt.id,
            hostId: pt.hostId,
            originGeo: structuredClone(page.geometryObjects),
            startX: event.x,
            startY: event.y,
            lastX: event.x,
            lastY: event.y,
          });
        }
      } else if (
        hit2D.hitKind === 'line' ||
        hit2D.hitKind === 'circle' ||
        hit2D.hitKind === 'polygon'
      ) {
        const b = getMultiSelectionBounds(page, nextSel);
        if (b) startGroupDrag('move-group', page, nextSel, b, event, ctx);
      }

      ctx.requestRender();
      return;
    }

    // Unified reverse-order (topmost-first) hit-testing across BOTH 3D solids and Algebra/BBT widgets!
    // Ensures a Variation Table / Graph drawn above a 3D Cube ALWAYS wins hit-testing over the Cube behind it.
    for (let i = page.geometryObjects.length - 1; i >= 0; i -= 1) {
      const obj = page.geometryObjects[i]!;
      if (obj.hidden) continue;

      if (isAlgebraWidget(obj)) {
        const bounds = getAlgebraWidgetBounds(obj);
        if (containsRect(bounds, event.x, event.y)) {
          const nextSel: MultiSelection = event.shiftKey
            ? toggleInSelection(currentSel, 'geoIds', [obj.id])
            : { strokeIds: [], imageIds: [], latexIds: [], geoIds: [obj.id] };
          ctx.setSelection(nextSel);
          if (!event.shiftKey) {
            startGroupDrag('move-group', page, nextSel, bounds, event, ctx);
          }
          ctx.requestRender();
          return;
        }
        continue;
      }

      if (obj.kind !== 'solid-3d') continue;

      if (!event.shiftKey) {
        // 1. Sub-object hit: 3D Vertex or Edge-Point (double-click to rename, drag edge-point to slide!)
        const hitPt = hitTestSolid3DPoint(obj.data, event.x, event.y, 16);
        if (hitPt) {
          const now = Date.now();
          const isDoubleClick =
            last3DPointClick !== null &&
            last3DPointClick.solidId === obj.id &&
            last3DPointClick.pointId === hitPt.id &&
            now - last3DPointClick.time < 380;
          last3DPointClick = { solidId: obj.id, pointId: hitPt.id, time: now };

          if (isDoubleClick) {
            window.dispatchEvent(
              new CustomEvent('gauss:rename-point', {
                detail: {
                  scope: '3d',
                  solidId: obj.id,
                  pointId: hitPt.id,
                  isEdgePoint: hitPt.isEdgePoint,
                  currentLabel: hitPt.label,
                },
              }),
            );
            ctx.requestRender();
            return;
          }

          if (hitPt.isEdgePoint) {
            const ep = obj.data.edgePoints.find((p) => p.id === hitPt.id);
            ctx.setSelection({
              strokeIds: [],
              imageIds: [],
              latexIds: [],
              geoIds: [obj.id],
              solidSubTarget: { solidId: obj.id, kind: 'edge-point', pointId: hitPt.id },
            });
            if (ep) {
              const editId = ctx.beginEdit(page.id);
              drags.set(ctx.role, {
                kind: 'slide-3d-edge-point',
                editId,
                pageId: page.id,
                solidId: obj.id,
                pointId: ep.id,
                edgeA: ep.edgeA,
                edgeB: ep.edgeB,
                originGeo: structuredClone(page.geometryObjects),
                startX: event.x,
                startY: event.y,
                lastX: event.x,
                lastY: event.y,
              });
            }
          } else {
            ctx.setSelection({
              strokeIds: [],
              imageIds: [],
              latexIds: [],
              geoIds: [obj.id],
              solidSubTarget: { solidId: obj.id, kind: 'vertex', vertexKey: hitPt.id },
            });
          }
          ctx.requestRender();
          return;
        }

        // 2. Sub-object hit: Extra 3D constructed segment (MN)
        const hitSeg = hitTestSolid3DExtraSegment(obj.data, event.x, event.y, 14);
        if (hitSeg) {
          ctx.setSelection({
            strokeIds: [],
            imageIds: [],
            latexIds: [],
            geoIds: [obj.id],
            solidSubTarget: {
              solidId: obj.id,
              kind: 'segment',
              segmentId: hitSeg.segmentId,
            },
          });
          ctx.requestRender();
          return;
        }

        // 3. Sub-object hit: Polyhedron edge (SA, AB, ...)
        const hitEdge = hitTestSolid3DEdge(obj.data, event.x, event.y, 12);
        if (hitEdge) {
          const eKey = solid3DEdgeKey(hitEdge.edgeA, hitEdge.edgeB);
          if (!obj.data.edgeOverrides?.[eKey]?.hidden) {
            ctx.setSelection({
              strokeIds: [],
              imageIds: [],
              latexIds: [],
              geoIds: [obj.id],
              solidSubTarget: {
                solidId: obj.id,
                kind: 'edge',
                edgeA: hitEdge.edgeA,
                edgeB: hitEdge.edgeB,
              },
            });
            ctx.requestRender();
            return;
          }
        }
      }

      if (hitTestSolid3DBody(obj.data, event.x, event.y)) {
        const nextSel: MultiSelection = event.shiftKey
          ? toggleInSelection(currentSel, 'geoIds', [obj.id])
          : { strokeIds: [], imageIds: [], latexIds: [], geoIds: [obj.id], solidSubTarget: null };
        ctx.setSelection(nextSel);
        const bounds = getSolid3DBounds(obj.data);
        if (event.shiftKey && selectionCount(nextSel) === 1) {
          const editId = ctx.beginEdit(page.id);
          drags.set(ctx.role, {
            kind: 'rotate-solid3d',
            editId,
            pageId: page.id,
            solid: structuredClone(obj),
            originGeo: structuredClone(page.geometryObjects),
            originOrientation: getSolid3DOrientation(obj.data),
            bounds,
            startX: event.x,
            startY: event.y,
            lastX: event.x,
            lastY: event.y,
          });
        } else if (!event.shiftKey) {
          startGroupDrag('move-group', page, nextSel, bounds, event, ctx);
        }
        ctx.requestRender();
        return;
      }
    }

    // Individual hand-drawn strokes
    for (let i = page.strokes.length - 1; i >= 0; i -= 1) {
      const stroke = page.strokes[i]!;
      if (hitTestStroke(stroke, event.x, event.y)) {
        const nextSel: MultiSelection = event.shiftKey
          ? toggleInSelection(currentSel, 'strokeIds', [stroke.id])
          : { strokeIds: [stroke.id], imageIds: [], latexIds: [], geoIds: [] };
        ctx.setSelection(nextSel);
        if (!event.shiftKey) {
          const b = getMultiSelectionBounds(page, nextSel);
          if (b) startGroupDrag('move-group', page, nextSel, b, event, ctx);
        }
        ctx.requestRender();
        return;
      }
    }

    // Images (topmost first)
    for (let i = page.images.length - 1; i >= 0; i -= 1) {
      const img = page.images[i]!;
      if (containsRect(img, event.x, event.y)) {
        const nextSel: MultiSelection = event.shiftKey
          ? toggleInSelection(currentSel, 'imageIds', [img.id])
          : { strokeIds: [], imageIds: [img.id], latexIds: [], geoIds: [] };
        ctx.setSelection(nextSel);
        if (!event.shiftKey) {
          startGroupDrag('move-group', page, nextSel, img, event, ctx);
        }
        ctx.requestRender();
        return;
      }
    }

    // -------------------------------------------------------------------------
    // Empty board drag → start Marquee Rectangle or Freehand Lasso!
    // -------------------------------------------------------------------------
    if (!event.shiftKey) {
      ctx.setSelection({ ...EMPTY_MULTI_SELECTION });
    }
    if (selectMode === 'lasso') {
      drags.set(ctx.role, {
        kind: 'lasso',
        pageId: page.id,
        points: [{ x: event.x, y: event.y }],
        startX: event.x,
        startY: event.y,
        lastX: event.x,
        lastY: event.y,
      });
    } else {
      drags.set(ctx.role, {
        kind: 'marquee',
        pageId: page.id,
        startX: event.x,
        startY: event.y,
        lastX: event.x,
        lastY: event.y,
      });
    }
    ctx.requestRender();
  },

  onPointerMove(event, ctx): void {
    const drag = drags.get(ctx.role);
    if (!drag) return;
    applyDragPreview(drag, event, ctx);
    ctx.requestRender();
  },

  onPointerUp(event, ctx): void {
    const drag = drags.get(ctx.role);
    if (!drag) return;
    applyDragPreview(drag, event, ctx);
    drags.delete(ctx.role);

    const page = ctx.getPage();
    if (drag.kind === 'marquee') {
      const x = Math.min(drag.startX, drag.lastX);
      const y = Math.min(drag.startY, drag.lastY);
      const width = Math.abs(drag.lastX - drag.startX);
      const height = Math.abs(drag.lastY - drag.startY);
      if (width >= 6 || height >= 6) {
        const found = collectMarqueeSelection(page, { x, y, width, height });
        ctx.setSelection(found);
      }
      ctx.requestRender();
      return;
    }

    if (drag.kind === 'lasso') {
      if (drag.points.length >= 3) {
        const found = collectLassoSelection(page, drag.points);
        ctx.setSelection(found);
      }
      ctx.requestRender();
      return;
    }

    if (drag.editId) {
      if (drag.kind === 'reflow-latex-width') {
        // Flush exact final width before committing atomic Undo entry
        drag.lastReflowAt = 0;
        drag.lastWidth = -1;
        applyDragPreview(drag, { ...event, type: 'up' }, ctx);
        ctx.commitEdit(drag.editId);
        window.dispatchEvent(new CustomEvent('gauss:problem-box-changed'));
      } else {
        ctx.commitEdit(drag.editId);
        if (drag.kind === 'move-group' || drag.kind === 'resize-group') {
          if (drag.selection.latexIds.some((id) => id.startsWith('tutor-prob-'))) {
            window.dispatchEvent(new CustomEvent('gauss:problem-box-changed'));
          }
        }
      }
    }
    ctx.requestRender();
  },

  onCancel(ctx): void {
    const drag = drags.get(ctx.role);
    if (!drag) return;
    drags.delete(ctx.role);
    if (drag.editId) {
      ctx.cancelEdit(drag.editId);
    }
    ctx.requestRender();
  },

  renderOverlay(ctx2d, pluginCtx): void {
    const page = pluginCtx.getPage();
    const zoom = pluginCtx.getViewport().zoom;
    const invZ = 1 / Math.max(0.5, Math.min(2.5, zoom));

    // Active Marquee / Lasso visual preview
    const drag = drags.get(pluginCtx.role);
    if (drag?.kind === 'marquee') {
      const x = Math.min(drag.startX, drag.lastX);
      const y = Math.min(drag.startY, drag.lastY);
      const w = Math.abs(drag.lastX - drag.startX);
      const h = Math.abs(drag.lastY - drag.startY);
      ctx2d.save();
      ctx2d.fillStyle = 'rgba(59, 130, 246, 0.11)';
      ctx2d.strokeStyle = SELECTION_COLOR;
      ctx2d.lineWidth = 1.8 * invZ;
      ctx2d.setLineDash([7 * invZ, 5 * invZ]);
      ctx2d.fillRect(x, y, w, h);
      ctx2d.strokeRect(x, y, w, h);
      ctx2d.restore();
      return;
    }

    if (drag?.kind === 'lasso' && drag.points.length >= 2) {
      ctx2d.save();
      ctx2d.beginPath();
      ctx2d.moveTo(drag.points[0]!.x, drag.points[0]!.y);
      for (let i = 1; i < drag.points.length; i += 1) {
        ctx2d.lineTo(drag.points[i]!.x, drag.points[i]!.y);
      }
      ctx2d.closePath();
      ctx2d.fillStyle = 'rgba(99, 102, 241, 0.12)';
      ctx2d.strokeStyle = LASSO_COLOR;
      ctx2d.lineWidth = 2.2 * invZ;
      ctx2d.setLineDash([7 * invZ, 5 * invZ]);
      ctx2d.fill();
      ctx2d.stroke();
      ctx2d.restore();
      return;
    }

    const sel = pluginCtx.getSelection();
    const total = selectionCount(sel);
    if (total === 0) return;

    const bounds = getMultiSelectionBounds(page, sel);
    if (!bounds) return;

    if (total === 1 && sel.geoIds.length === 1) {
      const item = page.geometryObjects.find((g) => g.id === sel.geoIds[0]);
      if (item?.kind === 'solid-3d') {
        const sub = sel.solidSubTarget;
        if (sub && sub.solidId === item.id) {
          const mesh = buildSolid3DMesh(item.data.preset);
          ctx2d.save();
          ctx2d.strokeStyle = SELECTION_COLOR;
          ctx2d.lineWidth = 4.5 * invZ;
          ctx2d.lineCap = 'round';
          ctx2d.shadowColor = 'rgba(37, 99, 235, 0.6)';
          ctx2d.shadowBlur = 10 * invZ;

          let anchorX = bounds.x + bounds.width / 2;
          let anchorY = bounds.y;
          let label = '';

          if (sub.kind === 'vertex') {
            const v3 = mesh.vertices[sub.vertexKey];
            if (v3) {
              const p2 = project3D(v3, item.data);
              ctx2d.beginPath();
              ctx2d.arc(p2.x, p2.y, 12 * invZ, 0, Math.PI * 2);
              ctx2d.stroke();
              anchorX = p2.x;
              anchorY = p2.y - 14 * invZ;
              const vName = item.data.vertexLabels?.[sub.vertexKey]?.trim() || sub.vertexKey;
              label = tr(
                `Đỉnh 3D ${vName} · Nhấp đúp đổi tên`,
                `3D Vertex ${vName} · Double-click to rename`,
              );
            }
          } else if (sub.kind === 'edge-point') {
            const ep = item.data.edgePoints.find((p) => p.id === sub.pointId);
            if (ep) {
              const va = mesh.vertices[ep.edgeA];
              const vb = mesh.vertices[ep.edgeB];
              if (va && vb) {
                const p2 = project3D(
                  {
                    x: va.x + (vb.x - va.x) * ep.t,
                    y: va.y + (vb.y - va.y) * ep.t,
                    z: va.z + (vb.z - va.z) * ep.t,
                  },
                  item.data,
                );
                ctx2d.beginPath();
                ctx2d.arc(p2.x, p2.y, 12 * invZ, 0, Math.PI * 2);
                ctx2d.stroke();
                anchorX = p2.x;
                anchorY = p2.y - 14 * invZ;
                label = tr(
                  `Điểm ${ep.label} trên cạnh · Kéo trượt · Nhấp đúp đổi tên · Delete xóa`,
                  `Point ${ep.label} on edge · Drag to slide · Double-click to rename · Delete to remove`,
                );
              }
            }
          } else if (sub.kind === 'edge') {
            const va = mesh.vertices[sub.edgeA];
            const vb = mesh.vertices[sub.edgeB];
            if (va && vb) {
              const pa = project3D(va, item.data);
              const pb = project3D(vb, item.data);
              ctx2d.beginPath();
              ctx2d.moveTo(pa.x, pa.y);
              ctx2d.lineTo(pb.x, pb.y);
              ctx2d.stroke();
              anchorX = (pa.x + pb.x) / 2;
              anchorY = Math.min(pa.y, pb.y) - 10 * invZ;
              const na = item.data.vertexLabels?.[sub.edgeA]?.trim() || sub.edgeA;
              const nb = item.data.vertexLabels?.[sub.edgeB]?.trim() || sub.edgeB;
              label = tr(
                `Cạnh 3D ${na}${nb} · Đổi màu/nét đứt · Delete ẩn cạnh`,
                `3D Edge ${na}${nb} · Color/dash · Delete to hide`,
              );
            }
          } else if (sub.kind === 'segment') {
            const seg = item.data.extraSegments.find((s) => s.id === sub.segmentId);
            if (seg) {
              const getV3 = (pid: string) => {
                if (mesh.vertices[pid]) return mesh.vertices[pid];
                const ep = item.data.edgePoints.find((p) => p.id === pid);
                if (!ep) return null;
                const va = mesh.vertices[ep.edgeA];
                const vb = mesh.vertices[ep.edgeB];
                if (!va || !vb) return null;
                return {
                  x: va.x + (vb.x - va.x) * ep.t,
                  y: va.y + (vb.y - va.y) * ep.t,
                  z: va.z + (vb.z - va.z) * ep.t,
                };
              };
              const a3 = getV3(seg.fromId);
              const b3 = getV3(seg.toId);
              if (a3 && b3) {
                const pa = project3D(a3, item.data);
                const pb = project3D(b3, item.data);
                ctx2d.beginPath();
                ctx2d.moveTo(pa.x, pa.y);
                ctx2d.lineTo(pb.x, pb.y);
                ctx2d.stroke();
                anchorX = (pa.x + pb.x) / 2;
                anchorY = Math.min(pa.y, pb.y) - 10 * invZ;
                label = tr(
                  'Đoạn nối 3D · Đổi màu/nét đứt · Delete xóa',
                  '3D Segment · Color/dash · Delete to remove',
                );
              }
            }
          }

          if (label) {
            ctx2d.shadowBlur = 0;
            const fontSize = Math.round(11.5 * invZ);
            ctx2d.font = `600 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
            const tw = ctx2d.measureText(label).width;
            const bw = tw + 16 * invZ;
            const bh = 22 * invZ;
            const bx = anchorX - bw / 2;
            const by = anchorY - bh - 6 * invZ;
            ctx2d.fillStyle = 'rgba(15, 23, 42, 0.92)';
            ctx2d.beginPath();
            ctx2d.roundRect(bx, by, bw, bh, 6 * invZ);
            ctx2d.fill();
            ctx2d.fillStyle = '#e2e8f0';
            ctx2d.textAlign = 'center';
            ctx2d.textBaseline = 'middle';
            ctx2d.fillText(label, bx + bw / 2, by + bh / 2);
          }
          ctx2d.restore();
          return;
        }

        drawSelectionFrame(ctx2d, bounds, {
          showRotateHandle: true,
          badgeText: tr(
            'Kéo di chuyển · Nút xanh / Chuột phải: Xoay 360°',
            'Drag to move · Green handle / Right-click: Rotate 360°',
          ),
          zoom,
        });
        return;
      }
      if (item && isAlgebraWidget(item)) {
        drawSelectionFrame(ctx2d, bounds, {
          badgeText:
            item.kind === 'variation-table'
              ? tr(
                  'Bảng biến thiên · Kéo di chuyển / co giãn',
                  'Variation table · Drag to move / resize',
                )
              : tr(
                  'Kéo di chuyển · Kéo góc đổi cỡ (Shift: tự do)',
                  'Drag to move · Drag corner to resize (Shift: free)',
                ),
          zoom,
        });
        return;
      }
      // Crisp individual 2D geometry highlight (point halo / segment / line / circle / polygon)
      if (item && is2DGeometryItem(item)) {
        const scene = resolveGeometry(page.geometryObjects);
        ctx2d.save();
        ctx2d.strokeStyle = SELECTION_COLOR;
        ctx2d.lineWidth = 4.5 * invZ;
        ctx2d.lineCap = 'round';
        ctx2d.lineJoin = 'round';
        ctx2d.shadowColor = 'rgba(37, 99, 235, 0.55)';
        ctx2d.shadowBlur = 10 * invZ;

        const pt = scene.points.get(item.id);
        const line = scene.lines.get(item.id);
        const circle = scene.circles.get(item.id);
        const poly = scene.polygons.get(item.id);

        if (pt) {
          ctx2d.beginPath();
          ctx2d.arc(pt.x, pt.y, 12 * invZ, 0, Math.PI * 2);
          ctx2d.stroke();
        } else if (line) {
          ctx2d.beginPath();
          if (line.infinite) {
            const dx = line.x2 - line.x1;
            const dy = line.y2 - line.y1;
            const len = Math.hypot(dx, dy) || 1;
            const ux = (dx / len) * 2400;
            const uy = (dy / len) * 2400;
            ctx2d.moveTo(line.x1 - ux, line.y1 - uy);
            ctx2d.lineTo(line.x1 + ux, line.y1 + uy);
          } else {
            ctx2d.moveTo(line.x1, line.y1);
            ctx2d.lineTo(line.x2, line.y2);
          }
          ctx2d.stroke();
        } else if (circle) {
          ctx2d.beginPath();
          ctx2d.arc(circle.cx, circle.cy, circle.r, 0, Math.PI * 2);
          ctx2d.stroke();
        } else if (poly && poly.vertices.length >= 3) {
          ctx2d.beginPath();
          ctx2d.moveTo(poly.vertices[0]!.x, poly.vertices[0]!.y);
          for (let i = 1; i < poly.vertices.length; i += 1) {
            ctx2d.lineTo(poly.vertices[i]!.x, poly.vertices[i]!.y);
          }
          ctx2d.closePath();
          ctx2d.stroke();
        } else {
          ctx2d.setLineDash([6 * invZ, 4 * invZ]);
          ctx2d.lineWidth = 2 * invZ;
          ctx2d.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
        }

        // Compact helper badge above single selected 2D element
        const kindLabel =
          item.kind === 'point-on-object'
            ? tr(
                `Điểm trượt ${item.label} · Kéo trượt trên cạnh · Delete xóa`,
                `Sliding point ${item.label} · Drag along edge · Delete to remove`,
              )
            : item.kind === 'point-free'
              ? tr(
                  `Điểm ${item.label} · Kéo di chuyển · Delete xóa`,
                  `Point ${item.label} · Drag to move · Delete to remove`,
                )
              : pt
                ? tr(
                    `Điểm ${pt.label} · Đổi màu / Delete xóa`,
                    `Point ${pt.label} · Change color / Delete to remove`,
                  )
                : line
                  ? tr(
                      `${line.infinite ? 'Đường thẳng' : 'Đoạn thẳng'} · Đổi màu/nét đứt · Delete xóa`,
                      `${line.infinite ? 'Line' : 'Segment'} · Color/dash · Delete to remove`,
                    )
                  : circle
                    ? tr(
                        'Đường tròn · Đổi màu/nét đứt · Delete xóa',
                        'Circle · Color/dash · Delete to remove',
                      )
                    : poly
                      ? tr(
                          'Đa giác · Đổi màu/nét đứt · Delete xóa',
                          'Polygon · Color/dash · Delete to remove',
                        )
                      : tr(
                          'Đối tượng 2D · Delete xóa',
                          '2D Object · Delete to remove',
                        );

        ctx2d.shadowBlur = 0;
        const fontSize = Math.round(11.5 * invZ);
        ctx2d.font = `600 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
        const textW = ctx2d.measureText(kindLabel).width;
        const bw = textW + 16 * invZ;
        const bh = 22 * invZ;
        const bx = bounds.x + (bounds.width - bw) / 2;
        const by = bounds.y - bh - 10 * invZ;
        ctx2d.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx2d.beginPath();
        ctx2d.roundRect(bx, by, bw, bh, 6 * invZ);
        ctx2d.fill();
        ctx2d.fillStyle = '#e2e8f0';
        ctx2d.textAlign = 'center';
        ctx2d.textBaseline = 'middle';
        ctx2d.fillText(kindLabel, bx + bw / 2, by + bh / 2);
        ctx2d.restore();
        return;
      }
    }

    if (total === 1 && sel.latexIds.length === 1) {
      const lNode = page.latexNodes.find((n) => n.id === sel.latexIds[0]);
      const isReflowable = Boolean(lNode?.rawSourceText);
      drawSelectionFrame(ctx2d, bounds, {
        showSideHandles: isReflowable,
        badgeText: isReflowable
          ? tr(
              'Kéo cạnh Trái/Phải: tự nhảy dòng · Kéo góc: đổi cỡ chữ',
              'Drag Left/Right edge: reflow · Drag corner: font size',
            )
          : tr('Nhấp đúp để sửa công thức', 'Double-click to edit formula'),
        zoom,
      });
      return;
    }

    if (total > 1) {
      drawSelectionFrame(ctx2d, bounds, {
        badgeText: tr(
          `Đã chọn ${total} đối tượng · Kéo di chuyển / thu phóng`,
          `${total} objects selected · Drag to move / scale`,
        ),
        zoom,
      });
      return;
    }

    drawSelectionFrame(ctx2d, bounds, { zoom });
  },
};
