import type {
  Quaternion,
  Vec3,
  Solid3DPresetKind,
  Solid3DObjectData,
  Solid3DSectionSpec,
} from './types';

// -----------------------------------------------------------------------------
// Public types
// -----------------------------------------------------------------------------

export interface Solid3DMesh {
  vertices: Record<string, Vec3>;
  faces: string[][];
  edges: [string, string][];

  altitude?: {
    top: Vec3;
    foot: Vec3;
    footLabel?: string;
    baseU: Vec3;
    baseV: Vec3;
  };

  oxyzOrigin: {
    origin: Vec3;
    ux: Vec3;
    uy: Vec3;
    uz: Vec3;
  };

  curvedKind?: 'cone' | 'cylinder' | 'sphere';
  radius?: number;
  height?: number;
}

export interface Solid3DProjectedPoint {
  x: number;
  y: number;
  depth: number;
}

export interface Solid3DPlane {
  normal: Vec3;
  d: number;
}

export interface Solid3DSectionEdge {
  from: Vec3;
  to: Vec3;
  faceIndex: number;
  visible: boolean;
}

export interface Solid3DAuxLine {
  from: Vec3;
  to: Vec3;
  intersection: Vec3;
}

export interface Solid3DSectionResult {
  plane: Solid3DPlane;
  polygon: Vec3[];
  edges: Solid3DSectionEdge[];
  auxLines: Solid3DAuxLine[];
}

export interface Solid3DPointHit {
  id: string;
  label: string;
  isEdgePoint: boolean;
  screenX: number;
  screenY: number;
}

export interface Solid3DEdgeHit {
  edgeA: string;
  edgeB: string;
  t: number;
  screenX: number;
  screenY: number;
}

export interface Solid3DFaceHit {
  faceIndex: number;
  label: string;
}

export interface Solid3DHighlightInfo {
  pointId?: string;
  edge?: [string, string] | Solid3DEdgeHit;
  faceIndex?: number;
  hoverPointId?: string;
  hoverEdge?: [string, string] | Solid3DEdgeHit;
  hoverFaceIndex?: number;
  selectedPointIds?: readonly string[];
}

interface Solid3DRenderStyle {
  color?: string;
  size?: number;
  opacity?: number;
}

export type Solid3DRenderItem = Solid3DRenderStyle & (
  | Solid3DObjectData
  | { data: Solid3DObjectData }
  | { solid3d: Solid3DObjectData }
);

interface ResolvedPoint {
  id: string;
  label: string;
  position: Vec3;
  isEdgePoint: boolean;
  color?: string;
}

interface Point2D {
  x: number;
  y: number;
}

interface EdgeVisibility {
  edgeA: string;
  edgeB: string;
  faceIndices: number[];
  visible: boolean;
}

interface ActiveSection {
  spec: Solid3DSectionSpec;
  result: Solid3DSectionResult;
}

interface StrokeStyle {
  color: string;
  width: number;
  dashed?: boolean;
  alpha?: number;
}

// -----------------------------------------------------------------------------
// Constants and vector mathematics
// -----------------------------------------------------------------------------

const EPS = 1e-5;
const CAMERA_DIST = 9.5;
const MIN_CAMERA_DEPTH = 0.15;
const MAX_AUX_DISTANCE = 4.5;
const TAU = Math.PI * 2;
const DASH_PATTERN = [9, 7];
const CURVE_STEPS = 160;
const CUTAWAY_ALPHA = 0.22;

const X_AXIS: Vec3 = { x: 1, y: 0, z: 0 };
const Y_AXIS: Vec3 = { x: 0, y: 1, z: 0 };
const Z_AXIS: Vec3 = { x: 0, y: 0, z: 1 };

function v(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return v(a.x + b.x, a.y + b.y, a.z + b.z);
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return v(a.x - b.x, a.y - b.y, a.z - b.z);
}

function mul(a: Vec3, scalar: number): Vec3 {
  return v(a.x * scalar, a.y * scalar, a.z * scalar);
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return v(
    a.y * b.z - a.z * b.y,
    a.z * b.x - a.x * b.z,
    a.x * b.y - a.y * b.x,
  );
}

function length(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

function distance(a: Vec3, b: Vec3): number {
  return length(sub(a, b));
}

function normalize(a: Vec3): Vec3 {
  const magnitude = length(a);
  return magnitude > EPS ? mul(a, 1 / magnitude) : v(0, 0, 0);
}

function lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return add(a, mul(sub(b, a), t));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function centroid(points: readonly Vec3[]): Vec3 {
  if (points.length === 0) return v(0, 0, 0);

  let sum = v(0, 0, 0);

  for (const point of points) {
    sum = add(sum, point);
  }

  return mul(sum, 1 / points.length);
}

function samePoint(a: Vec3, b: Vec3): boolean {
  return distance(a, b) <= EPS;
}

function addUniquePoint(points: Vec3[], point: Vec3): void {
  if (!points.some(existing => samePoint(existing, point))) {
    points.push(point);
  }
}

function sameEdge(
  a1: string,
  b1: string,
  a2: string,
  b2: string,
): boolean {
  return (
    (a1 === a2 && b1 === b2) ||
    (a1 === b2 && b1 === a2)
  );
}

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

function polygonNormal(points: readonly Vec3[]): Vec3 {
  let normal = v(0, 0, 0);

  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];

    normal = add(normal, v(
      (a.y - b.y) * (a.z + b.z),
      (a.z - b.z) * (a.x + b.x),
      (a.x - b.x) * (a.y + b.y),
    ));
  }

  return normalize(normal);
}

function signedPlaneDistance(
  plane: Solid3DPlane,
  point: Vec3,
): number {
  return dot(plane.normal, point) - plane.d;
}

function planeBasis(normal: Vec3): [Vec3, Vec3] {
  const reference = Math.abs(normal.z) < 0.9 ? Z_AXIS : X_AXIS;
  const u = normalize(cross(reference, normal));
  const w = normalize(cross(normal, u));

  return [u, w];
}

// -----------------------------------------------------------------------------
// Camera projection (Gimbal-Free Unit Quaternion + Legacy yaw/pitch compat)
//
// Right-handed Z-up world coordinates.
// Camera faces toward negative camera-space Y.
// Positive depth therefore means closer to the viewer.
// -----------------------------------------------------------------------------

export function normalizeQuaternion(q: Quaternion): Quaternion {
  const mag = Math.hypot(q.x, q.y, q.z, q.w);
  if (mag < 1e-10) return { x: 0, y: 0, z: 0, w: 1 };
  return { x: q.x / mag, y: q.y / mag, z: q.z / mag, w: q.w / mag };
}

