// =============================================================================
// Gauss Calc (fx-580VN X & fx-880BTG 1:1 Behavioral Simulator) — Core Types
// =============================================================================

export type CalculatorModel = 'fx580vnx' | 'fx880btg';

export type AngleUnit = 'DEG' | 'RAD' | 'GRAD';

export type BaseNRadix = 'DEC' | 'HEX' | 'BIN' | 'OCT';

export type InputOutputMode =
  | 'MathI/MathO'
  | 'MathI/DecimalO'
  | 'LineI/LineO'
  | 'LineI/DecimalO';

export type NumberFormatSpec =
  | { kind: 'norm'; variant: 1 | 2 }
  | { kind: 'fix'; digits: number }
  | { kind: 'sci'; digits: number };

export type DisplayFormat =
  | 'exact'
  | 'decimal'
  | 'mixed'
  | 'dms'
  | 'eng'
  | 'fact'
  | 'polar'
  | 'rect';

export type CalcMode =
  | 'calculate'
  | 'complex'
  | 'base-n'
  | 'matrix'
  | 'vector'
  | 'statistics'
  | 'distribution'
  | 'table'
  | 'equation'
  | 'inequality'
  | 'verify'
  | 'ratio';

export type VariableName = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'x' | 'y' | 'z' | 'M';

export type ModifierState = 'none' | 'shift' | 'alpha' | 'sto';

// -----------------------------------------------------------------------------
// Exact Symbolic + Arbitrary-Precision Math Representation
// -----------------------------------------------------------------------------

export interface Rational {
  /** Numerator */
  readonly p: bigint;
  /** Strictly positive denominator, gcd(|p|, q) === 1 */
  readonly q: bigint;
}

export interface RadicalTerm {
  readonly coefficient: Rational;
  /** Square-free positive integer (1 = rational term, >1 = sqrt(radicand)) */
  readonly radicand: bigint;
}

export type Scalar =
  | { readonly kind: 'rational'; readonly value: Rational }
  | { readonly kind: 'radicalSum'; readonly terms: readonly RadicalTerm[] }
  | { readonly kind: 'piMultiple'; readonly coefficient: Rational }
  | { readonly kind: 'decimal'; readonly value: string };

export type MathValue =
  | Scalar
  | { readonly kind: 'complex'; readonly re: Scalar; readonly im: Scalar }
  | { readonly kind: 'vector'; readonly values: readonly Scalar[] }
  | { readonly kind: 'matrix'; readonly rows: readonly (readonly Scalar[])[] };

export interface MathContext {
  model: CalculatorModel;
  internalDigits: 15 | 23;
  angleUnit: AngleUnit;
  inputOutput: InputOutputMode;
  numberFormat: NumberFormatSpec;
  complexFormat: 'rect' | 'polar';
  baseRadix: BaseNRadix;
  statFrequency: boolean;
}

export interface CalculatorMemory {
  variables: Record<VariableName, Scalar>;
  ans: MathValue;
  preAns: MathValue;
  matrices: Record<'MatA' | 'MatB' | 'MatC' | 'MatD' | 'MatAns', readonly (readonly Scalar[])[] | null>;
  vectors: Record<'VctA' | 'VctB' | 'VctC' | 'VctD' | 'VctAns', readonly Scalar[] | null>;
}

export type CalcErrorCode =
  | 'Math ERROR'
  | 'Syntax ERROR'
  | 'Dimension ERROR'
  | 'Argument ERROR'
  | 'Stack ERROR'
  | 'Can\'t Solve'
  | 'Range ERROR'
  | 'Insufficient MEM';

// -----------------------------------------------------------------------------
// Natural V.P.A.M. 2D Tree Editor AST
// -----------------------------------------------------------------------------

export type NodeId = string;

export interface Slot {
  id: NodeId;
  children: MathNode[];
}

export type MathNode =
  | { id: NodeId; kind: 'token'; text: string }
  | { id: NodeId; kind: 'fraction'; numerator: Slot; denominator: Slot }
  | { id: NodeId; kind: 'mixedFraction'; whole: Slot; numerator: Slot; denominator: Slot }
  | { id: NodeId; kind: 'sqrt'; radicand: Slot }
  | { id: NodeId; kind: 'nthRoot'; degree: Slot; radicand: Slot }
  | { id: NodeId; kind: 'power'; exponent: Slot }
  | { id: NodeId; kind: 'logBase'; base: Slot; argument: Slot }
  | { id: NodeId; kind: 'integral'; lower: Slot; upper: Slot; integrand: Slot }
  | { id: NodeId; kind: 'derivative'; expression: Slot; point: Slot }
  | { id: NodeId; kind: 'sum'; lower: Slot; upper: Slot; body: Slot }
  | { id: NodeId; kind: 'product'; lower: Slot; upper: Slot; body: Slot }
  | { id: NodeId; kind: 'abs'; argument: Slot };

