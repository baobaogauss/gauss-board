/**
 * Gauss Board — Core Types & Plugin Contract (Single Source of Truth)
 * Logical board coordinate system: 1920 x 1080 (aspect-fitted on every window).
 */

export const BOARD_WIDTH = 1920;
export const BOARD_HEIGHT = 1080;
/** Logical pixels per 1 cm on visual ruler/set-square/compass */
export const PX_PER_CM = 40;

import type { CasioMirrorState } from './casio/types';
import type { TutorVisualSyncState } from './tutor/types';

export type WindowRole = 'teacher' | 'student';
export interface TtsStatusInfo {
  available: boolean;
  ready: boolean;
  python: string | null;
  voices: string[];
  error?: string;
}
export type TvMode = 'clean' | 'interactive';
export type PageBackground =
  | 'white'
  | 'chalkboard'
  | 'grid'
  | 'dots'
  | 'dark-grid'
  | 'green-grid'
  | 'navy-grid'
  | 'cream-grid'
  | 'mint-grid'
  | 'sky-grid';
export type ToolGroup = 'draw' | 'geometry' | 'instrument' | 'media' | 'utility';

export interface ViewportState {
  /** World pan offset in logical board px (shift of world origin relative to default centered frame) */
  panX: number;
  panY: number;
  /** Zoom multiplier: 1 = 100%, range [0.25, 4.0] */
  zoom: number;
  /** Teacher canvas aspect ratio (width / height) synced to TV so 100% of Teacher edges stay visible on TV */
  teacherAspect?: number;
}

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4.0;
export const DEFAULT_VIEWPORT: ViewportState = {
  panX: 0,
  panY: 0,
  zoom: 1,
};

export function isDarkBackground(bg: PageBackground): boolean {
  return (
    bg === 'chalkboard' ||
    bg === 'dark-grid' ||
    bg === 'green-grid' ||
    bg === 'navy-grid'
  );
}

export function getBackgroundBaseColor(bg: PageBackground): string {
  switch (bg) {
    case 'dark-grid':
      return '#16181c';
    case 'green-grid':
      return '#1b4332';
    case 'chalkboard':
      return '#183a2c';
    case 'navy-grid':
      return '#17253d';
    case 'cream-grid':
      return '#faf6ed';
    case 'mint-grid':
      return '#eef7f2';
    case 'sky-grid':
      return '#eff6ff';
    default:
      return '#ffffff';
  }
}

export interface InkPoint {
  /** Logical board X in [0, BOARD_WIDTH] */
  x: number;
  /** Logical board Y in [0, BOARD_HEIGHT] */
  y: number;
  /** Pen pressure in [0, 1]; default 0.5 for mouse */
  pressure: number;
  /** Timestamp in ms (performance.now()) */
  t: number;
}

export type StrokeKind = 'calligraphy' | 'highlighter' | 'shape-line' | 'shape-circle';
export type PenStyle = 'ballpoint' | 'monoline' | 'fountain';
export type PenCursorStyle = 'arrow' | 'hand-pen' | 'pen-nib';

export interface StrokeItem {
  id: string;
  kind: StrokeKind;
  /** Pen tip profile (Phase 3.5 Ink Engine Pro); defaults to 'fountain' for legacy strokes */
  penStyle?: PenStyle;
  color: string;
  /** Base stroke width in logical px */
  size: number;
  opacity: number;
  /** Smoothing factor 0..1 used when creating this stroke */
  smoothing: number;
  /** Optional dashed stroke style */
  dashed?: boolean;
  points: InkPoint[];
  /** Optional fitted shape payload when Hold-to-Shape or Compass/Ruler triggers */
  shape?:
    | { type: 'line'; x1: number; y1: number; x2: number; y2: number }
    | { type: 'circle'; cx: number; cy: number; r: number };
}

export type PdfGapPattern = 'lined' | 'grid' | 'dots' | 'blank';

export interface PdfAnswerGap {
  id: string;
  /** Normalized vertical cut position in source image [0.02..0.98] */
  cutRatio: number;
  /** Extra vertical answer space height in logical board px (>= 0) */
  height: number;
  /** Notebook ruling style inside this gap (default 'lined') */
  pattern?: PdfGapPattern;
  /** Spacing between horizontal notebook lines / grid cells in logical px (default 36) */
  lineSpacing?: number;
  /** Optional detected question label (e.g. "Câu 1", "Bài 2") */
  label?: string;
}

export interface PdfDetectedCut {
  cutRatio: number;
  label?: string;
  confidence: 'high' | 'medium';
}

export interface BoardImagePdfMeta {
  isPdfPage: true;
  /** Un-expanded base height of the PDF page in logical px; item.height === baseHeight + sum(gaps.height) */
  baseHeight: number;
  /** Placement used when imported */
  placement?: PdfImportPlacement;
  /** Safe horizontal whitespace cut ratios [0..1] detected on import (for magnetic snap) */
  whitespaceBands?: number[];
  /** Auto-detected question boundary cuts [0..1] */
  detectedCuts?: PdfDetectedCut[];
  /** Default ruling pattern for new gaps on this page */
  defaultGapPattern?: PdfGapPattern;
}