export function multiplyQuaternion(a: Quaternion, b: Quaternion): Quaternion {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

export function eulerToQuaternion(yaw: number, pitch: number): Quaternion {
  const hz = yaw * 0.5;
  const hx = -pitch * 0.5;
  const qz: Quaternion = { x: 0, y: 0, z: Math.sin(hz), w: Math.cos(hz) };
  const qx: Quaternion = { x: Math.sin(hx), y: 0, z: 0, w: Math.cos(hx) };
  return normalizeQuaternion(multiplyQuaternion(qx, qz));
}

export function getSolid3DOrientation(data: Solid3DObjectData): Quaternion {
  if (
    data.orientation &&
    Number.isFinite(data.orientation.x) &&
    Number.isFinite(data.orientation.y) &&
    Number.isFinite(data.orientation.z) &&
    Number.isFinite(data.orientation.w)
  ) {
    return normalizeQuaternion(data.orientation);
  }
  return eulerToQuaternion(data.yaw, data.pitch);
}

/**
 * Applies gimbal-free screen-relative 360° trackball rotation from pointer drag (dx, dy).
 */
export function rotateSolid3DOrientation(
  current: Quaternion,
  dx: number,
  dy: number,
  sensitivity = 0.0085,
): Quaternion {
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return current;
  const angle = dist * sensitivity;
  const ax = -dy / dist;
  const az = -dx / dist;
  const half = angle * 0.5;
  const s = Math.sin(half);
  const delta: Quaternion = { x: ax * s, y: 0, z: az * s, w: Math.cos(half) };
  return normalizeQuaternion(multiplyQuaternion(delta, current));
}

function rotateVecByQuaternion(point: Vec3, q: Quaternion): Vec3 {
  const tx = 2 * (q.y * point.z - q.z * point.y);
  const ty = 2 * (q.z * point.x - q.x * point.z);
  const tz = 2 * (q.x * point.y - q.y * point.x);
  return v(
    point.x + q.w * tx + (q.y * tz - q.z * ty),
    point.y + q.w * ty + (q.z * tx - q.x * tz),
    point.z + q.w * tz + (q.x * ty - q.y * tx),
  );
}

function rotateToCamera(
  point: Vec3,
  data: Solid3DObjectData,
): Vec3 {
  const q = getSolid3DOrientation(data);
  return rotateVecByQuaternion(point, q);
}

function rotateFromCamera(
  point: Vec3,
  data: Solid3DObjectData,
): Vec3 {
  const q = getSolid3DOrientation(data);
  return rotateVecByQuaternion(point, { x: -q.x, y: -q.y, z: -q.z, w: q.w });
}

function cameraPosition(data: Solid3DObjectData): Vec3 {
  return rotateFromCamera(v(0, CAMERA_DIST, 0), data);
}

function perspectiveDenominator(depth: number): number {
  return Math.max(MIN_CAMERA_DEPTH, CAMERA_DIST - depth);
}

export function project3D(
  point: Vec3,
  data: Solid3DObjectData,
): Solid3DProjectedPoint {
  const rotated = rotateToCamera(point, data);

  const perspective = CAMERA_DIST /
    perspectiveDenominator(rotated.y);

  return {
    x: data.cx + rotated.x * data.scale * perspective,
    y: data.cy - rotated.z * data.scale * perspective,
    depth: rotated.y,
  };
}

// -----------------------------------------------------------------------------
// Default object
// -----------------------------------------------------------------------------

export function createDefaultSolid3D(
  preset: Solid3DPresetKind,
  cx = 960,
  cy = 540,
): Solid3DObjectData {
  return {
    preset,
    cx,
    cy,
    scale: 135,
    yaw: 0.52,
    pitch: 0.38,
    showOxyz: false,
    showAltitude: true,
    edgePoints: [],
    extraSegments: [],
    sections: [],
  };
}

// -----------------------------------------------------------------------------
// Mesh construction
// -----------------------------------------------------------------------------

function createAxes(
  origin: Vec3,
  ux: Vec3 = X_AXIS,
  uy: Vec3 = Y_AXIS,
  uz: Vec3 = Z_AXIS,
): Solid3DMesh['oxyzOrigin'] {
  return {
    origin,
    ux: normalize(ux),
    uy: normalize(uy),
    uz: normalize(uz),
  };
}

function createPolyhedron(
  vertices: Record<string, Vec3>,
  faceLists: string[][],
  origin: Vec3,
  altitude?: Solid3DMesh['altitude'],
): Solid3DMesh {
  const center = centroid(Object.values(vertices));

  // Preserve face indices while guaranteeing outward CCW winding.
  const faces = faceLists.map(face => {
    const points = face.map(id => vertices[id]);
    const normal = polygonNormal(points);
    const outward = sub(centroid(points), center);

    return dot(normal, outward) < 0
      ? [...face].reverse()
      : [...face];
  });

  const edges: [string, string][] = [];
  const seen = new Set<string>();

  for (const face of faces) {
    for (let i = 0; i < face.length; i++) {
      const a = face[i];
      const b = face[(i + 1) % face.length];
      const key = edgeKey(a, b);

      if (!seen.has(key)) {
        seen.add(key);
        edges.push([a, b]);
      }
    }
  }

  return {
    vertices,
    faces,
    edges,
    altitude,
    oxyzOrigin: createAxes(origin),
  };
}

function rectangularBox(
  width: number,
  depth: number,
  height: number,
): Solid3DMesh {
  const x = width / 2;
  const y = depth / 2;
  const z = height / 2;

  const vertices: Record<string, Vec3> = {
    A: v(-x, -y, -z),
    B: v(x, -y, -z),
    C: v(x, y, -z),
    D: v(-x, y, -z),
    "A'": v(-x, -y, z),
    "B'": v(x, -y, z),
    "C'": v(x, y, z),
    "D'": v(-x, y, z),
  };

  return createPolyhedron(
    vertices,
    [
      ['A', 'D', 'C', 'B'],
      ["A'", "B'", "C'", "D'"],
      ['A', 'B', "B'", "A'"],
      ['B', 'C', "C'", "B'"],
      ['C', 'D', "D'", "C'"],
      ['D', 'A', "A'", "D'"],
    ],
    vertices.A,
    {
      top: vertices["A'"],
      foot: vertices.A,
      baseU: X_AXIS,
      baseV: Y_AXIS,
    },
  );
}

function triangularPrism(oblique: boolean): Solid3DMesh {
  const A = v(-1.15, -0.8, -1.05);
  const B = v(1.15, -0.8, -1.05);
  const C = v(-0.45, 1.05, -1.05);

  const shift = oblique
    ? v(0.72, 0.38, 2.1)
    : v(0, 0, 2.1);

  const vertices: Record<string, Vec3> = {
    A,
    B,
    C,
    "A'": add(A, shift),
    "B'": add(B, shift),
    "C'": add(C, shift),
  };

  const foot = v(
    vertices["A'"].x,
    vertices["A'"].y,
    A.z,
  );

  return createPolyhedron(
    vertices,
    [
      ['A', 'C', 'B'],
      ["A'", "B'", "C'"],
      ['A', 'B', "B'", "A'"],
      ['B', 'C', "C'", "B'"],
      ['C', 'A', "A'", "C'"],
    ],
    A,
    {
      top: vertices["A'"],
      foot,
      footLabel: oblique ? 'H' : undefined,
      baseU: X_AXIS,
      baseV: Y_AXIS,
    },
  );
}

export function buildSolid3DMesh(
  preset: Solid3DPresetKind,
): Solid3DMesh {
  switch (preset) {
    case 'tetrahedron': {
      const side = 2.6;
      const triangleHeight = side * Math.sqrt(3) / 2;
      const height = side * Math.sqrt(2 / 3);

      const z = -height / 2;

      const A = v(-side / 2, -triangleHeight / 3, z);
      const B = v(side / 2, -triangleHeight / 3, z);
      const C = v(0, 2 * triangleHeight / 3, z);
      const S = v(0, 0, z + height);
      const H = v(0, 0, z);

      return createPolyhedron(
        { A, B, C, S },
        [
          ['A', 'C', 'B'],
          ['A', 'B', 'S'],
          ['B', 'C', 'S'],
          ['C', 'A', 'S'],
        ],
        A,
        {
          top: S,
          foot: H,
          footLabel: 'H',
          baseU: X_AXIS,
          baseV: Y_AXIS,
        },
      );
    }

    case 'pyramid-sa': {
      const A = v(0, 0, 0);
      const B = v(2.5, 0, 0);
      const C = v(2.5, 1.9, 0);
      const D = v(0, 1.9, 0);
      const S = v(0, 0, 2.45);

      return createPolyhedron(
        { A, B, C, D, S },
        [
          ['A', 'D', 'C', 'B'],
          ['A', 'B', 'S'],
          ['B', 'C', 'S'],
          ['C', 'D', 'S'],
          ['D', 'A', 'S'],
        ],
        A,
        {
          top: S,
          foot: A,
          baseU: X_AXIS,
          baseV: Y_AXIS,
        },
      );
    }

    case 'pyramid-regular': {
      const A = v(-1.25, -1.25, -1.2);
      const B = v(1.25, -1.25, -1.2);
      const C = v(1.25, 1.25, -1.2);
      const D = v(-1.25, 1.25, -1.2);
      const S = v(0, 0, 1.2);
      const O = v(0, 0, -1.2);

      return createPolyhedron(
        { A, B, C, D, S },
        [
          ['A', 'D', 'C', 'B'],
          ['A', 'B', 'S'],
          ['B', 'C', 'S'],
          ['C', 'D', 'S'],
          ['D', 'A', 'S'],
        ],
        O,
        {
          top: S,
          foot: O,
          footLabel: 'O',
          baseU: X_AXIS,
          baseV: Y_AXIS,
        },
      );
    }

    case 'prism-tri':
      return triangularPrism(false);

    case 'prism-oblique':
      return triangularPrism(true);

    case 'box':
      return rectangularBox(2.6, 1.8, 1.9);

    case 'cube':
      return rectangularBox(2, 2, 2);

    case 'cone': {
      const radius = 1.35;
      const height = 2.4;
      const O = v(0, 0, -height / 2);
      const S = v(0, 0, height / 2);

      return {
        vertices: { S, O },
        faces: [],
        edges: [],
        curvedKind: 'cone',
        radius,
        height,
        altitude: {
          top: S,
          foot: O,
          baseU: X_AXIS,
          baseV: Y_AXIS,
        },
        oxyzOrigin: createAxes(O),
      };
    }

    case 'cylinder': {
      const radius = 1.2;
      const height = 2.3;
      const O = v(0, 0, -height / 2);
      const top = v(0, 0, height / 2);

      return {
        vertices: { O, "O'": top },
        faces: [],
        edges: [],
        curvedKind: 'cylinder',
        radius,
        height,
        altitude: {
          top,
          foot: O,
          baseU: X_AXIS,
          baseV: Y_AXIS,
        },
        oxyzOrigin: createAxes(O),
      };
    }

    case 'sphere': {
      const O = v(0, 0, 0);

      return {
        vertices: { O },
        faces: [],
        edges: [],
        curvedKind: 'sphere',
        radius: 1.55,
        oxyzOrigin: createAxes(O),
      };
    }

    default: {
      const exhaustive: never = preset;
      throw new Error(`Unsupported solid preset: ${exhaustive}`);
    }
  }
}

// -----------------------------------------------------------------------------
// Named points and face visibility
// -----------------------------------------------------------------------------

function resolvePoints(
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
): Map<string, ResolvedPoint> {
  const points = new Map<string, ResolvedPoint>();

  for (const [id, position] of Object.entries(mesh.vertices)) {
    points.set(id, {
      id,
      label: data.vertexLabels?.[id] ?? id,
      position,
      isEdgePoint: false,
    });
  }

  if (mesh.altitude?.footLabel) {
    const id = mesh.altitude.footLabel;

    if (!points.has(id)) {
      points.set(id, {
        id,
        label: data.vertexLabels?.[id] ?? id,
        position: mesh.altitude.foot,
        isEdgePoint: false,
      });
    }
  }

  for (const point of data.edgePoints) {
    const a = mesh.vertices[point.edgeA];
    const b = mesh.vertices[point.edgeB];

    if (!a || !b || !Number.isFinite(point.t)) continue;
    if (points.has(point.id)) continue;

    const exists = mesh.edges.some(([edgeA, edgeB]) =>
      sameEdge(edgeA, edgeB, point.edgeA, point.edgeB),
    );

    if (!exists) continue;

    points.set(point.id, {
      id: point.id,
      label: point.label,
      position: lerp(a, b, clamp(point.t, 0, 1)),
      isEdgePoint: true,
      color: point.color,
    });
  }

  return points;
}

function facePoints(
  mesh: Solid3DMesh,
  faceIndex: number,
): Vec3[] {
  const face = mesh.faces[faceIndex];

  return face ? face.map(id => mesh.vertices[id]) : [];
}

function faceNormal(
  mesh: Solid3DMesh,
  faceIndex: number,
): Vec3 {
  return polygonNormal(facePoints(mesh, faceIndex));
}

function facePlane(
  mesh: Solid3DMesh,
  faceIndex: number,
): Solid3DPlane | null {
  const points = facePoints(mesh, faceIndex);

  if (points.length < 3) return null;

  const normal = polygonNormal(points);

  if (length(normal) < EPS) return null;

  return {
    normal,
    d: dot(normal, points[0]),
  };
}

function isFaceVisible(
  mesh: Solid3DMesh,
  faceIndex: number,
  data: Solid3DObjectData,
): boolean {
  const normal = rotateToCamera(
    faceNormal(mesh, faceIndex),
    data,
  );

  // Positive camera-space Y points toward the viewer.
  return normal.y > 0;
}

function computeEdgeVisibility(
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
): EdgeVisibility[] {
  const adjacency = new Map<string, number[]>();
  const frontFaces = mesh.faces.map((_, index) =>
    isFaceVisible(mesh, index, data),
  );

  mesh.faces.forEach((face, faceIndex) => {
    for (let i = 0; i < face.length; i++) {
      const key = edgeKey(
        face[i],
        face[(i + 1) % face.length],
      );

      const adjacent = adjacency.get(key) ?? [];
      adjacent.push(faceIndex);
      adjacency.set(key, adjacent);
    }
  });

  return mesh.edges.map(([edgeA, edgeB]) => {
    const faceIndices = adjacency.get(edgeKey(edgeA, edgeB)) ?? [];

    return {
      edgeA,
      edgeB,
      faceIndices,
      visible: faceIndices.some(index => frontFaces[index]),
    };
  });
}

// -----------------------------------------------------------------------------
// Analytic plane construction
// -----------------------------------------------------------------------------

function sectionPlane(
  mesh: Solid3DMesh,
  points: Map<string, ResolvedPoint>,
  spec: Solid3DSectionSpec,
): Solid3DPlane | null {
  const p1 = points.get(spec.pointIds[0])?.position;

  if (!p1) return null;

  let normal: Vec3;

  switch (spec.mode) {
    case 'three-points': {
      const p2 = points.get(spec.pointIds[1])?.position;
      const p3 = points.get(spec.pointIds[2])?.position;

      if (!p2 || !p3) return null;

      normal = cross(sub(p2, p1), sub(p3, p1));
      break;
    }

    case 'point-parallel-face': {
      if (spec.refFaceIndex === undefined) return null;

      const reference = facePlane(mesh, spec.refFaceIndex);

      if (!reference) return null;

      normal = reference.normal;
      break;
    }

    case 'two-points-parallel-edge': {
      const p2 = points.get(spec.pointIds[1])?.position;

      if (!p2 || !spec.refEdge) return null;

      const [edgeA, edgeB] = spec.refEdge;
      const a = mesh.vertices[edgeA];
      const b = mesh.vertices[edgeB];

      if (!a || !b) return null;

      const exists = mesh.edges.some(([ea, eb]) =>
        sameEdge(ea, eb, edgeA, edgeB),
      );

      if (!exists) return null;

      normal = cross(sub(p2, p1), sub(b, a));
      break;
    }

    default:
      return null;
  }

  if (length(normal) <= EPS) return null;

  normal = normalize(normal);

  // Give cutawayTop a predictable orientation for nonvertical planes.
  if (
    normal.z < -EPS ||
    (
      Math.abs(normal.z) <= EPS &&
      (
        normal.y < -EPS ||
        (Math.abs(normal.y) <= EPS && normal.x < 0)
      )
    )
  ) {
    normal = mul(normal, -1);
  }

  return {
    normal,
    d: dot(normal, p1),
  };
}

// -----------------------------------------------------------------------------
// Analytic plane-polyhedron cross-section
// -----------------------------------------------------------------------------

function intersectSegmentWithPlane(
  a: Vec3,
  b: Vec3,
  plane: Solid3DPlane,
): Vec3[] {
  const da = signedPlaneDistance(plane, a);
  const db = signedPlaneDistance(plane, b);

  const aOnPlane = Math.abs(da) <= EPS;
  const bOnPlane = Math.abs(db) <= EPS;

  if (aOnPlane && bOnPlane) return [a, b];
  if (aOnPlane) return [a];
  if (bOnPlane) return [b];

  if ((da > 0) === (db > 0)) return [];

  return [
    lerp(a, b, clamp(da / (da - db), 0, 1)),
  ];
}

function farthestPair(points: readonly Vec3[]): [Vec3, Vec3] | null {
  let pair: [Vec3, Vec3] | null = null;
  let maximum = EPS;

  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const separation = distance(points[i], points[j]);

      if (separation > maximum) {
        maximum = separation;
        pair = [points[i], points[j]];
      }
    }
  }

  return pair;
}