export interface CursorPath {
  /** Sequence of Slot IDs from root down to the active Slot */
  slotPath: readonly NodeId[];
  /** Insertion index within the active Slot's children (0..children.length) */
  offset: number;
}

export interface EditorState {
  root: Slot;
  cursor: CursorPath;
}

// -----------------------------------------------------------------------------
// Formatted Display Result
// -----------------------------------------------------------------------------

export interface FormattedResult {
  /** Plain / Unicode display string (for LCD line & fallback) */
  displayText: string;
  /** Optional structured 2D MathNode tree for Natural Output LCD (fractions, radicals) */
  displayNode?: MathNode;
  /** Clean KaTeX LaTeX string for 1-click "Dán lên bảng" */
  latex: string;
  /** Active format applied */
  format: DisplayFormat;
  /** Whether S⇔D / FORMAT can meaningfully cycle this result */
  canToggleExact: boolean;
}

// -----------------------------------------------------------------------------
// Solver Result Contracts
// -----------------------------------------------------------------------------

export interface PolynomialSolution {
  degree: 2 | 3 | 4;
  roots: Array<{
    label: string;
    value: MathValue;
    formatted: FormattedResult;
  }>;
  extrema: Array<{
    kind: 'max' | 'min';
    x: Scalar;
    y: Scalar;
    xFormatted: FormattedResult;
    yFormatted: FormattedResult;
  }>;
}

export interface LinearSystemSolution {
  kind: 'unique' | 'infinite' | 'none';
  unknowns: 2 | 3 | 4;
  values: Array<{
    label: string;
    value: Scalar;
    formatted: FormattedResult;
  }>;
}

export interface InequalitySolution {
  kind: 'all' | 'none' | 'intervals';
  displayLines: string[];
  latex: string;
}

export interface SolveNumericalResult {
  ok: boolean;
  variable: string;
  root?: Scalar;
  residual?: Scalar;
  error?: CalcErrorCode;
}

export interface TableRow {
  index: number;
  x: Scalar;
  fx: { ok: true; value: Scalar } | { ok: false; error: string };
  gx?: { ok: true; value: Scalar } | { ok: false; error: string };
}

export interface Stat1VarSummary {
  n: number;
  mean: Scalar;
  sumX: Scalar;
  sumX2: Scalar;
  popVar: Scalar;
  popStd: Scalar;
  sampleVar: Scalar;
  sampleStd: Scalar;
  minX: Scalar;
  q1: Scalar;
  med: Scalar;
  q3: Scalar;
  maxX: Scalar;
}

export interface Stat2VarSummary {
  kind: 'linear' | 'quad';
  a: Scalar;
  b: Scalar;
  c?: Scalar;
  r?: Scalar;
  r2?: Scalar;
}

// -----------------------------------------------------------------------------
// Interactive Menus & State Machine Screens
// -----------------------------------------------------------------------------

export interface MenuEntry {
  id: string;
  shortcut?: string;
  label: string;
  sublabel?: string;
  icon?: string;
}

export interface ResultListEntry {
  label: string;
  valueText: string;
  latex: string;
  rawValue?: MathValue;
  displayNode?: MathNode;
}

export interface CoeffGridState {
  title: string;
  subMode:
    | 'simul-2'
    | 'simul-3'
    | 'simul-4'
    | 'poly-2'
    | 'poly-3'
    | 'poly-4'
    | 'ineq-2'
    | 'ineq-3'
    | 'ineq-4'
    | 'ratio';
  ineqOp?: '>' | '<' | '>=' | '<=';
  rows: number;
  cols: number;
  labels: string[];
  /** Cell values stored as decimal/expression strings */
  cells: string[];
  activeIndex: number;
  editingText: string;
  isEditingCell: boolean;
}

export interface TableSetupState {
  step: 'fx' | 'gx' | 'range';
  fxEditor: EditorState;
  gxEditor: EditorState;
  start: string;
  end: string;
  stepVal: string;
  activeRangeField: 0 | 1 | 2;
  editingText: string;
}

export interface TableViewState {
  fxExpr: string;
  gxExpr: string;
  rows: TableRow[];
  selectedRow: number;
  selectedCol: 0 | 1 | 2;
}

export interface MatrixVectorEditorState {
  kind: 'matrix' | 'vector';
  slotName: 'MatA' | 'MatB' | 'MatC' | 'MatD' | 'VctA' | 'VctB' | 'VctC' | 'VctD';
  rows: number;
  cols: number;
  cells: string[];
  activeIndex: number;
  editingText: string;
  isEditingCell: boolean;
}

export interface StatEditorState {
  kind: '1-var' | 'linear' | 'quad';
  rows: Array<{ x: string; y: string; freq: string }>;
  activeRow: number;
  activeCol: 0 | 1 | 2;
  editingText: string;
  isEditingCell: boolean;
}