export interface BoardImageItem {
  id: string;
  src: string; // data URL (image/png, image/jpeg, etc.)
  x: number;
  y: number;
  width: number;
  /** Total visible height in logical px (for PDF pages with gaps: baseHeight + sum(gaps.height)) */
  height: number;
  opacity?: number;
  /** Optional PDF exam page metadata for non-destructive question stretching */
  pdfMeta?: BoardImagePdfMeta;
  /** Optional sorted list of vertical answer-space gaps inserted into this PDF page */
  gaps?: PdfAnswerGap[];
}

// -----------------------------------------------------------------------------
// Phase 2: Dynamic Geometry Engine (GeoGebra-style)
// -----------------------------------------------------------------------------

export type GeometryToolMode =
  | 'move'
  | 'point'
  | 'point-on-object'
  | 'segment'
  | 'segment-fixed'
  | 'ray'
  | 'vector'
  | 'line'
  | 'midpoint'
  | 'perpendicular'
  | 'parallel'
  | 'perp-bisector'
  | 'sym-point'
  | 'sym-line'
  | 'circle'
  | 'circle-radius'
  | 'circumcircle'
  | 'incircle'
  | 'tangent'
  | 'intersection'
  | 'regular-polygon'
  | 'polygon'
  | 'angle-fixed'
  | 'angle-bisector'
  | 'angle-measure'
  | 'measure-length'
  | 'toggle-dashed'
  | 'toggle-hidden'
  | 'trace-locus'
  | 'rename'
  | 'axes-graph';

export type GraphRiemannMethod = 'left' | 'mid' | 'right' | 'trapezoid';
export type GraphTransformOp = 'absY' | 'absX' | 'translate';

export type GraphLessonMode =
  | {
      kind: 'points';
      startCount: number;
      endCount: number;
    }
  | {
      kind: 'tracer';
      startX: number;
      endX: number;
      showTangent: boolean;
      syncBbt: boolean;
    }
  | {
      kind: 'integral';
      a: number;
      b: number;
      n: number;
      method: GraphRiemannMethod;
    }
  | {
      kind: 'transform';
      op: GraphTransformOp;
      shiftA?: number;
      shiftB?: number;
    };

export interface GraphLessonConfig {
  functionId: string;
  variationTableId?: string;
  mode: GraphLessonMode;
}

export interface GraphPlaybackState {
  pageId: string;
  graphId: string;
  sequence: number;
  /**
   * 'points-step': discrete point reveal 0..stepCount (value = revealed count, fractional for ray animation)
   * 'points-density': continuous convergence 0..1 (maps 5 -> 15 -> 40 -> 150 -> continuous curve)
   * 'trace': x-coordinate of moving point M(x, f(x))
   * 'integral-n': rectangle count n (4..120)
   * 'morph': transformation progress t in [0..1]
   */
  phase: 'points-step' | 'points-density' | 'trace' | 'integral-n' | 'morph';
  value: number;
  minVal: number;
  maxVal: number;
  /** Units per second when playing (0 when paused) */
  rate: number;
  anchorMs: number;
  playing: boolean;
  loop: 'none' | 'wrap' | 'bounce';
}

export interface GraphFunctionSpec {
  id: string;
  expr: string;
  color: string;
}

export type InequalityOp = '<=' | '<' | '>=' | '>';

export interface LinearInequalitySpec {
  id: string;
  /** ax + by (op) c */
  a: number;
  b: number;
  op: InequalityOp;
  c: number;
  raw: string;
  color: string;
}

export interface NumberLineRootSpec {
  value: number;
  label: string;
  included: boolean;
  undefinedPoint?: boolean;
}

export interface NumberLineIntervalSpec {
  sign: '+' | '-';
  satisfied: boolean;
}

// -----------------------------------------------------------------------------
// Phase 3D: Solid Geometry & Analytic Cross-Section (Toán 11–12)
// -----------------------------------------------------------------------------

export type Solid3DPresetKind =
  | 'tetrahedron'
  | 'pyramid-sa'
  | 'pyramid-regular'
  | 'prism-tri'
  | 'prism-oblique'
  | 'box'
  | 'cube'
  | 'cone'
  | 'cylinder'
  | 'sphere';

export type Solid3DToolMode =
  | 'orbit'
  | 'move'
  | 'add-point'
  | 'connect'
  | 'rename'
  | 'section-3pts'
  | 'section-par-face'
  | 'section-par-edge';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Solid3DEdgePoint {
  id: string;
  label: string;
  edgeA: string;
  edgeB: string;
  /** Ratio in [0, 1] from edgeA to edgeB */
  t: number;
  color: string;
}

export interface Solid3DSegment {
  id: string;
  fromId: string;
  toId: string;
  color: string;
  style: 'auto' | 'dashed' | 'solid';
  lineWidth?: number;
}