function addSectionEdge(
  result: Solid3DSectionEdge[],
  from: Vec3,
  to: Vec3,
  faceIndex: number,
  visible: boolean,
): void {
  if (samePoint(from, to)) return;

  const existing = result.find(edge =>
    (
      samePoint(edge.from, from) &&
      samePoint(edge.to, to)
    ) ||
    (
      samePoint(edge.from, to) &&
      samePoint(edge.to, from)
    ),
  );

  if (existing) {
    // A section coinciding with a mesh edge inherits the visibility
    // of both adjacent faces.
    if (visible && !existing.visible) {
      existing.faceIndex = faceIndex;
    }

    existing.visible = existing.visible || visible;
    return;
  }

  result.push({ from, to, faceIndex, visible });
}

function orderSectionPolygon(
  points: Vec3[],
  normal: Vec3,
): Vec3[] {
  const center = centroid(points);
  const [u, w] = planeBasis(normal);

  const ordered = [...points].sort((a, b) => {
    const da = sub(a, center);
    const db = sub(b, center);

    const angleA = Math.atan2(dot(da, w), dot(da, u));
    const angleB = Math.atan2(dot(db, w), dot(db, u));

    return angleA - angleB;
  });

  // Remove redundant collinear vertices.
  let changed = true;

  while (changed && ordered.length > 3) {
    changed = false;

    for (let i = 0; i < ordered.length; i++) {
      const a = ordered[(i - 1 + ordered.length) % ordered.length];
      const b = ordered[i];
      const c = ordered[(i + 1) % ordered.length];

      const ab = sub(b, a);
      const bc = sub(c, b);

      if (
        length(cross(ab, bc)) <= EPS * (length(ab) + length(bc)) &&
        dot(ab, bc) >= -EPS
      ) {
        ordered.splice(i, 1);
        changed = true;
        break;
      }
    }
  }

  return ordered;
}

function pointInsidePolyhedron(
  mesh: Solid3DMesh,
  point: Vec3,
): boolean {
  return mesh.faces.every((_, index) => {
    const plane = facePlane(mesh, index);

    return !plane || signedPlaneDistance(plane, point) <= EPS;
  });
}

function pointOnFace(
  mesh: Solid3DMesh,
  point: Vec3,
  faceIndex: number,
): boolean {
  const plane = facePlane(mesh, faceIndex);

  if (!plane || Math.abs(signedPlaneDistance(plane, point)) > EPS) {
    return false;
  }

  return pointInsidePolyhedron(mesh, point);
}

function computeAuxiliaryLines(
  mesh: Solid3DMesh,
  sectionEdges: Solid3DSectionEdge[],
  inputPoints: Vec3[],
): Solid3DAuxLine[] {
  const basePlane = facePlane(mesh, 0);

  if (!basePlane) return [];

  const candidates: [Vec3, Vec3][] = sectionEdges.map(edge => [
    edge.from,
    edge.to,
  ]);

  // Named construction points can determine a useful extension
  // independently of the final clipped section boundary.
  for (let i = 0; i < inputPoints.length; i++) {
    for (let j = i + 1; j < inputPoints.length; j++) {
      const a = inputPoints[i];
      const b = inputPoints[j];

      const shareFace = mesh.faces.some((_, faceIndex) =>
        pointOnFace(mesh, a, faceIndex) &&
        pointOnFace(mesh, b, faceIndex),
      );

      if (shareFace) {
        candidates.push([a, b]);
      }
    }
  }

  const result: Solid3DAuxLine[] = [];

  for (const [a, b] of candidates) {
    const direction = sub(b, a);

    if (length(direction) <= EPS) continue;

    const denominator = dot(basePlane.normal, direction);

    if (Math.abs(denominator) <= EPS) continue;

    const t = (
      basePlane.d - dot(basePlane.normal, a)
    ) / denominator;

    if (t >= -EPS && t <= 1 + EPS) continue;

    const intersection = add(a, mul(direction, t));

    if (pointInsidePolyhedron(mesh, intersection)) continue;

    const from = t < 0 ? a : b;

    if (distance(from, intersection) > MAX_AUX_DISTANCE) continue;

    const duplicate = result.some(line =>
      samePoint(line.from, from) &&
      samePoint(line.intersection, intersection),
    );

    if (!duplicate) {
      result.push({
        from,
        to: intersection,
        intersection,
      });
    }
  }

  return result;
}

export function computeSolid3DSection(
  data: Solid3DObjectData,
  spec: Solid3DSectionSpec,
  mesh: Solid3DMesh = buildSolid3DMesh(data.preset),
): Solid3DSectionResult | null {
  if (mesh.curvedKind || mesh.faces.length === 0) return null;

  const points = resolvePoints(mesh, data);
  const plane = sectionPlane(mesh, points, spec);

  if (!plane) return null;

  const intersections: Vec3[] = [];
  const edges: Solid3DSectionEdge[] = [];

  for (let faceIndex = 0; faceIndex < mesh.faces.length; faceIndex++) {
    const polygon = facePoints(mesh, faceIndex);
    const local: Vec3[] = [];

    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];

      for (const point of intersectSegmentWithPlane(a, b, plane)) {
        addUniquePoint(local, point);
        addUniquePoint(intersections, point);
      }
    }

    const visible = isFaceVisible(mesh, faceIndex, data);

    const coplanar = polygon.every(point =>
      Math.abs(signedPlaneDistance(plane, point)) <= EPS,
    );

    if (coplanar) {
      for (let i = 0; i < polygon.length; i++) {
        addSectionEdge(
          edges,
          polygon[i],
          polygon[(i + 1) % polygon.length],
          faceIndex,
          visible,
        );
      }
    } else {
      const pair = farthestPair(local);

      if (pair) {
        addSectionEdge(
          edges,
          pair[0],
          pair[1],
          faceIndex,
          visible,
        );
      }
    }
  }

  if (intersections.length < 3) return null;

  const polygon = orderSectionPolygon(intersections, plane.normal);

  if (polygon.length < 3 || length(polygonNormal(polygon)) < EPS) {
    return null;
  }

  const inputPoints: Vec3[] = [];

  for (const id of spec.pointIds) {
    const point = points.get(id);

    if (point) inputPoints.push(point.position);
  }

  return {
    plane,
    polygon,
    edges,
    auxLines: spec.showAuxLines
      ? computeAuxiliaryLines(mesh, edges, inputPoints)
      : [],
  };
}