export type CalculatorScreen =
  | { kind: 'mode-grid'; selectedIndex: number }
  | { kind: 'submenu'; menuId: string; title: string; entries: MenuEntry[]; selectedIndex: number }
  | { kind: 'expression'; editor: EditorState; result?: FormattedResult; resultRaw?: MathValue; resultFormat: DisplayFormat; engShift: number; exprLatex?: string }
  | { kind: 'coeff-grid'; grid: CoeffGridState }
  | { kind: 'result-list'; title: string; entries: ResultListEntry[]; selectedIndex: number; returnGrid?: CoeffGridState; resultFormat: DisplayFormat }
  | { kind: 'table-setup'; setup: TableSetupState }
  | { kind: 'table-view'; view: TableViewState; setup: TableSetupState }
  | { kind: 'solve-prompt'; variable: VariableName; editor: EditorState; initialGuess: string; step: 'guess' | 'result'; result?: SolveNumericalResult }
  | { kind: 'calc-prompt'; editor: EditorState; vars: VariableName[]; varIndex: number; inputText: string }
  | { kind: 'matrix-vector-editor'; mv: MatrixVectorEditorState }
  | { kind: 'stat-editor'; stat: StatEditorState }
  | { kind: 'variable-view'; selectedIndex: number; storingValue?: Scalar }
  | { kind: 'error'; code: CalcErrorCode; detail?: string; returnScreen: CalculatorScreen };

export interface HistoryEntry {
  editor: EditorState;
  result: FormattedResult;
  resultRaw: MathValue;
  exprLatex: string;
}

export interface KeyTrailEntry {
  id: string;
  keyId: string;
  label: string;
  modifier: ModifierState;
  timestamp: number;
}

export interface CalculatorState {
  model: CalculatorModel;
  mode: CalcMode;
  revision: number;
  modifier: ModifierState;
  context: MathContext;
  memory: CalculatorMemory;
  screen: CalculatorScreen;
  history: HistoryEntry[];
  historyCursor: number;
  keyTrail: KeyTrailEntry[];
  lastPressedKeyId: string | null;
  lastPressedAt: number;
}

// -----------------------------------------------------------------------------
// Physical Keymap Manifest (Shared by React UI, State Machines & TV Renderer)
// -----------------------------------------------------------------------------

export type KeyVisualVariant =
  | 'shift'
  | 'alpha'
  | 'nav'
  | 'menu'
  | 'on'
  | 'func'
  | 'sci'
  | 'num'
  | 'op'
  | 'del-ac'
  | 'exe'
  | 'home'
  | 'ok';

export interface PhysicalKeyDef {
  id: string;
  /** Primary face text */
  primary: string;
  /** Yellow SHIFT legend above key */
  shift?: string;
  /** Pink/Red ALPHA or mode legend above key */
  alpha?: string;
  /** Visual button style */
  variant: KeyVisualVariant;
  /** Optional keyboard shortcut for PC typing */
  pcKeys?: readonly string[];
  /** Grid placement (1-based) */
  row: number;
  col: number;
  colSpan?: number;
  rowSpan?: number;
}

export interface CalculatorKeymapManifest {
  model: CalculatorModel;
  brandBadge: string;
  modelBadge: string;
  subtitleBadge: string;
  bodyTheme: {
    shellBg: string;
    shellBorder: string;
    bezelBg: string;
    lcdBg: string;
    lcdFg: string;
    lcdMid1: string;
    lcdMid2: string;
    lcdGrid: string;
    shiftColor: string;
    alphaColor: string;
  };
  /** Top control cluster + scientific rows + number pad */
  keys: readonly PhysicalKeyDef[];
}

// -----------------------------------------------------------------------------
// Deterministic 192×63 LCD Framebuffer & Live Mirror Contract
// -----------------------------------------------------------------------------

export interface LcdFrame {
  width: 192;
  height: 63;
  /** 1-bit monochrome (fx-580VN X) or 2-bit 4-shade grayscale (fx-880BTG) */
  bitsPerPixel: 1 | 2;
  /** Unpacked 0..3 shade per pixel (length = 192 * 63 = 12096) for fast canvas blit */
  pixels: Uint8Array;
  revision: number;
}

export interface CasioMirrorState {
  visible: boolean;
  showOnTv: boolean;
  model: CalculatorModel;
  revision: number;
  /** Packed base64 LCD pixels (1,512B for 580, 3,024B for 880) for ultra-light IPC */
  lcdBase64: string;
  bitsPerPixel: 1 | 2;
  pressedKeyId: string | null;
  pressedAt: number;
  showTrail: boolean;
  trail: readonly KeyTrailEntry[];
  /** Overlay placement on 1920x1080 logical board */
  x: number;
  y: number;
  scale: number;
}