export interface Solid3DSectionSpec {
  id: string;
  mode: 'three-points' | 'point-parallel-face' | 'two-points-parallel-edge';
  pointIds: string[];
  refFaceIndex?: number;
  refEdge?: [string, string];
  color: string;
  fillOpacity: number;
  showAuxLines: boolean;
  cutawayTop: boolean;
}

export interface Solid3DObjectData {
  preset: Solid3DPresetKind;
  cx: number;
  cy: number;
  scale: number;
  yaw: number;
  pitch: number;
  /** Optional unit quaternion for gimbal-free 360° GeoGebra-style rotation (falls back to yaw/pitch for legacy files) */
  orientation?: Quaternion;
  /** Optional edge stroke width (default 2.5) */
  lineWidth?: number;
  /** Optional overall opacity 0.15..1 (default 1) */
  opacity?: number;
  /** Optional face shading opacity 0..0.85 (default 0.18) */
  fillOpacity?: number;
  /** Optional edge style override: 'auto' (hidden edges dashed), 'solid', or 'dashed' */
  lineStyle?: 'auto' | 'solid' | 'dashed';
  showOxyz: boolean;
  showAltitude: boolean;
  /** Optional custom display labels overriding default mesh vertex names (e.g. { S: 'P', A: 'M' }) */
  vertexLabels?: Record<string, string>;
  /** Optional per-edge style/visibility overrides keyed by canonical sorted "A|B" pair */
  edgeOverrides?: Record<
    string,
    {
      color?: string;
      style?: 'auto' | 'solid' | 'dashed';
      lineWidth?: number;
      hidden?: boolean;
    }
  >;
  edgePoints: Solid3DEdgePoint[];
  extraSegments: Solid3DSegment[];
  sections: Solid3DSectionSpec[];
}

export type GeometryObjectItem = (
  | {
      id: string;
      kind: 'point-free';
      label: string;
      color: string;
      x: number;
      y: number;
      traceEnabled?: boolean;
      traceColor?: string;
    }
  | {
      id: string;
      kind: 'point-on-object';
      label: string;
      color: string;
      hostId: string;
      /** t in [0,1] for segment, signed offset for line, angle in rad for circle */
      param: number;
      traceEnabled?: boolean;
      traceColor?: string;
    }
  | {
      id: string;
      kind: 'point-midpoint';
      label: string;
      color: string;
      aId: string;
      bId: string;
      showTicks?: boolean;
      traceEnabled?: boolean;
      traceColor?: string;
    }
  | {
      id: string;
      kind: 'point-sym-point';
      label: string;
      color: string;
      sourceId: string;
      centerId: string;
      traceEnabled?: boolean;
      traceColor?: string;
    }
  | {
      id: string;
      kind: 'point-sym-line';
      label: string;
      color: string;
      sourceId: string;
      axisId: string;
      traceEnabled?: boolean;
      traceColor?: string;
    }
  | {
      id: string;
      kind: 'point-intersection';
      label: string;
      color: string;
      objAId: string;
      objBId: string;
      index: 0 | 1;
      traceEnabled?: boolean;
      traceColor?: string;
    }
  | {
      id: string;
      kind: 'segment';
      color: string;
      aId: string;
      bId: string;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'line';
      color: string;
      aId: string;
      bId: string;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'perpendicular';
      color: string;
      throughId: string;
      refLineId: string;
      showRightAngle?: boolean;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'parallel';
      color: string;
      throughId: string;
      refLineId: string;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'perp-bisector';
      color: string;
      aId: string;
      bId: string;
      showRightAngle?: boolean;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'angle-bisector';
      color: string;
      aId: string;
      vertexId: string;
      cId: string;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'angle-measure';
      color: string;
      aId: string;
      vertexId: string;
      cId: string;
    }
  | {
      id: string;
      kind: 'measure-length';
      color: string;
      aId: string;
      bId: string;
    }
  | {
      id: string;
      kind: 'circle';
      color: string;
      centerId: string;
      throughId: string;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'circumcircle';
      color: string;
      aId: string;
      bId: string;
      cId: string;
      showCenter?: boolean;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'point-rotated';
      label: string;
      color: string;
      sourceId: string;
      centerId: string;
      angleDeg: number;
      clockwise?: boolean;
      traceEnabled?: boolean;
    }
  | {
      id: string;
      kind: 'ray';
      color: string;
      originId: string;
      throughId: string;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'vector';
      color: string;
      aId: string;
      bId: string;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'circle-radius';
      color: string;
      centerId: string;
      radiusCm: number;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'incircle';
      color: string;
      aId: string;
      bId: string;
      cId: string;
      showCenter?: boolean;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'tangent';
      color: string;
      pointId: string;
      circleId: string;
      branch: 0 | 1;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'polygon';
      color: string;
      vertexIds: string[];
      fillOpacity?: number;
      dashed?: boolean;
    }
  | {
      id: string;
      kind: 'regular-polygon';
      color: string;
      aId: string;
      bId: string;
      sides: number;
      fillOpacity?: number;
    }
  | {
      id: string;
      kind: 'axes-graph';
      color: string;
      originX: number;
      originY: number;
      unitPx: number;
      /** Optional independent vertical scale (Shift-resize); defaults to unitPx */
      unitPxY?: number;
      xMin: number;
      xMax: number;
      yMin: number;
      yMax: number;
      functions: GraphFunctionSpec[];
      paramM?: number;
      showIntersections?: boolean;
      /** Optional pedagogical interactive demonstration config (Points, Tangent/BBT, Integral, Transform) */
      lesson?: GraphLessonConfig;
    }
  | {
      id: string;
      kind: 'inequality-system';
      color: string;
      originX: number;
      originY: number;
      unitPx: number;
      /** Optional independent vertical scale (Shift-resize); defaults to unitPx */
      unitPxY?: number;
      xMin: number;
      xMax: number;
      yMin: number;
      yMax: number;
      inequalities: LinearInequalitySpec[];
      shadeExcluded: boolean;
      showVertices: boolean;
    }
  | {
      id: string;
      kind: 'number-line';
      color: string;
      x: number;
      y: number;
      width: number;
      height?: number;
      expr: string;
      title?: string;
      roots: NumberLineRootSpec[];
      intervals: NumberLineIntervalSpec[];
    }
  | {
      id: string;
      kind: 'variation-table';
      color: string;
      x: number;
      y: number;
      width: number;
      height: number;
      expr: string;
      paramM?: number;
      title?: string;
      analysisWindow?: { min: number; max: number };
    }
  | {
      id: string;
      kind: 'solid-3d';
      color: string;
      data: Solid3DObjectData;
    }
) & {
  /** When true, object stays mathematically active in DAG (dependent intersections stay intact!) but is hidden from view */
  hidden?: boolean;
  opacity?: number;
  lineWidth?: number;
};