// -----------------------------------------------------------------------------
// Cutaway clipping
// -----------------------------------------------------------------------------

function clipPolygonByPlane(
  polygon: Vec3[],
  plane: Solid3DPlane,
  keepPositive: boolean,
): Vec3[] {
  if (polygon.length === 0) return [];

  const result: Vec3[] = [];
  const sign = keepPositive ? 1 : -1;

  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];

    const da = signedPlaneDistance(plane, a);
    const db = signedPlaneDistance(plane, b);

    const aInside = da * sign >= -EPS;
    const bInside = db * sign >= -EPS;

    if (aInside) {
      addUniquePoint(result, a);
    }

    if (aInside !== bInside && Math.abs(da - db) > EPS) {
      const t = clamp(da / (da - db), 0, 1);
      addUniquePoint(result, lerp(a, b, t));
    }
  }

  return result;
}

function polygonHasArea(points: Vec3[]): boolean {
  if (points.length < 3) return false;

  const origin = points[0];
  let areaVector = v(0, 0, 0);

  for (let i = 1; i < points.length - 1; i++) {
    areaVector = add(
      areaVector,
      cross(
        sub(points[i], origin),
        sub(points[i + 1], origin),
      ),
    );
  }

  return length(areaVector) > EPS;
}

function splitCutawayPolygon(
  polygon: Vec3[],
  planes: readonly Solid3DPlane[],
): Array<{ points: Vec3[]; alpha: number }> {
  let pieces = [{ points: polygon, alpha: 1 }];

  for (const plane of planes) {
    const next: typeof pieces = [];

    for (const piece of pieces) {
      if (piece.alpha === CUTAWAY_ALPHA) {
        next.push(piece);
        continue;
      }

      const distances = piece.points.map(point =>
        signedPlaneDistance(plane, point),
      );

      if (distances.every(value => value <= EPS)) {
        next.push(piece);
        continue;
      }

      if (distances.every(value => value >= -EPS)) {
        next.push({
          points: piece.points,
          alpha: CUTAWAY_ALPHA,
        });
        continue;
      }

      const negative = clipPolygonByPlane(piece.points, plane, false);
      const positive = clipPolygonByPlane(piece.points, plane, true);

      if (polygonHasArea(negative)) {
        next.push({ points: negative, alpha: 1 });
      }

      if (polygonHasArea(positive)) {
        next.push({ points: positive, alpha: CUTAWAY_ALPHA });
      }
    }

    pieces = next;
  }

  return pieces;
}

function splitCutawaySegment(
  a: Vec3,
  b: Vec3,
  planes: readonly Solid3DPlane[],
): Array<{ from: Vec3; to: Vec3; alpha: number }> {
  const parameters = [0, 1];

  for (const plane of planes) {
    const da = signedPlaneDistance(plane, a);
    const db = signedPlaneDistance(plane, b);

    if (
      (da < -EPS && db > EPS) ||
      (da > EPS && db < -EPS)
    ) {
      parameters.push(da / (da - db));
    }
  }

  parameters.sort((first, second) => first - second);

  const result: Array<{
    from: Vec3;
    to: Vec3;
    alpha: number;
  }> = [];

  for (let i = 0; i < parameters.length - 1; i++) {
    const t0 = parameters[i];
    const t1 = parameters[i + 1];

    if (t1 - t0 <= EPS) continue;

    const midpoint = lerp(a, b, (t0 + t1) / 2);

    const dimmed = planes.some(plane =>
      signedPlaneDistance(plane, midpoint) > EPS,
    );

    result.push({
      from: lerp(a, b, t0),
      to: lerp(a, b, t1),
      alpha: dimmed ? CUTAWAY_ALPHA : 1,
    });
  }

  return result;
}

// -----------------------------------------------------------------------------
// Canvas primitives
// -----------------------------------------------------------------------------

function traceProjectedPath(
  ctx: CanvasRenderingContext2D,
  points: readonly Point2D[],
  closed = false,
): void {
  if (points.length === 0) return;

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);

  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }

  if (closed) ctx.closePath();
}

function trace3DPath(
  ctx: CanvasRenderingContext2D,
  points: readonly Vec3[],
  data: Solid3DObjectData,
  closed = false,
): void {
  traceProjectedPath(
    ctx,
    points.map(point => project3D(point, data)),
    closed,
  );
}

function stroke3DPath(
  ctx: CanvasRenderingContext2D,
  points: readonly Vec3[],
  data: Solid3DObjectData,
  style: StrokeStyle,
  closed = false,
): void {
  if (points.length < 2) return;

  ctx.save();

  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.width;
  ctx.globalAlpha *= style.alpha ?? 1;
  ctx.lineJoin = 'round';
  ctx.lineCap = style.dashed ? 'butt' : 'round';
  ctx.setLineDash(style.dashed ? DASH_PATTERN : []);

  trace3DPath(ctx, points, data, closed);
  ctx.stroke();

  ctx.restore();
}

function fill3DPolygon(
  ctx: CanvasRenderingContext2D,
  points: readonly Vec3[],
  data: Solid3DObjectData,
  color: string,
  opacity: number,
): void {
  if (points.length < 3) return;

  ctx.save();

  ctx.fillStyle = color;
  ctx.globalAlpha *= clamp(opacity, 0, 1);

  trace3DPath(ctx, points, data, true);
  ctx.fill();

  ctx.restore();
}

function drawCutawayLine(
  ctx: CanvasRenderingContext2D,
  from: Vec3,
  to: Vec3,
  data: Solid3DObjectData,
  style: StrokeStyle,
  planes: readonly Solid3DPlane[],
): void {
  for (const part of splitCutawaySegment(from, to, planes)) {
    stroke3DPath(ctx, [part.from, part.to], data, {
      ...style,
      alpha: (style.alpha ?? 1) * part.alpha,
    });
  }
}

function drawLabel(
  ctx: CanvasRenderingContext2D,
  label: string,
  x: number,
  y: number,
  color = '#172033',
  fontSize = 22,
): void {
  ctx.save();

  ctx.font = `italic 600 ${fontSize}px "Times New Roman", serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.lineWidth = 4.5;
  ctx.strokeText(label, x, y);

  ctx.fillStyle = color;
  ctx.fillText(label, x, y);

  ctx.restore();
}

function drawPointDot(
  ctx: CanvasRenderingContext2D,
  point: Point2D,
  color: string,
  radius = 3.5,
): void {
  ctx.save();

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(point.x, point.y, radius, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.restore();
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  from: Point2D,
  to: Point2D,
  color: string,
  size = 11,
): void {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);

  ctx.save();

  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);

  ctx.lineTo(
    to.x - size * Math.cos(angle - Math.PI / 6),
    to.y - size * Math.sin(angle - Math.PI / 6),
  );

  ctx.lineTo(
    to.x - size * Math.cos(angle + Math.PI / 6),
    to.y - size * Math.sin(angle + Math.PI / 6),
  );

  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

// -----------------------------------------------------------------------------
// Polyhedron rendering
// -----------------------------------------------------------------------------

function drawPolyhedronFaces(
  ctx: CanvasRenderingContext2D,
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
  color: string,
  planes: readonly Solid3DPlane[],
): void {
  const faces = mesh.faces.map((_, faceIndex) => {
    const points = facePoints(mesh, faceIndex);
    const normal = rotateToCamera(
      faceNormal(mesh, faceIndex),
      data,
    );

    return {
      points,
      normal,
      depth: project3D(centroid(points), data).depth,
    };
  });

  // Painter order from farther faces to nearer faces.
  faces.sort((a, b) => a.depth - b.depth);

  const fillScale =
    data.fillOpacity !== undefined
      ? clamp(data.fillOpacity, 0, 0.85) / 0.11
      : 1;

  for (const face of faces) {
    const facing = Math.max(0, face.normal.y);
    const opacity = clamp((0.025 + facing * 0.085) * fillScale, 0, 0.82);
    if (opacity <= 0.002) continue;

    for (const piece of splitCutawayPolygon(face.points, planes)) {
      fill3DPolygon(
        ctx,
        piece.points,
        data,
        color,
        opacity * piece.alpha,
      );
    }
  }
}

export function solid3DEdgeKey(edgeA: string, edgeB: string): string {
  return edgeA < edgeB ? `${edgeA}|${edgeB}` : `${edgeB}|${edgeA}`;
}

function drawPolyhedronEdges(
  ctx: CanvasRenderingContext2D,
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
  edges: EdgeVisibility[],
  visible: boolean,
  color: string,
  width: number,
  planes: readonly Solid3DPlane[],
): void {
  const lineStyle = data.lineStyle ?? 'auto';
  for (const edge of edges) {
    if (edge.visible !== visible) continue;

    const ov = data.edgeOverrides?.[solid3DEdgeKey(edge.edgeA, edge.edgeB)];
    if (ov?.hidden) continue;

    const effStyle = ov?.style ?? lineStyle;
    const isDashed =
      effStyle === 'solid'
        ? false
        : effStyle === 'dashed'
          ? true
          : !visible;

    drawCutawayLine(
      ctx,
      mesh.vertices[edge.edgeA],
      mesh.vertices[edge.edgeB],
      data,
      {
        color: ov?.color ?? color,
        width: ov?.lineWidth ?? (visible ? width : width * 0.86),
        dashed: isDashed,
        alpha: visible ? 1 : 0.78,
      },
      planes,
    );
  }
}

// -----------------------------------------------------------------------------
// Curved geometry
// -----------------------------------------------------------------------------

function circlePoint(
  center: Vec3,
  radius: number,
  angle: number,
): Vec3 {
  return v(
    center.x + radius * Math.cos(angle),
    center.y + radius * Math.sin(angle),
    center.z,
  );
}

function sampleCircle(
  center: Vec3,
  radius: number,
  start = 0,
  end = TAU,
  steps = CURVE_STEPS,
): Vec3[] {
  const count = Math.max(
    2,
    Math.ceil(steps * Math.abs(end - start) / TAU),
  );

  const result: Vec3[] = [];

  for (let i = 0; i <= count; i++) {
    result.push(
      circlePoint(center, radius, start + (end - start) * i / count),
    );
  }

  return result;
}

interface CircularVisibility {
  angle: number;
  halfAngle: number;
  tangentAngles: number[];
}

function circleVisibility(
  center: Vec3,
  radius: number,
  viewer: Vec3,
): CircularVisibility {
  const dx = viewer.x - center.x;
  const dy = viewer.y - center.y;
  const radialDistance = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);

  if (radialDistance <= radius + EPS) {
    return {
      angle,
      halfAngle: 0,
      tangentAngles: [],
    };
  }

  // Tangency condition:
  // (viewer - P) · (P - center) = 0.
  const halfAngle = Math.acos(
    clamp(radius / radialDistance, -1, 1),
  );

  return {
    angle,
    halfAngle,
    tangentAngles: [
      angle - halfAngle,
      angle + halfAngle,
    ],
  };
}

function drawCircularRim(
  ctx: CanvasRenderingContext2D,
  center: Vec3,
  radius: number,
  visibility: CircularVisibility,
  data: Solid3DObjectData,
  color: string,
  width: number,
  front: boolean,
): void {
  const { angle, halfAngle } = visibility;

  const start = front
    ? angle - halfAngle
    : angle + halfAngle;

  const end = front
    ? angle + halfAngle
    : angle + TAU - halfAngle;

  if (end - start <= EPS) return;

  const lineStyle = data.lineStyle ?? 'auto';
  const isDashed =
    lineStyle === 'solid' ? false : lineStyle === 'dashed' ? true : !front;

  stroke3DPath(
    ctx,
    sampleCircle(center, radius, start, end),
    data,
    {
      color,
      width: front ? width : width * 0.86,
      dashed: isDashed,
      alpha: front ? 1 : 0.78,
    },
  );
}

function coneVisibility(
  apex: Vec3,
  center: Vec3,
  radius: number,
  viewer: Vec3,
): CircularVisibility {
  // Project the camera-apex line onto the base plane.
  // Tangents from this point determine the two cone generators.
  const denominator = viewer.z - apex.z;

  if (Math.abs(denominator) <= EPS) {
    const direction = sub(viewer, apex);

    const angle = Math.atan2(direction.y, direction.x);

    return {
      angle,
      halfAngle: Math.PI / 2,
      tangentAngles: [
        angle - Math.PI / 2,
        angle + Math.PI / 2,
      ],
    };
  }

  const t = (center.z - apex.z) / denominator;
  const projectedViewer = lerp(apex, viewer, t);

  const result = circleVisibility(center, radius, projectedViewer);

  // Preserve the same tangent points when the projection lies
  // on the opposite ray of the camera-apex line.
  if (t < 0 && result.tangentAngles.length === 2) {
    return {
      angle: result.angle + Math.PI,
      halfAngle: Math.PI - result.halfAngle,
      tangentAngles: result.tangentAngles,
    };
  }

  return result;
}

function sphereSilhouette(
  center: Vec3,
  radius: number,
  viewer: Vec3,
): Vec3[] {
  const direction = sub(viewer, center);
  const d = length(direction);

  if (d <= radius + EPS) return [];

  const axis = normalize(direction);

  // The sphere's apparent contour is the circle of points P
  // satisfying (viewer - P) · (P - center) = 0.
  const offset = radius * radius / d;

  const contourCenter = add(center, mul(axis, offset));

  const contourRadius = radius * Math.sqrt(
    Math.max(0, 1 - radius * radius / (d * d)),
  );

  const [u, w] = planeBasis(axis);
  const result: Vec3[] = [];

  for (let i = 0; i < CURVE_STEPS; i++) {
    const angle = TAU * i / CURVE_STEPS;

    result.push(add(
      contourCenter,
      add(
        mul(u, contourRadius * Math.cos(angle)),
        mul(w, contourRadius * Math.sin(angle)),
      ),
    ));
  }

  return result;
}

function convexHull2D(points: Point2D[]): Point2D[] {
  if (points.length <= 2) return points;

  const sorted = [...points].sort(
    (a, b) => a.x - b.x || a.y - b.y,
  );

  function turn(a: Point2D, b: Point2D, c: Point2D): number {
    return (
      (b.x - a.x) * (c.y - a.y) -
      (b.y - a.y) * (c.x - a.x)
    );
  }

  const lower: Point2D[] = [];
  const upper: Point2D[] = [];

  for (const point of sorted) {
    while (
      lower.length >= 2 &&
      turn(
        lower[lower.length - 2],
        lower[lower.length - 1],
        point,
      ) <= 0
    ) {
      lower.pop();
    }

    lower.push(point);
  }

  for (let i = sorted.length - 1; i >= 0; i--) {
    const point = sorted[i];

    while (
      upper.length >= 2 &&
      turn(
        upper[upper.length - 2],
        upper[upper.length - 1],
        point,
      ) <= 0
    ) {
      upper.pop();
    }

    upper.push(point);
  }

  lower.pop();
  upper.pop();

  return lower.concat(upper);
}

function curvedSilhouette(
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
): Point2D[] {
  const radius = mesh.radius ?? 1;

  switch (mesh.curvedKind) {
    case 'cone':
      return convexHull2D(
        [...sampleCircle(mesh.vertices.O, radius), mesh.vertices.S]
          .map(point => project3D(point, data)),
      );

    case 'cylinder':
      return convexHull2D([
        ...sampleCircle(mesh.vertices.O, radius),
        ...sampleCircle(mesh.vertices["O'"], radius),
      ].map(point => project3D(point, data)));

    case 'sphere':
      return sphereSilhouette(
        mesh.vertices.O,
        radius,
        cameraPosition(data),
      ).map(point => project3D(point, data));

    default:
      return [];
  }
}

function drawCurvedShading(
  ctx: CanvasRenderingContext2D,
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
  color: string,
): void {
  const silhouette = curvedSilhouette(mesh, data);

  if (silhouette.length < 3) return;

  ctx.save();

  const fillMult =
    data.fillOpacity !== undefined
      ? clamp(data.fillOpacity, 0, 0.85) / 0.11
      : 1;
  ctx.fillStyle = color;
  ctx.globalAlpha *= clamp(0.055 * fillMult, 0, 0.75);

  traceProjectedPath(ctx, silhouette, true);
  ctx.fill();

  ctx.restore();

  if (mesh.curvedKind === 'cylinder') {
    const top = mesh.vertices["O'"];
    const base = mesh.vertices.O;
    const viewer = cameraPosition(data);
    const radius = mesh.radius ?? 1.2;

    if (viewer.z > top.z) {
      fill3DPolygon(
        ctx,
        sampleCircle(top, radius),
        data,
        color,
        0.075,
      );
    } else if (viewer.z < base.z) {
      fill3DPolygon(
        ctx,
        sampleCircle(base, radius),
        data,
        color,
        0.075,
      );
    }
  }
}

function drawCurvedEdges(
  ctx: CanvasRenderingContext2D,
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
  color: string,
  width: number,
  front: boolean,
): void {
  const radius = mesh.radius ?? 1;
  const viewer = cameraPosition(data);

  switch (mesh.curvedKind) {
    case 'cone': {
      const apex = mesh.vertices.S;
      const center = mesh.vertices.O;

      const visibility = coneVisibility(
        apex,
        center,
        radius,
        viewer,
      );

      drawCircularRim(
        ctx,
        center,
        radius,
        visibility,
        data,
        color,
        width,
        front,
      );

      if (front) {
        for (const angle of visibility.tangentAngles) {
          stroke3DPath(
            ctx,
            [apex, circlePoint(center, radius, angle)],
            data,
            { color, width },
          );
        }
      }

      break;
    }

    case 'cylinder': {
      const base = mesh.vertices.O;
      const top = mesh.vertices["O'"];

      const visibility = circleVisibility(base, radius, viewer);

      drawCircularRim(
        ctx,
        base,
        radius,
        visibility,
        data,
        color,
        width,
        front,
      );

      drawCircularRim(
        ctx,
        top,
        radius,
        visibility,
        data,
        color,
        width,
        front,
      );

      if (front) {
        for (const angle of visibility.tangentAngles) {
          stroke3DPath(
            ctx,
            [
              circlePoint(base, radius, angle),
              circlePoint(top, radius, angle),
            ],
            data,
            { color, width },
          );
        }
      }

      break;
    }

    case 'sphere': {
      const center = mesh.vertices.O;

      drawCircularRim(
        ctx,
        center,
        radius,
        circleVisibility(center, radius, viewer),
        data,
        color,
        width * 0.9,
        front,
      );

      if (front) {
        stroke3DPath(
          ctx,
          sphereSilhouette(center, radius, viewer),
          data,
          { color, width },
          true,
        );
      }

      break;
    }
  }
}

// -----------------------------------------------------------------------------
// Altitude and perspective right-angle marker
// -----------------------------------------------------------------------------

function drawAltitude(
  ctx: CanvasRenderingContext2D,
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
  color: string,
  width: number,
  planes: readonly Solid3DPlane[],
): void {
  if (!data.showAltitude || !mesh.altitude) return;

  const { top, foot, baseU, baseV } = mesh.altitude;

  const direction = normalize(sub(top, foot));

  if (length(direction) < EPS) return;

  const existingEdge = mesh.edges.some(([a, b]) => {
    const p = mesh.vertices[a];
    const q = mesh.vertices[b];

    return (
      (samePoint(p, top) && samePoint(q, foot)) ||
      (samePoint(q, top) && samePoint(p, foot))
    );
  });

  if (!existingEdge) {
    drawCutawayLine(
      ctx,
      top,
      foot,
      data,
      {
        color,
        width: width * 0.8,
        dashed: true,
        alpha: 0.85,
      },
      planes,
    );
  }

  const size = Math.min(0.18, distance(top, foot) * 0.16);
  const up = mul(direction, size);

  // Choose the more clearly projected base-plane direction.
  const screenFoot = project3D(foot, data);

  const score = (axis: Vec3): number => {
    const p = project3D(add(foot, mul(axis, size)), data);
    const q = project3D(add(foot, up), data);

    return Math.abs(
      (p.x - screenFoot.x) * (q.y - screenFoot.y) -
      (p.y - screenFoot.y) * (q.x - screenFoot.x),
    );
  };

  const baseDirection = score(baseU) >= score(baseV)
    ? normalize(baseU)
    : normalize(baseV);

  const side = mul(baseDirection, size);

  const a = add(foot, side);
  const b = add(a, up);
  const c = add(foot, up);

  // A square in the actual vertical plane projects naturally
  // as a perspective right-angle parallelogram.
  stroke3DPath(
    ctx,
    [a, b, c],
    data,
    {
      color,
      width: Math.max(1.35, width * 0.72),
      alpha: 0.95,
    },
  );
}

// -----------------------------------------------------------------------------
// Oxyz coordinate axes
// -----------------------------------------------------------------------------

function drawAxes(
  ctx: CanvasRenderingContext2D,
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
  isDarkBg: boolean,
): void {
  if (!data.showOxyz) return;

  const { origin, ux, uy, uz } = mesh.oxyzOrigin;

  const axes: Array<{
    direction: Vec3;
    label: string;
    color: string;
  }> = [
    {
      direction: ux,
      label: 'x',
      color: isDarkBg ? '#ff7373' : '#dc2626',
    },
    {
      direction: uy,
      label: 'y',
      color: isDarkBg ? '#65dc91' : '#15803d',
    },
    {
      direction: uz,
      label: 'z',
      color: isDarkBg ? '#79b8ff' : '#2563eb',
    },
  ];

  const vertices = Object.values(mesh.vertices);
  const screenOrigin = project3D(origin, data);

  for (const axis of axes) {
    const extent = vertices.reduce(
      (maximum, point) => Math.max(
        maximum,
        dot(sub(point, origin), axis.direction),
      ),
      mesh.curvedKind ? mesh.radius ?? 1 : 0,
    );

    const axisLength = Math.max(1.75, extent + 0.52);
    const endpoint = add(origin, mul(axis.direction, axisLength));
    const screenEndpoint = project3D(endpoint, data);

    stroke3DPath(
      ctx,
      [origin, endpoint],
      data,
      {
        color: axis.color,
        width: 2,
        alpha: 0.92,
      },
    );

    drawArrowhead(
      ctx,
      screenOrigin,
      screenEndpoint,
      axis.color,
    );

    const angle = Math.atan2(
      screenEndpoint.y - screenOrigin.y,
      screenEndpoint.x - screenOrigin.x,
    );

    drawLabel(
      ctx,
      axis.label,
      screenEndpoint.x + Math.cos(angle) * 8 + 3,
      screenEndpoint.y + Math.sin(angle) * 8,
      axis.color,
      21,
    );
  }

  const originIsNamed = Object.values(mesh.vertices).some(
    point => samePoint(point, origin),
  );

  const altitudeNamesOrigin = Boolean(
    mesh.altitude?.footLabel &&
    samePoint(mesh.altitude.foot, origin),
  );

  if (!originIsNamed && !altitudeNamesOrigin) {
    drawPointDot(ctx, screenOrigin, '#334155', 3);
    drawLabel(ctx, 'O', screenOrigin.x - 18, screenOrigin.y + 15);
  }
}

// -----------------------------------------------------------------------------
// Cross-section rendering
// -----------------------------------------------------------------------------

function drawSectionFills(
  ctx: CanvasRenderingContext2D,
  sections: readonly ActiveSection[],
  data: Solid3DObjectData,
): void {
  for (const { spec, result } of sections) {
    fill3DPolygon(
      ctx,
      result.polygon,
      data,
      spec.color,
      clamp(spec.fillOpacity, 0, 1),
    );
  }
}

function drawSectionBorders(
  ctx: CanvasRenderingContext2D,
  sections: readonly ActiveSection[],
  data: Solid3DObjectData,
  visible: boolean,
  width: number,
): void {
  for (const { spec, result } of sections) {
    for (const edge of result.edges) {
      if (edge.visible !== visible) continue;

      stroke3DPath(
        ctx,
        [edge.from, edge.to],
        data,
        {
          color: spec.color,
          width: visible ? width : width * 0.9,
          dashed: !visible,
          alpha: visible ? 1 : 0.9,
        },
      );
    }
  }
}

function drawAuxiliaryLines(
  ctx: CanvasRenderingContext2D,
  sections: readonly ActiveSection[],
  data: Solid3DObjectData,
): void {
  const marked: Vec3[] = [];

  for (const { spec, result } of sections) {
    for (const line of result.auxLines) {
      stroke3DPath(
        ctx,
        [line.from, line.to],
        data,
        {
          color: spec.color,
          width: 1.7,
          dashed: true,
          alpha: 0.72,
        },
      );

      if (!marked.some(point => samePoint(point, line.intersection))) {
        marked.push(line.intersection);

        drawPointDot(
          ctx,
          project3D(line.intersection, data),
          spec.color,
          3,
        );
      }
    }
  }
}

// -----------------------------------------------------------------------------
// Custom construction segments
// -----------------------------------------------------------------------------

function segmentIsVisibleOnSurface(
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
  a: Vec3,
  b: Vec3,
): boolean {
  return mesh.faces.some((_, faceIndex) =>
    pointOnFace(mesh, a, faceIndex) &&
    pointOnFace(mesh, b, faceIndex) &&
    isFaceVisible(mesh, faceIndex, data),
  );
}

function drawExtraSegments(
  ctx: CanvasRenderingContext2D,
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
  points: Map<string, ResolvedPoint>,
  planes: readonly Solid3DPlane[],
  width: number,
  drawDashed: boolean,
): void {
  for (const segment of data.extraSegments) {
    const a = points.get(segment.fromId)?.position;
    const b = points.get(segment.toId)?.position;

    if (!a || !b || samePoint(a, b)) continue;

    const dashed = segment.style === 'dashed' ||
      (
        segment.style === 'auto' &&
        !segmentIsVisibleOnSurface(mesh, data, a, b)
      );

    if (dashed !== drawDashed) continue;

    drawCutawayLine(
      ctx,
      a,
      b,
      data,
      {
        color: segment.color,
        width: segment.lineWidth ?? width * 0.92,
        dashed,
      },
      planes,
    );
  }
}

// -----------------------------------------------------------------------------
// Point labels and interaction highlights
// -----------------------------------------------------------------------------

function getHighlightEdge(
  highlight?: Solid3DHighlightInfo,
): [string, string] | undefined {
  const edge = highlight?.hoverEdge ?? highlight?.edge;

  if (!edge) return undefined;

  return Array.isArray(edge)
    ? edge
    : [edge.edgeA, edge.edgeB];
}

function isPointHighlighted(
  id: string,
  highlight?: Solid3DHighlightInfo,
): boolean {
  return (
    highlight?.pointId === id ||
    highlight?.hoverPointId === id ||
    highlight?.selectedPointIds?.includes(id) === true
  );
}

function drawInteractionHighlights(
  ctx: CanvasRenderingContext2D,
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
  highlight?: Solid3DHighlightInfo,
): void {
  if (!highlight) return;

  const color = '#f59e0b';

  const faceIndex = highlight.hoverFaceIndex ?? highlight.faceIndex;

  if (faceIndex !== undefined && mesh.faces[faceIndex]) {
    const polygon = facePoints(mesh, faceIndex);

    fill3DPolygon(ctx, polygon, data, color, 0.17);

    stroke3DPath(
      ctx,
      polygon,
      data,
      {
        color,
        width: 2.6,
        dashed: !isFaceVisible(mesh, faceIndex, data),
      },
      true,
    );
  }

  const edge = getHighlightEdge(highlight);

  if (edge) {
    const a = mesh.vertices[edge[0]];
    const b = mesh.vertices[edge[1]];

    if (a && b) {
      const visibility = computeEdgeVisibility(mesh, data).find(item =>
        sameEdge(item.edgeA, item.edgeB, edge[0], edge[1]),
      );

      stroke3DPath(
        ctx,
        [a, b],
        data,
        {
          color,
          width: 4.5,
          dashed: visibility ? !visibility.visible : false,
          alpha: 0.9,
        },
      );
    }
  }
}

function drawNamedPoints(
  ctx: CanvasRenderingContext2D,
  mesh: Solid3DMesh,
  data: Solid3DObjectData,
  points: Map<string, ResolvedPoint>,
  color: string,
  planes: readonly Solid3DPlane[],
  highlight?: Solid3DHighlightInfo,
): void {
  const center = project3D(
    centroid(Object.values(mesh.vertices)),
    data,
  );

  const ordered = Array.from(points.values())
    .map(point => ({
      point,
      screen: project3D(point.position, data),
    }))
    .sort((a, b) => a.screen.depth - b.screen.depth);

  const occupied: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
  }> = [];

  ctx.save();
  ctx.font = 'italic 600 22px "Times New Roman", serif';

  for (const { point, screen } of ordered) {
    const auxiliaryFoot = Boolean(
      mesh.altitude?.footLabel === point.id &&
      !mesh.vertices[point.id],
    );

    if (
      auxiliaryFoot &&
      !data.showAltitude &&
      !(
        data.showOxyz &&
        samePoint(point.position, mesh.oxyzOrigin.origin)
      ) &&
      !isPointHighlighted(point.id, highlight)
    ) {
      continue;
    }

    const selected = isPointHighlighted(point.id, highlight);
    const pointColor = selected
      ? '#f59e0b'
      : point.color || color;

    const dimmed = planes.some(plane =>
      signedPlaneDistance(plane, point.position) > EPS,
    );

    ctx.save();

    if (dimmed && !selected) {
      ctx.globalAlpha *= CUTAWAY_ALPHA;
    }

    if (selected) {
      ctx.beginPath();
      ctx.arc(screen.x, screen.y, 8.5, 0, TAU);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.23)';
      ctx.fill();

      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([]);
      ctx.stroke();
    }

    drawPointDot(
      ctx,
      screen,
      pointColor,
      point.isEdgePoint ? 4.2 : 3.5,
    );

    const dx = screen.x - center.x;
    const dy = screen.y - center.y;
    const magnitude = Math.hypot(dx, dy);

    const ux = magnitude > 1 ? dx / magnitude : 1;
    const uy = magnitude > 1 ? dy / magnitude : 0;

    const labelWidth = ctx.measureText(point.label).width + 6;
    const labelHeight = 22;

    const preferredX = ux < -0.25
      ? -labelWidth - 5
      : 8;

    const preferredY = uy < -0.25
      ? -15
      : uy > 0.25
        ? 15
        : -10;

    const offsets: [number, number][] = [
      [preferredX, preferredY],
      [9, -15],
      [9, 15],
      [-labelWidth - 7, -15],
      [-labelWidth - 7, 15],
      [-labelWidth / 2, -19],
      [-labelWidth / 2, 20],
    ];

    let labelX = screen.x + preferredX;
    let labelY = screen.y + preferredY;

    for (const [offsetX, offsetY] of offsets) {
      const x = screen.x + offsetX;
      const y = screen.y + offsetY;

      const collides = occupied.some(box =>
        x < box.x + box.width &&
        x + labelWidth > box.x &&
        y - labelHeight / 2 < box.y + box.height &&
        y + labelHeight / 2 > box.y,
      );

      if (!collides) {
        labelX = x;
        labelY = y;
        break;
      }
    }

    occupied.push({
      x: labelX,
      y: labelY - labelHeight / 2,
      width: labelWidth,
      height: labelHeight,
    });

    drawLabel(
      ctx,
      point.label,
      labelX,
      labelY,
      selected ? '#b45309' : '#172033',
    );

    ctx.restore();
  }

  ctx.restore();
}

// -----------------------------------------------------------------------------
// Main renderer
// -----------------------------------------------------------------------------

export function renderSolid3DObject(
  ctx: CanvasRenderingContext2D,
  item: Solid3DRenderItem,
  isDarkBg: boolean,
  highlightInfo?: Solid3DHighlightInfo,
): void {
  const data = 'preset' in item
    ? item
    : 'data' in item
      ? item.data
      : item.solid3d;

  const mesh = buildSolid3DMesh(data.preset);
  const points = resolvePoints(mesh, data);

  const color = item.color || (
    isDarkBg ? '#e2e8f0' : '#263449'
  );

  const width = Math.max(1.4, data.lineWidth ?? item.size ?? 2.5);

  const sections: ActiveSection[] = [];

  for (const spec of data.sections) {
    const result = computeSolid3DSection(data, spec, mesh);

    if (result) {
      sections.push({ spec, result });
    }
  }

  const cutawayPlanes = sections
    .filter(section => section.spec.cutawayTop)
    .map(section => section.result.plane);

  const visibility = computeEdgeVisibility(mesh, data);

  ctx.save();

  try {
    ctx.globalAlpha *= clamp(data.opacity ?? item.opacity ?? 1, 0.1, 1);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash([]);

    // 1. Subtle face and curved-surface shading.
    if (mesh.curvedKind) {
      drawCurvedShading(ctx, mesh, data, color);
    } else {
      drawPolyhedronFaces(
        ctx,
        mesh,
        data,
        color,
        cutawayPlanes,
      );
    }

    // 2. Hidden solid edges.
    if (mesh.curvedKind) {
      drawCurvedEdges(ctx, mesh, data, color, width, false);
    } else {
      drawPolyhedronEdges(
        ctx,
        mesh,
        data,
        visibility,
        false,
        color,
        width,
        cutawayPlanes,
      );
    }

    // 3. Internal construction geometry.
    drawExtraSegments(
      ctx,
      mesh,
      data,
      points,
      cutawayPlanes,
      width,
      true,
    );

    drawAltitude(
      ctx,
      mesh,
      data,
      color,
      width,
      cutawayPlanes,
    );

    drawAxes(ctx, mesh, data, isDarkBg);

    // 4. Analytic section fill, hidden borders and extensions.
    drawSectionFills(ctx, sections, data);

    drawSectionBorders(
      ctx,
      sections,
      data,
      false,
      width + 0.65,
    );

    drawAuxiliaryLines(ctx, sections, data);

    // 5. Visible solid edges and construction segments.
    if (mesh.curvedKind) {
      drawCurvedEdges(ctx, mesh, data, color, width, true);
    } else {
      drawPolyhedronEdges(
        ctx,
        mesh,
        data,
        visibility,
        true,
        color,
        width,
        cutawayPlanes,
      );
    }

    drawExtraSegments(
      ctx,
      mesh,
      data,
      points,
      cutawayPlanes,
      width,
      false,
    );

    // Keep visible section borders prominent at shared edges.
    drawSectionBorders(
      ctx,
      sections,
      data,
      true,
      width + 0.65,
    );

    // 6. Interaction feedback and named points.
    drawInteractionHighlights(
      ctx,
      mesh,
      data,
      highlightInfo,
    );

    drawNamedPoints(
      ctx,
      mesh,
      data,
      points,
      color,
      cutawayPlanes,
      highlightInfo,
    );
  } finally {
    ctx.restore();
  }
}

// -----------------------------------------------------------------------------
// Point-label allocation
// -----------------------------------------------------------------------------

export function nextSolid3DPointLabel(
  data: Solid3DObjectData,
): string {
  const mesh = buildSolid3DMesh(data.preset);
  const used = new Set(Object.keys(mesh.vertices));

  if (mesh.altitude?.footLabel) {
    used.add(mesh.altitude.footLabel);
  }

  for (const point of data.edgePoints) {
    used.add(point.label);
  }

  const preferred = [
    'M', 'N', 'P', 'Q',
    'E', 'F', 'I', 'J', 'K', 'H',
    'G', 'L', 'R', 'T', 'U', 'V',
    'W', 'X', 'Y', 'Z',
    'A', 'B', 'C', 'D',
  ];

  for (const label of preferred) {
    if (!used.has(label)) return label;
  }

  for (let index = 1; ; index++) {
    for (const prefix of preferred) {
      const label = `${prefix}${index}`;

      if (!used.has(label)) return label;
    }
  }
}

// -----------------------------------------------------------------------------
// Screen-space mathematics
// -----------------------------------------------------------------------------

function pointSegmentDistance2D(
  x: number,
  y: number,
  a: Point2D,
  b: Point2D,
): {
  distance: number;
  t: number;
  x: number;
  y: number;
} {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const squaredLength = dx * dx + dy * dy;

  const t = squaredLength > EPS
    ? clamp(
        ((x - a.x) * dx + (y - a.y) * dy) / squaredLength,
        0,
        1,
      )
    : 0;

  const px = a.x + dx * t;
  const py = a.y + dy * t;

  return {
    distance: Math.hypot(x - px, y - py),
    t,
    x: px,
    y: py,
  };
}

function pointInPolygon2D(
  x: number,
  y: number,
  polygon: readonly Point2D[],
  boundaryTolerance = 1,
): boolean {
  if (polygon.length < 3) return false;

  let inside = false;

  for (
    let i = 0, j = polygon.length - 1;
    i < polygon.length;
    j = i++
  ) {
    const a = polygon[j];
    const b = polygon[i];

    if (
      pointSegmentDistance2D(x, y, a, b).distance <=
      boundaryTolerance
    ) {
      return true;
    }

    const crosses = (a.y > y) !== (b.y > y);

    if (
      crosses &&
      x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }

  return inside;
}

function screenRay(
  data: Solid3DObjectData,
  x: number,
  y: number,
): {
  origin: Vec3;
  direction: Vec3;
} {
  const safeScale = Math.max(EPS, data.scale);

  const cameraPlanePoint = v(
    (x - data.cx) / safeScale,
    0,
    -(y - data.cy) / safeScale,
  );

  const cameraOrigin = v(0, CAMERA_DIST, 0);

  return {
    origin: rotateFromCamera(cameraOrigin, data),
    direction: normalize(
      rotateFromCamera(
        sub(cameraPlanePoint, cameraOrigin),
        data,
      ),
    ),
  };
}

function rayPlaneDistance(
  origin: Vec3,
  direction: Vec3,
  plane: Solid3DPlane,
): number | null {
  const denominator = dot(plane.normal, direction);

  if (Math.abs(denominator) <= EPS) return null;

  const t = (plane.d - dot(plane.normal, origin)) / denominator;

  return t >= 0 ? t : null;
}

// -----------------------------------------------------------------------------
// Hit-testing: named points
// -----------------------------------------------------------------------------

export function hitTestSolid3DPoint(
  data: Solid3DObjectData,
  x: number,
  y: number,
  radius = 13,
): Solid3DPointHit | null {
  const mesh = buildSolid3DMesh(data.preset);
  const points = resolvePoints(mesh, data);

  let best: Solid3DPointHit | null = null;
  let bestDistance = radius;
  let bestDepth = -Infinity;

  for (const point of points.values()) {
    const auxiliaryFoot = Boolean(
      mesh.altitude?.footLabel === point.id &&
      !mesh.vertices[point.id],
    );

    if (
      auxiliaryFoot &&
      !data.showAltitude &&
      !(
        data.showOxyz &&
        samePoint(point.position, mesh.oxyzOrigin.origin)
      )
    ) {
      continue;
    }

    const screen = project3D(point.position, data);
    const d = Math.hypot(x - screen.x, y - screen.y);

    if (d > radius) continue;

    const closer = d < bestDistance - EPS;
    const tied = Math.abs(d - bestDistance) <= EPS;

    if (!best || closer || (tied && screen.depth > bestDepth)) {
      best = {
        id: point.id,
        label: point.label,
        isEdgePoint: point.isEdgePoint,
        screenX: screen.x,
        screenY: screen.y,
      };

      bestDistance = d;
      bestDepth = screen.depth;
    }
  }

  return best;
}

// -----------------------------------------------------------------------------
// Hit-testing: mesh edges
// -----------------------------------------------------------------------------

export function hitTestSolid3DEdge(
  data: Solid3DObjectData,
  x: number,
  y: number,
  radius = 11,
): Solid3DEdgeHit | null {
  const mesh = buildSolid3DMesh(data.preset);
  const visibility = computeEdgeVisibility(mesh, data);

  let best: Solid3DEdgeHit | null = null;
  let bestDistance = radius;
  let bestDepth = -Infinity;
  let bestVisible = false;

  for (const edge of visibility) {
    const a = mesh.vertices[edge.edgeA];
    const b = mesh.vertices[edge.edgeB];

    const pa = project3D(a, data);
    const pb = project3D(b, data);

    if (Math.hypot(pb.x - pa.x, pb.y - pa.y) <= EPS) {
      continue;
    }

    const nearest = pointSegmentDistance2D(x, y, pa, pb);

    if (nearest.distance > radius) continue;

    // Convert screen-space interpolation to the exact world-space
    // edge parameter under perspective projection.
    const s = nearest.t;
    const wa = perspectiveDenominator(pa.depth);
    const wb = perspectiveDenominator(pb.depth);

    const denominator = (1 - s) * wb + s * wa;

    const t = clamp(
      denominator > EPS ? s * wa / denominator : s,
      0,
      1,
    );

    const exactScreen = project3D(lerp(a, b, t), data);

    const closer = nearest.distance < bestDistance - EPS;

    const tied = Math.abs(
      nearest.distance - bestDistance,
    ) <= EPS;

    const preferredTie = tied && (
      (edge.visible && !bestVisible) ||
      (
        edge.visible === bestVisible &&
        exactScreen.depth > bestDepth
      )
    );

    if (!best || closer || preferredTie) {
      best = {
        edgeA: edge.edgeA,
        edgeB: edge.edgeB,
        t,
        screenX: exactScreen.x,
        screenY: exactScreen.y,
      };

      bestDistance = nearest.distance;
      bestDepth = exactScreen.depth;
      bestVisible = edge.visible;
    }
  }

  return best;
}

// -----------------------------------------------------------------------------
// Hit-testing: front-facing faces
// -----------------------------------------------------------------------------

export function hitTestSolid3DFace(
  data: Solid3DObjectData,
  x: number,
  y: number,
): Solid3DFaceHit | null {
  const mesh = buildSolid3DMesh(data.preset);

  if (mesh.curvedKind) return null;

  const ray = screenRay(data, x, y);

  let best: Solid3DFaceHit | null = null;
  let bestDistance = Infinity;

  for (let faceIndex = 0; faceIndex < mesh.faces.length; faceIndex++) {
    if (!isFaceVisible(mesh, faceIndex, data)) continue;

    const polygon = facePoints(mesh, faceIndex);
    const projected = polygon.map(point => project3D(point, data));

    if (!pointInPolygon2D(x, y, projected)) continue;

    const plane = facePlane(mesh, faceIndex);

    if (!plane) continue;

    const t = rayPlaneDistance(
      ray.origin,
      ray.direction,
      plane,
    );

    if (t === null || t >= bestDistance) continue;

    const intersection = add(ray.origin, mul(ray.direction, t));

    if (!pointInsidePolyhedron(mesh, intersection)) {
      // Retain the small screen-space boundary tolerance.
      const nearBoundary = projected.some((point, index) =>
        pointSegmentDistance2D(
          x,
          y,
          point,
          projected[(index + 1) % projected.length],
        ).distance <= 1,
      );

      if (!nearBoundary) continue;
    }

    bestDistance = t;

    best = {
      faceIndex,
      label: `(${mesh.faces[faceIndex].join('')})`,
    };
  }

  return best;
}

// -----------------------------------------------------------------------------
// Hit-testing: complete solid body
// -----------------------------------------------------------------------------

export function hitTestSolid3DBody(
  data: Solid3DObjectData,
  x: number,
  y: number,
): boolean {
  const mesh = buildSolid3DMesh(data.preset);

  if (mesh.curvedKind) {
    return pointInPolygon2D(
      x,
      y,
      curvedSilhouette(mesh, data),
    );
  }

  // The perspective projection of a convex polyhedron is convex.
  const silhouette = convexHull2D(
    Object.values(mesh.vertices).map(point =>
      project3D(point, data),
    ),
  );

  return pointInPolygon2D(x, y, silhouette);
}

export function getSolid3DBounds(data: Solid3DObjectData): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const mesh = buildSolid3DMesh(data.preset);
  const pts: Point2D[] = mesh.curvedKind
    ? curvedSilhouette(mesh, data)
    : Object.values(mesh.vertices).map((pt) => project3D(pt, data));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const pt of pts) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  if (!Number.isFinite(minX)) {
    const r = Math.max(80, data.scale * 1.4);
    return { x: data.cx - r, y: data.cy - r, width: r * 2, height: r * 2 };
  }

  const pad = 26;
  return {
    x: minX - pad,
    y: minY - pad,
    width: Math.max(64, maxX - minX + pad * 2),
    height: Math.max(64, maxY - minY + pad * 2),
  };
}

export interface Solid3DExtraSegmentHit {
  segmentId: string;
  fromScreen: Point2D;
  toScreen: Point2D;
}

export function hitTestSolid3DExtraSegment(
  data: Solid3DObjectData,
  x: number,
  y: number,
  radius = 14,
): Solid3DExtraSegmentHit | null {
  if (!data.extraSegments.length) return null;
  const mesh = buildSolid3DMesh(data.preset);
  const points = resolvePoints(mesh, data);
  let best: (Solid3DExtraSegmentHit & { dist: number }) | null = null;

  for (const seg of data.extraSegments) {
    const a = points.get(seg.fromId)?.position;
    const b = points.get(seg.toId)?.position;
    if (!a || !b) continue;
    const pa = project3D(a, data);
    const pb = project3D(b, data);
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-6) continue;
    const t = clamp(((x - pa.x) * dx + (y - pa.y) * dy) / lenSq, 0, 1);
    const dist = Math.hypot(x - (pa.x + dx * t), y - (pa.y + dy * t));
    if (dist <= radius && (!best || dist < best.dist)) {
      best = {
        segmentId: seg.id,
        fromScreen: { x: pa.x, y: pa.y },
        toScreen: { x: pb.x, y: pb.y },
        dist,
      };
    }
  }

  return best
    ? {
        segmentId: best.segmentId,
        fromScreen: best.fromScreen,
        toScreen: best.toScreen,
      }
    : null;
}

/**
 * Projects the exact current 3D view of a polyhedron solid (all vertices with custom labels,
 * all visible/hidden edges with current solid/dashed state & per-edge overrides, all edgePoints
 * as native 2D point-on-object items, and all extraSegments) into independent 2D geometry objects!
 */
export function explodeSolid3DTo2D(
  solid: Extract<import('./types').GeometryObjectItem, { kind: 'solid-3d' }>,
): import('./types').GeometryObjectItem[] {
  const data = solid.data;
  const mesh = buildSolid3DMesh(data.preset);
  const visibility = computeEdgeVisibility(mesh, data);
  const baseColor = solid.color || '#2563eb';
  const baseWidth = data.lineWidth ?? 2.5;
  const lineStyle = data.lineStyle ?? 'auto';

  const out: import('./types').GeometryObjectItem[] = [];
  const vertexTo2DId = new Map<string, string>();
  const edgeKeyTo2DSegId = new Map<string, { segId: string; reversed: boolean }>();

  // 1. Project every mesh vertex into an independent 2D point-free
  for (const [vKey, vPos] of Object.entries(mesh.vertices)) {
    const p2 = project3D(vPos, data);
    const id = crypto.randomUUID();
    vertexTo2DId.set(vKey, id);
    out.push({
      id,
      kind: 'point-free',
      label: data.vertexLabels?.[vKey]?.trim() || vKey,
      color: baseColor,
      x: p2.x,
      y: p2.y,
    });
  }

  // 2. Project every non-hidden polyhedron edge into an independent 2D segment
  for (const edge of visibility) {
    const eKey = solid3DEdgeKey(edge.edgeA, edge.edgeB);
    const ov = data.edgeOverrides?.[eKey];
    if (ov?.hidden) continue;
    const aId = vertexTo2DId.get(edge.edgeA);
    const bId = vertexTo2DId.get(edge.edgeB);
    if (!aId || !bId) continue;

    const effStyle = ov?.style ?? lineStyle;
    const dashed =
      effStyle === 'solid'
        ? false
        : effStyle === 'dashed'
          ? true
          : !edge.visible;

    const segId = crypto.randomUUID();
    edgeKeyTo2DSegId.set(`${edge.edgeA}|${edge.edgeB}`, { segId, reversed: false });
    edgeKeyTo2DSegId.set(`${edge.edgeB}|${edge.edgeA}`, { segId, reversed: true });
    out.push({
      id: segId,
      kind: 'segment',
      color: ov?.color ?? baseColor,
      aId,
      bId,
      dashed,
      lineWidth: ov?.lineWidth ?? baseWidth,
    } as import('./types').GeometryObjectItem);
  }

  // 3. Convert every 3D edgePoint into a native 2D point-on-object locked to its 2D edge!
  const edgePointTo2DId = new Map<string, string>();
  for (const ep of data.edgePoints) {
    const hostInfo = edgeKeyTo2DSegId.get(`${ep.edgeA}|${ep.edgeB}`);
    const id = crypto.randomUUID();
    edgePointTo2DId.set(ep.id, id);
    if (hostInfo) {
      out.push({
        id,
        kind: 'point-on-object',
        label: ep.label,
        color: ep.color || '#059669',
        hostId: hostInfo.segId,
        param: hostInfo.reversed ? 1 - ep.t : ep.t,
      });
    } else {
      const va = mesh.vertices[ep.edgeA];
      const vb = mesh.vertices[ep.edgeB];
      if (va && vb) {
        const p2 = project3D(
          {
            x: va.x + (vb.x - va.x) * ep.t,
            y: va.y + (vb.y - va.y) * ep.t,
            z: va.z + (vb.z - va.z) * ep.t,
          },
          data,
        );
        out.push({
          id,
          kind: 'point-free',
          label: ep.label,
          color: ep.color || '#059669',
          x: p2.x,
          y: p2.y,
        });
      }
    }
  }

  // 4. Convert every extra 3D segment into an independent 2D segment!
  const points3D = resolvePoints(mesh, data);
  for (const seg of data.extraSegments) {
    const aId = vertexTo2DId.get(seg.fromId) ?? edgePointTo2DId.get(seg.fromId);
    const bId = vertexTo2DId.get(seg.toId) ?? edgePointTo2DId.get(seg.toId);
    if (!aId || !bId) continue;
    const pa = points3D.get(seg.fromId)?.position;
    const pb = points3D.get(seg.toId)?.position;
    const dashed =
      seg.style === 'dashed' ||
      (seg.style === 'auto' &&
        Boolean(pa && pb && !segmentIsVisibleOnSurface(mesh, data, pa, pb)));
    out.push({
      id: crypto.randomUUID(),
      kind: 'segment',
      color: seg.color,
      aId,
      bId,
      dashed,
      lineWidth: seg.lineWidth ?? baseWidth,
    } as import('./types').GeometryObjectItem);
  }

  return out;
}