// -----------------------------------------------------------------------------
// Phase 2: Visual Math Instruments (Ruler, Set Square, Protractor, Compass)
// -----------------------------------------------------------------------------

export interface RulerInstrument {
  visible: boolean;
  /** Top-left origin of the ruler's measuring edge */
  x: number;
  y: number;
  /** Rotation in radians */
  angle: number;
  /** Length in logical px (e.g., 640 = 16 cm) */
  length: number;
}

export interface SetSquareInstrument {
  visible: boolean;
  /** Right-angle vertex */
  x: number;
  y: number;
  /** Rotation in radians */
  angle: number;
  /** Horizontal leg length in logical px */
  legA: number;
  /** Vertical leg length in logical px */
  legB: number;
}

export interface ProtractorInstrument {
  visible: boolean;
  /** Center of baseline */
  x: number;
  y: number;
  /** Rotation in radians */
  angle: number;
  /** Radius in logical px */
  radius: number;
}

export interface CompassInstrument {
  visible: boolean;
  /** Needle center */
  cx: number;
  cy: number;
  /** Radius in logical px */
  radius: number;
  /** Current arm angle in radians */
  angle: number;
}

export interface MathInstrumentsState {
  ruler: RulerInstrument;
  setSquare: SetSquareInstrument;
  protractor: ProtractorInstrument;
  compass: CompassInstrument;
}

/** Phase 3: LaTeX (KaTeX) formula node on the 1920x1080 logical board */
export type LatexBgMode = 'none' | 'soft';

export interface LatexItem {
  id: string;
  tex: string;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  /** Rendered logical width in 1920x1080 px (computed & cached) */
  width?: number;
  /** Rendered logical height in 1920x1080 px (computed & cached) */
  height?: number;
  /** Optional subtle card background: 'none' | 'soft' */
  bgMode?: LatexBgMode;
  /** Optional text presentation style ('latex' standard KaTeX vs 'handwriting' chalkboard script) */
  renderStyle?: 'latex' | 'handwriting';
  /** Optional tag linking a LaTeX node to an active Lesson Tutor step (so stepping replaces cleanly) */
  tutorTag?: string;
  /** Editable plain-text source for Word/PowerPoint-style width reflow (e.g., Problem Statement) */
  rawSourceText?: string;
  /** Outer logical box width (px) when reflowing text via West/East side handles */
  boxWidth?: number;
}

export interface BoardPage {
  id: string;
  background: PageBackground;
  strokes: StrokeItem[];
  images: BoardImageItem[];
  geometryObjects: GeometryObjectItem[];
  latexNodes: LatexItem[];
}

export interface BoardDocument {
  version: number;
  activePageIndex: number;
  pages: BoardPage[];
}

export interface ToolSettings {
  activeToolId: string;
  penColor: string;
  penSize: number;
  /** Pen nib profile: 'ballpoint' (Whiteboard-style), 'monoline' (100% uniform), 'fountain' (calligraphy) */
  penStyle: PenStyle;
  /** Pen visual cursor: 'arrow' (OS arrow), 'hand-pen' (compact hand holding pen), 'pen-nib' (mini nib) */
  penCursor?: PenCursorStyle;
  /** Draw dashed strokes with Pen tool */
  penDashed?: boolean;
  /** Select tool drag mode: 'rect' (Marquee box) or 'lasso' (Freehand enclosure) */
  selectMode?: 'rect' | 'lasso';
  /** 0 = raw, 0.5 = balanced, 1.0 = maximum calligraphy smoothing */
  smoothing: number;
  holdToShape: boolean;
  highlighterColor: string;
  highlighterSize: number;
  eraserRadius: number;
  showTeacherLaserOnCleanTv: boolean;
  // Phase 2: Geometry & Instruments
  geoMode: GeometryToolMode;
  geoColor: string;
  regularPolygonSides: number;
  geoFixedAngleDeg: number;
  geoFixedAngleClockwise: boolean;
  geoFixedLengthCm: number;
  geoFixedRadiusCm: number;
  /** When true (Teacher only), hidden geometry objects appear as faint ghosts so they can be unhidden */
  showHiddenGeometry?: boolean;
  graphExpr: string;
  snapToInstruments: boolean;
  // Phase 3D: Solid Geometry & Cross-Section
  solid3dMode: Solid3DToolMode;
  solid3dRatio: number | 'free';
  solid3dSectionColor: string;
  // Phase 2.5: Locus animation & clear counter
  locusClearEpoch: number;
  locusAnimating: boolean;
}

export interface StudentToolbarRect {
  /** Normalized [0..1] coordinates relative to the canvas client box */
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LiveCursorState {
  visible: boolean;
  x: number;
  y: number;
  source: WindowRole;
  toolId: string;
  color: string;
  size: number;
  isDown: boolean;
}

export interface TvDisplayState {
  isOpen: boolean;
  mode: TvMode;
  frozen: boolean;
  /** Optional Teacher-controlled permission for Student 2D/3D/Casio tools during F9 (default false) */
  studentMathEnabled?: boolean;
  monitorCount: number;
  targetDisplayLabel: string;
}

export interface BoardSnapshotPayload {
  document: BoardDocument;
  toolSettings: ToolSettings;
  tvState: TvDisplayState;
  instruments: MathInstrumentsState;
  viewport?: ViewportState;
  casioMirror?: CasioMirrorState;
}

export interface SelectionRef {
  collection: 'images' | 'geometryObjects' | 'latexNodes';
  id: string;
}

export type Solid3DSubTarget =
  | { solidId: string; kind: 'vertex'; vertexKey: string }
  | { solidId: string; kind: 'edge-point'; pointId: string }
  | { solidId: string; kind: 'edge'; edgeA: string; edgeB: string }
  | { solidId: string; kind: 'segment'; segmentId: string };

export interface MultiSelection {
  strokeIds: string[];
  imageIds: string[];
  latexIds: string[];
  geoIds: string[];
  /** Optional granular 3D sub-object selection (vertex / edge-point / edge / extra-segment) */
  solidSubTarget?: Solid3DSubTarget | null;
}

export const EMPTY_MULTI_SELECTION: MultiSelection = {
  strokeIds: [],
  imageIds: [],
  latexIds: [],
  geoIds: [],
  solidSubTarget: null,
};

export interface BoardEditPatch {
  strokes?: StrokeItem[];
  images?: BoardImageItem[];
  geometryObjects?: GeometryObjectItem[];
  latexNodes?: LatexItem[];
}

export interface BoardPluginContext {
  role: WindowRole;
  getPage: () => BoardPage;
  getToolSettings: () => ToolSettings;
  getInstruments: () => MathInstrumentsState;
  updateToolSettings: (patch: Partial<ToolSettings>) => void;
  updateInstruments: (patch: Partial<MathInstrumentsState>) => void;
  addStroke: (stroke: StrokeItem) => void;
  removeStrokes: (ids: string[]) => void;
  addImage: (image: BoardImageItem) => void;
  updateImage: (id: string, patch: Partial<BoardImageItem>) => void;
  removeImage: (id: string) => void;
  addGeometryObjects: (items: GeometryObjectItem[]) => void;
  updateGeometryObject: (id: string, updater: (item: GeometryObjectItem) => GeometryObjectItem) => void;
  removeGeometryObjects: (ids: string[]) => void;
  addLatexNode: (node: LatexItem) => void;
  updateLatexNode: (id: string, patch: Partial<LatexItem>, recordHistory?: boolean) => void;
  removeLatexNode: (id: string) => void;
  getSelectedImageId: () => string | null;
  setSelectedImageId: (id: string | null) => void;
  getSelectedLatexId: () => string | null;
  setSelectedLatexId: (id: string | null) => void;
  getSelectedGeoId: () => string | null;
  setSelectedGeoId: (id: string | null) => void;
  getSelection: () => MultiSelection;
  setSelection: (sel: MultiSelection) => void;
  beginEdit: (pageId?: string) => string;
  previewEdit: (editId: string, patch: BoardEditPatch) => void;
  commitEdit: (editId: string, finalPatch?: BoardEditPatch) => void;
  cancelEdit: (editId: string) => void;
  getViewport: () => ViewportState;
  setLiveStroke: (stroke: StrokeItem | null) => void;
  broadcastCursor: (cursor: LiveCursorState) => void;
  requestRender: () => void;
}

export interface BoardPointerEvent {
  x: number;
  y: number;
  pressure: number;
  t: number;
  pointerType: string;
  button?: number;
  buttons: number;
  shiftKey: boolean;
  /** High-frequency sub-frame pointer samples from native getCoalescedEvents() (133-266Hz+) */
  coalesced?: BoardPointerEvent[];
}

export interface BoardToolPlugin {
  id: string;
  label: string;
  group: ToolGroup;
  shortcut?: string;
  availableOnStudentTV: boolean;
  cursorStyle?: string;
  onPointerDown?: (e: BoardPointerEvent, ctx: BoardPluginContext) => void;
  onPointerMove?: (e: BoardPointerEvent, ctx: BoardPluginContext) => void;
  onPointerUp?: (e: BoardPointerEvent, ctx: BoardPluginContext) => void;
  onCancel?: (ctx: BoardPluginContext) => void;
  renderOverlay?: (
    ctx2d: CanvasRenderingContext2D,
    pluginCtx: BoardPluginContext
  ) => void;
}

/** IPC messages exchanged between Teacher Window and Student TV Window */
export type SyncMessage =
  | { type: 'FULL_SYNC'; payload: BoardSnapshotPayload }
  | { type: 'SYNC_ADD_STROKE'; pageId: string; stroke: StrokeItem }
  | { type: 'SYNC_REMOVE_STROKES'; pageId: string; strokeIds: string[] }
  | { type: 'SYNC_TOOL_SETTINGS'; toolSettings: ToolSettings }
  | { type: 'SYNC_CLEAR_PAGE'; pageId: string }
  | { type: 'SYNC_SET_LATEX'; pageId: string; latexNodes: LatexItem[] }
  | { type: 'SYNC_VIEWPORT'; viewport: ViewportState }
  | { type: 'SYNC_CASIO_MIRROR'; mirror: CasioMirrorState }
  | { type: 'SYNC_TUTOR_VISUAL'; state: TutorVisualSyncState }
  | { type: 'SYNC_GRAPH_PLAYBACK'; state: GraphPlaybackState | null }
  | {
      type: 'SYNC_PDF_GAP';
      pageId: string;
      imageId: string;
      gaps: PdfAnswerGap[];
      totalHeight: number;
      /** Lightweight delta offsets for attached annotations during 60fps drag preview */
      shiftCutY?: number;
      shiftDeltaY?: number;
      columnMinX?: number;
      columnMaxX?: number;
      phase: 'preview' | 'commit' | 'cancel';
    }
  | { type: 'SYNC_STUDENT_TOOLBAR_RECT'; rect: StudentToolbarRect | null }
  | { type: 'SYNC_STUDENT_UI_RECTS'; rects: StudentToolbarRect[] }
  | { type: 'ACTION_CASIO_KEY'; keyId: string; model?: 'fx580vnx' | 'fx880btg' }
  | { type: 'LIVE_STROKE'; stroke: StrokeItem | null; source: WindowRole; pageId: string }
  | { type: 'CURSOR'; cursor: LiveCursorState }
  | { type: 'INSTRUMENTS_SYNC'; instruments: MathInstrumentsState; source: WindowRole }
  | { type: 'ACTION_ADD_STROKE'; pageId: string; stroke: StrokeItem }
  | { type: 'ACTION_REMOVE_STROKES'; pageId: string; strokeIds: string[] }
  | { type: 'ACTION_ADD_GEOMETRY'; pageId: string; items: GeometryObjectItem[] }
  | { type: 'ACTION_SET_GEOMETRY'; pageId: string; items: GeometryObjectItem[] }
  | { type: 'ACTION_UPDATE_TOOL'; patch: Partial<ToolSettings> }
  | { type: 'ACTION_UNDO' }
  | { type: 'ACTION_REDO' }
  | { type: 'ACTION_CLEAR_PAGE'; pageId: string }
  | { type: 'ACTION_SET_PAGE'; index: number }
  | { type: 'ACTION_ADD_PAGE' }
  | { type: 'REQUEST_FULL_SYNC' };

export type RecordingQuality = '1080p' | '720p';
export type WebcamCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
export type WebcamShape = 'circle' | 'rounded';
export type WebcamSize = 'small' | 'medium' | 'large';

export interface RecordingRecoveryItem {
  filePath: string;
  fileName: string;
  sizeBytes: number;
  modifiedAt: number;
  extension: 'mp4' | 'webm';
}

export interface GboardFilePayload {
  format: 'gauss-board';
  schemaVersion: 1;
  appVersion: string;
  savedAt: string;
  title?: string;
  document: BoardDocument;
  instruments?: MathInstrumentsState;
}

export type PdfImportPlacement =
  | 'full-width'
  | 'split-left'
  | 'split-right'
  | 'center-fit'
  | 'left-exam';

export interface LicenseStatusInfo {
  isPro: boolean;
  tier: 'free' | 'pro';
  machineId: string;
  customerName: string | null;
  expiresAt: number | null;
  daysLeft: number | null;
  error?: string;
}

export interface GaussAccountUser {
  id: string;
  email: string;
  fullName: string;
  role: 'teacher' | 'student';
  school: string;
  plan: 'free' | 'pro';
  proExpiresAt: number | null;
  locale: 'vi' | 'en';
  uiTheme: 'classic' | 'atelier' | 'swiss' | 'obsidian';
  createdAt: number;
}

export interface GaussAccountSessionInfo {
  id: string;
  clientType: string;
  deviceName: string;
  platform: string;
  lastUsedAt: number;
  createdAt: number;
  isCurrent: boolean;
}

export interface GaussAccountSnapshot {
  initialized: boolean;
  loading: boolean;
  user: GaussAccountUser | null;
  sessions: GaussAccountSessionInfo[];
  offline: boolean;
  secureStorageAvailable: boolean;
}

export interface GaussAuthActionResult {
  ok: boolean;
  user?: GaussAccountUser | null;
  error?: string;
  code?: string;
}

export interface FileSaveResult {
  saved: boolean;
  canceled: boolean;
  filePath: string | null;
}

export interface GboardOpenResult {
  opened: boolean;
  canceled: boolean;
  filePath: string | null;
  json: string | null;
}

export interface PdfOpenResult {
  opened: boolean;
  canceled: boolean;
  fileName: string | null;
  filePath: string | null;
  data: Uint8Array | null;
}

export interface GaussBoardElectronAPI {
  getRole: () => WindowRole;
  getTvState: () => Promise<TvDisplayState>;
  openTvWindow: () => Promise<TvDisplayState>;
  closeTvWindow: () => Promise<TvDisplayState>;
  setTvMode: (mode: TvMode) => Promise<TvDisplayState>;
  toggleTvMode: () => Promise<TvDisplayState>;
  toggleTvFreeze: () => Promise<TvDisplayState>;
  setTvStudentMath?: (enabled: boolean) => Promise<TvDisplayState>;
  toggleTvStudentMath?: () => Promise<TvDisplayState>;
  sendSync: (message: SyncMessage) => void;
  onSync: (handler: (message: SyncMessage) => void) => () => void;
  onTvStateChange: (handler: (state: TvDisplayState) => void) => () => void;
  saveRecording: (
    data: Uint8Array,
    extension: 'mp4' | 'webm',
    silentPath?: string
  ) => Promise<{ saved: boolean; filePath: string | null }>;
  recordingStreamStart: (
    extension: 'mp4' | 'webm'
  ) => Promise<{ sessionId: string; tempPath: string }>;
  recordingStreamChunk: (
    sessionId: string,
    chunk: Uint8Array
  ) => Promise<{ bytesWritten: number }>;
  recordingStreamFinish: (
    sessionId: string,
    extension: 'mp4' | 'webm',
    silentPath?: string
  ) => Promise<{ saved: boolean; canceled: boolean; filePath: string | null; tempPath: string }>;
  recordingListRecoverable: () => Promise<RecordingRecoveryItem[]>;
  recordingSaveRecovered: (
    tempPath: string,
    extension: 'mp4' | 'webm',
    silentPath?: string
  ) => Promise<{ saved: boolean; filePath: string | null }>;
  recordingDiscardRecovered: (tempPath: string) => Promise<boolean>;
  saveGboardFile: (options: {
    json: string;
    filePath?: string | null;
    saveAs?: boolean;
    silentPath?: string;
  }) => Promise<FileSaveResult>;
  openGboardFile: (options?: {
    silentPath?: string;
  }) => Promise<GboardOpenResult>;
  openPdfFile: (options?: {
    silentPath?: string;
  }) => Promise<PdfOpenResult>;
  savePdfFile: (options: {
    data: Uint8Array;
    defaultName?: string;
    silentPath?: string;
  }) => Promise<FileSaveResult>;
  setWindowTitle: (title: string) => void;
  getFullscreen: () => Promise<boolean>;
  toggleFullscreen: () => Promise<boolean>;
  setFullscreen: (fullscreen: boolean) => Promise<boolean>;
  onFullscreenChange: (handler: (isFullscreen: boolean) => void) => () => void;
  minimizeWindow: () => void;
  closeWindow: () => void;
  liveStartLocalServer?: (options: {
    roomTitle: string;
    pin: string;
    waitingRoom: boolean;
    port?: number;
    initialSnapshot: {
      document: BoardDocument;
      viewport: ViewportState;
      instruments: MathInstrumentsState;
      casioMirror: CasioMirrorState;
    };
  }) => Promise<{
    roomId: string;
    teacherToken: string;
    wsUrl: string;
    joinUrl: string;
    lanUrls: string[];
    port: number;
    qrDataUrl: string;
  }>;
  liveStopLocalServer?: () => Promise<boolean>;
  liveGenerateQr?: (text: string) => Promise<string>;
  liveSaveAttendanceCsv?: (options: {
    csvText: string;
    defaultName?: string;
    silentPath?: string;
  }) => Promise<FileSaveResult>;
  ttsStatus?: () => Promise<TtsStatusInfo>;
  ttsWarmUp?: () => Promise<TtsStatusInfo>;
  ttsSynthesize?: (options: {
    text: string;
    voice?: string;
    lang?: 'vi' | 'en';
  }) => Promise<{
    ok: boolean;
    data?: Uint8Array;
    durationMs?: number;
    cached?: boolean;
    error?: string;
  }>;
  getLocale?: () => Promise<{ locale: 'vi' | 'en'; revision: number }>;
  setLocale?: (locale: 'vi' | 'en') => Promise<{ locale: 'vi' | 'en'; revision: number }>;
  onLocaleChange?: (handler: (snap: { locale: 'vi' | 'en'; revision: number }) => void) => () => void;
  getUiTheme?: () => Promise<{ theme: 'classic' | 'atelier' | 'swiss' | 'obsidian'; revision: number }>;
  setUiTheme?: (theme: 'classic' | 'atelier' | 'swiss' | 'obsidian') => Promise<{ theme: 'classic' | 'atelier' | 'swiss' | 'obsidian'; revision: number }>;
  onUiThemeChange?: (handler: (snap: { theme: 'classic' | 'atelier' | 'swiss' | 'obsidian'; revision: number }) => void) => () => void;
  licenseGetStatus?: () => Promise<LicenseStatusInfo>;
  licenseActivate?: (key: string) => Promise<LicenseStatusInfo>;
  licenseDeactivate?: () => Promise<LicenseStatusInfo>;
  onLicenseChange?: (handler: (status: LicenseStatusInfo) => void) => () => void;
  authGetState?: () => Promise<GaussAccountSnapshot>;
  authRegister?: (payload: {
    email: string;
    password: string;
    fullName: string;
    role: 'teacher' | 'student';
    school?: string;
    locale?: 'vi' | 'en';
    uiTheme?: 'classic' | 'atelier' | 'swiss' | 'obsidian';
  }) => Promise<GaussAuthActionResult>;
  authLogin?: (payload: {
    email: string;
    password: string;
  }) => Promise<GaussAuthActionResult>;
  authRefresh?: () => Promise<GaussAuthActionResult>;
  authLogout?: () => Promise<{ ok: boolean }>;
  authLogoutAll?: () => Promise<{ ok: boolean }>;
  authUpdateProfile?: (patch: {
    fullName?: string;
    school?: string;
    role?: 'teacher' | 'student';
    locale?: 'vi' | 'en';
    uiTheme?: 'classic' | 'atelier' | 'swiss' | 'obsidian';
  }) => Promise<GaussAuthActionResult>;
  authChangePassword?: (payload: {
    currentPassword: string;
    newPassword: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onAuthChange?: (handler: (snap: GaussAccountSnapshot) => void) => () => void;
  ttsPickPython?: () => Promise<{
    canceled: boolean;
    python?: string;
    status: TtsStatusInfo;
  }>;
  ttsSetPython?: (pythonPath: string | null) => Promise<TtsStatusInfo>;
  loadPortableSettings?: () => Promise<{
    settings: {
      aiConfig?: {
        provider: 'gemini' | 'openai' | 'codex-cli';
        apiKey: string;
        model: string;
        baseUrl?: string;
        reasoningMode?: 'fast' | 'deep';
      };
      liveConfig?: {
        serverUrl: string;
        teacherSecret: string;
      };
      ttsPythonPath?: string | null;
    };
    filePath: string;
  }>;
  savePortableSettings?: (patch: {
    aiConfig?: {
      provider: 'gemini' | 'openai' | 'codex-cli';
      apiKey: string;
      model: string;
      baseUrl?: string;
      reasoningMode?: 'fast' | 'deep';
    };
    liveConfig?: {
      serverUrl: string;
      teacherSecret: string;
    };
    ttsPythonPath?: string | null;
  }) => Promise<{ ok: boolean; filePath: string; error?: string }>;
  codexStatus?: () => Promise<{
    available: boolean;
    codexPath: string | null;
    error?: string;
  }>;
  codexRun?: (options: {
    prompt: string;
    imageDataUrl?: string | null;
    reasoningEffort?: 'low' | 'medium' | 'high';
  }) => Promise<{
    ok: boolean;
    text?: string;
    error?: string;
  }>;
}

declare global {
  interface Window {
    gaussBoard?: GaussBoardElectronAPI;
  }
}
