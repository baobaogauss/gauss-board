import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  AlertCircle,
  Check,
  ChartNoAxesCombined,
  Crosshair,
  Minus,
  Pause,
  Play,
  Plus,
  Table2,
  Trash2,
  X,
} from 'lucide-react';

import { useLocale, tr } from '../core/i18n';
import { boardStore, type BoardStoreSnapshot } from '../core/store';
import { findSmartInsertRect } from '../core/smartPlacement';
import { graphPlaybackStore, useGraphPlayback } from '../core/graphPlaybackStore';
import type {
  GraphLessonConfig,
  GraphRiemannMethod,
  GraphTransformOp,
} from '../core/types';
import {
  buildSignNumberLine,
  parseLinearInequality,
} from '../core/algebraEngine';
import { exprToLatex } from '../core/exprToLatex';
import { renderLatexPreviewHtml } from '../core/latexEngine';
import { analyzeVariationTable } from '../core/variationEngine';
import type {
  GeometryObjectItem,
  GraphFunctionSpec,
  LinearInequalitySpec,
} from '../core/types';

interface AlgebraDockProps {
  open: boolean;
  onClose: () => void;
  snapshot: BoardStoreSnapshot;
}

type AlgebraTab = 'graph' | 'pedagogy' | 'variation' | 'inequalities' | 'number-line';

type VariationTableItem = Extract<
  GeometryObjectItem,
  { kind: 'variation-table' }
>;

type InequalitySystemItem = Extract<
  GeometryObjectItem,
  { kind: 'inequality-system' }
>;

type AxesGraphItem = Extract<
  GeometryObjectItem,
  { kind: 'axes-graph' }
>;

type NumberLineItem = Extract<
  GeometryObjectItem,
  { kind: 'number-line' }
>;

interface InequalityRow {
  id: string;
  raw: string;
  color: string;
}

const COLORS = [
  '#60a5fa',
  '#f87171',
  '#34d399',
  '#fbbf24',
  '#a78bfa',
  '#22d3ee',
] as const;

const DEFAULT_INEQUALITIES = [
  'x + y <= 4',
  '2x - y <= 3',
  'x >= 0',
  'y >= 0',
];

const INEQUALITY_PRESETS = [
  {
    label: 'Tam giác chuẩn',
    labelEn: 'Standard Triangle',
    expressions: ['x + y <= 4', 'x >= 0', 'y >= 0'],
  },
  {
    label: 'Tứ giác tối ưu',
    labelEn: 'Optimization Quad',
    expressions: DEFAULT_INEQUALITIES,
  },
  {
    label: 'Miền góc phần tư I',
    labelEn: 'First Quadrant',
    expressions: ['x >= 0', 'y >= 0'],
  },
] as const;

const GRAPH_PRESETS = [
  {
    label: 'Bậc 3 cắt y = m',
    labelEn: 'Cubic & y = m',
    expressions: ['x^3 - 3*x', 'm'],
  },
  {
    label: 'Parabol & đường thẳng',
    labelEn: 'Parabola & Line',
    expressions: ['x^2 - 2', 'x + m'],
  },
  {
    label: 'Phân thức (2x+1)/(x-1)',
    labelEn: 'Rational (2x+1)/(x-1)',
    expressions: ['(2*x + 1)/(x - 1)'],
  },
] as const;

const NUMBER_LINE_PRESETS = [
  'x^2 - 3*x + 2 > 0',
  '(x - 1)*(x + 2) <= 0',
  '(x - 2)/(x + 1) >= 0',
  '-x^2 + 4*x - 3 >= 0',
] as const;

const VARIATION_PRESETS = [
  { label: 'Bậc 3', labelEn: 'Cubic', expr: 'x^3 - 3x + 1' },
  { label: 'Trùng phương', labelEn: 'Biquadratic', expr: 'x^4 - 2x^2 + 1' },
  { label: 'Bậc 1 / Bậc 1 (TCĐ)', labelEn: 'Linear / Linear (VA)', expr: '(2x - 1)/(x - 1)' },
  { label: 'Bậc 2 / Bậc 1', labelEn: 'Quadratic / Linear', expr: '(x^2 - 2x + 2)/(x - 1)' },
  { label: 'Parabol (Toán 10)', labelEn: 'Parabola (Grade 10)', expr: 'x^2 - 4x + 3' },
  { label: 'Căn bậc 2', labelEn: 'Square Root', expr: 'sqrt(x^2 - 1)' },
] as const;

const TABS: readonly { value: AlgebraTab; label: string; labelEn: string }[] = [
  { value: 'graph', label: 'Đồ thị & m', labelEn: 'Graph & m' },
  { value: 'pedagogy', label: '✨ Dạy đồ thị', labelEn: '✨ Pedagogy' },
  { value: 'variation', label: 'Bảng biến thiên', labelEn: 'Variation Table' },
  { value: 'inequalities', label: 'Hệ BPT 2 ẩn', labelEn: '2D Inequalities' },
  { value: 'number-line', label: 'Trục số xét dấu', labelEn: 'Sign Chart' },
];

const AXES_DEFAULTS = {
  originX: 960,
  originY: 540,
  unitPx: 64,
  xMin: -6,
  xMax: 6,
  yMin: -4,
  yMax: 4,
};

const STYLES = {
  panel: {
    position: 'fixed',
    top: 64,
    left: 14,
    width: 382,
    maxWidth: 'calc(100vw - 28px)',
    maxHeight: 'calc(100vh - 82px)',
    overflowY: 'auto',
    zIndex: 48,
    boxSizing: 'border-box',
    padding: 14,
    borderRadius: 16,
    border: '1px solid rgba(148, 163, 184, 0.20)',
    background: 'rgba(15, 23, 42, 0.94)',
    backdropFilter: 'blur(20px)',
    boxShadow: '0 12px 40px rgba(0, 0, 0, 0.34)',
    color: '#e2e8f0',
    fontSize: 13,
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 14,
  },
  title: {
    margin: 0,
    fontSize: 15,
    fontWeight: 700,
    color: '#f8fafc',
  },
  tabs: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 4,
    padding: 4,
    borderRadius: 10,
    background: 'rgba(0, 0, 0, 0.25)',
    marginBottom: 14,
  },
  tab: {
    minHeight: 38,
    padding: '7px 4px',
    border: '1px solid transparent',
    borderRadius: 7,
    background: 'transparent',
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: 600,
    lineHeight: 1.4,
    cursor: 'pointer',
  },
  activeTab: {
    background: 'rgba(96, 165, 250, 0.13)',
    borderColor: 'rgba(96, 165, 250, 0.28)',
    color: '#93c5fd',
  },
  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  sectionHeading: {
    margin: 0,
    fontSize: 13,
    fontWeight: 700,
    color: '#e2e8f0',
  },
  grade: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: 500,
  },
  label: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: 600,
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: 7,
  },
  stack: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  input: {
    flex: 1,
    minWidth: 0,
    width: '100%',
    height: 36,
    boxSizing: 'border-box',
    padding: '0 10px',
    borderRadius: 8,
    border: '1px solid rgba(148, 163, 184, 0.22)',
    background: 'rgba(2, 6, 23, 0.52)',
    color: '#f1f5f9',
    fontSize: 13,
    fontFamily: 'ui-monospace, Consolas, monospace',
  },
  iconButton: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    width: 30,
    height: 30,
    padding: 0,
    border: '1px solid rgba(148, 163, 184, 0.16)',
    borderRadius: 7,
    background: 'rgba(148, 163, 184, 0.07)',
    color: '#cbd5e1',
    cursor: 'pointer',
  },
  secondaryButton: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 34,
    padding: '7px 11px',
    borderRadius: 8,
    border: '1px solid rgba(148, 163, 184, 0.22)',
    background: 'rgba(148, 163, 184, 0.07)',
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  },
  primaryButton: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    minHeight: 39,
    padding: '9px 12px',
    boxSizing: 'border-box',
    border: '1px solid rgba(147, 197, 253, 0.25)',
    borderRadius: 9,
    background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
    color: '#ffffff',
    fontSize: 13,
    fontWeight: 700,
    cursor: 'pointer',
  },
  presetGroup: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetButton: {
    padding: '6px 9px',
    borderRadius: 7,
    border: '1px solid rgba(96, 165, 250, 0.2)',
    background: 'rgba(59, 130, 246, 0.08)',
    color: '#bfdbfe',
    fontSize: 11,
    lineHeight: 1.5,
    cursor: 'pointer',
  },
  checkbox: {
    display: 'flex',
    alignItems: 'center',
    gap: 9,
    color: '#cbd5e1',
    fontSize: 12,
    cursor: 'pointer',
    lineHeight: 1.5,
  },
  checkboxInput: {
    width: 15,
    height: 15,
    margin: 0,
    flexShrink: 0,
    accentColor: '#60a5fa',
    cursor: 'pointer',
  },
  parameterBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    padding: 12,
    borderRadius: 10,
    border: '1px solid rgba(96, 165, 250, 0.15)',
    background: 'rgba(59, 130, 246, 0.06)',
  },
  parameterValue: {
    minWidth: 54,
    padding: '4px 8px',
    borderRadius: 6,
    background: 'rgba(96, 165, 250, 0.13)',
    color: '#93c5fd',
    fontFamily: 'ui-monospace, Consolas, monospace',
    fontWeight: 700,
    textAlign: 'center',
    fontVariantNumeric: 'tabular-nums',
  },
  error: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 7,
    margin: 0,
    padding: '9px 10px',
    border: '1px solid rgba(248, 113, 113, 0.20)',
    borderRadius: 8,
    background: 'rgba(239, 68, 68, 0.08)',
    color: '#fca5a5',
    fontSize: 12,
    lineHeight: 1.5,
  },
  hint: {
    margin: 0,
    color: '#94a3b8',
    fontSize: 11,
    lineHeight: 1.6,
  },
} satisfies Record<string, CSSProperties>;

function getColor(index: number): string {
  return COLORS[index % COLORS.length] ?? COLORS[0];
}

function createInequalityRows(
  expressions: readonly string[],
): InequalityRow[] {
  return expressions.map((raw, index) => ({
    id: crypto.randomUUID(),
    raw,
    color: getColor(index),
  }));
}

function createFunctions(
  expressions: readonly string[],
): GraphFunctionSpec[] {
  return expressions.map((expr, index) => ({
    id: crypto.randomUUID(),
    expr,
    color: getColor(index),
  }));
}

function parseInequalityRow(
  row: InequalityRow,
): LinearInequalitySpec | null {
  if (!row.raw.trim()) {
    return null;
  }

  const parsed = parseLinearInequality(row.raw.trim());

  if (!parsed) {
    return null;
  }

  return {
    ...parsed,
    id: row.id,
    color: row.color,
  };
}

function ColorSwatch({
  value,
  label,
  onChange,
}: {
  value: string;
  label: string;
  onChange: (color: string) => void;
}) {
  return (
    <input
      type="color"
      value={value}
      title={label}
      aria-label={label}
      onChange={(event) => onChange(event.target.value)}
      style={{
        flexShrink: 0,
        width: 27,
        height: 29,
        padding: 2,
        border: '1px solid rgba(148, 163, 184, 0.24)',
        borderRadius: 6,
        background: 'transparent',
        cursor: 'pointer',
      }}
    />
  );
}

function InequalityPanel({
  system,
}: {
  system: InequalitySystemItem | undefined;
}) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const [rows, setRows] = useState<InequalityRow[]>(() =>
    system
      ? system.inequalities.map(({ id, raw, color }) => ({
          id,
          raw,
          color,
        }))
      : createInequalityRows(DEFAULT_INEQUALITIES),
  );

  const [shadeExcluded, setShadeExcluded] = useState(
    system?.shadeExcluded ?? true,
  );
  const [showVertices, setShowVertices] = useState(
    system?.showVertices ?? true,
  );

  const parsedRows = rows.map(parseInequalityRow);

  const inequalities = parsedRows.filter(
    (row): row is LinearInequalitySpec => row !== null,
  );

  const isValid =
    rows.length > 0 && inequalities.length === rows.length;

  function updateRow(
    id: string,
    patch: Partial<Pick<InequalityRow, 'raw' | 'color'>>,
  ): void {
    setRows((current) =>
      current.map((row) =>
        row.id === id ? { ...row, ...patch } : row,
      ),
    );
  }

  function addRow(): void {
    setRows((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        raw: '',
        color: getColor(current.length),
      },
    ]);
  }

  function removeRow(id: string): void {
    setRows((current) => current.filter((row) => row.id !== id));
  }

  function drawSystem(forceNew: boolean): void {
    if (!isValid) return;

    const patch = {
      inequalities,
      shadeExcluded,
      showVertices,
    };

    if (system && !forceNew) {
      boardStore.updateGeometryObject(system.id, (it) =>
        it.kind === 'inequality-system' ? { ...it, ...patch } : it,
      );
      return;
    }

    const center = boardStore.getViewportCenterWorld();
    const slot = findSmartInsertRect(
      boardStore.getPage(),
      (AXES_DEFAULTS.xMax - AXES_DEFAULTS.xMin) * AXES_DEFAULTS.unitPx + 60,
      (AXES_DEFAULTS.yMax - AXES_DEFAULTS.yMin) * AXES_DEFAULTS.unitPx + 60,
      center,
    );
    const item: InequalitySystemItem = {
      id: crypto.randomUUID(),
      kind: 'inequality-system',
      color: '#60a5fa',
      ...AXES_DEFAULTS,
      originX: slot.cx,
      originY: slot.cy,
      ...patch,
    };

    boardStore.addGeometryObjects([item]);
  }

  return (
    <section style={STYLES.section}>
      <div style={STYLES.row}>
        <h3 style={STYLES.sectionHeading}>{t('Hệ bất phương trình', 'System of Inequalities')}</h3>
        <span style={{ ...STYLES.grade, marginLeft: 'auto' }}>
          {t('Toán 10', 'Grade 10')}
        </span>
      </div>

      <div style={STYLES.stack}>
        {rows.map((row, index) => {
          const valid = parsedRows[index] !== null;

          return (
            <div key={row.id} style={STYLES.stack}>
              <div style={STYLES.row}>
                <ColorSwatch
                  value={row.color}
                  label={t(`Màu bất phương trình ${index + 1}`, `Inequality ${index + 1} color`)}
                  onChange={(color) => updateRow(row.id, { color })}
                />

                <input
                  type="text"
                  value={row.raw}
                  placeholder={t('Ví dụ: 2x + y <= 5', 'Example: 2x + y <= 5')}
                  aria-label={t(`Bất phương trình ${index + 1}`, `Inequality ${index + 1}`)}
                  aria-invalid={!valid}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) =>
                    updateRow(row.id, { raw: event.target.value })
                  }
                  style={{
                    ...STYLES.input,
                    borderColor: valid
                      ? 'rgba(52, 211, 153, 0.32)'
                      : 'rgba(248, 113, 113, 0.48)',
                  }}
                />

                {valid ? (
                  <Check
                    size={16}
                    color="#34d399"
                    aria-label={t('Hợp lệ', 'Valid')}
                  />
                ) : (
                  <AlertCircle
                    size={16}
                    color="#f87171"
                    aria-label={t('Không hợp lệ', 'Invalid')}
                  />
                )}

                <button
                  type="button"
                  title={t('Xóa bất phương trình', 'Remove inequality')}
                  aria-label={t(`Xóa bất phương trình ${index + 1}`, `Remove inequality ${index + 1}`)}
                  style={STYLES.iconButton}
                  onClick={() => removeRow(row.id)}
                >
                  <Minus size={15} />
                </button>
              </div>

              {!valid && (
                <span
                  style={{
                    color: '#fca5a5',
                    fontSize: 11,
                    paddingLeft: 34,
                  }}
                >
                  {t('Nhập bất phương trình dạng ax + by ≤ c.', 'Enter a linear inequality of the form ax + by ≤ c.')}
                </span>
              )}
            </div>
          );
        })}

        <button
          type="button"
          style={STYLES.secondaryButton}
          onClick={addRow}
        >
          <Plus size={15} />
          {t('Thêm bất phương trình', 'Add Inequality')}
        </button>
      </div>

      <div style={STYLES.stack}>
        <span style={STYLES.label}>{t('Ví dụ SGK', 'Textbook Examples')}</span>

        <div style={STYLES.presetGroup}>
          {INEQUALITY_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              style={STYLES.presetButton}
              onClick={() =>
                setRows(createInequalityRows(preset.expressions))
              }
            >
              {locale === 'en' ? preset.labelEn : preset.label}
            </button>
          ))}
        </div>
      </div>

      <div style={STYLES.stack}>
        <label style={STYLES.checkbox}>
          <input
            type="checkbox"
            checked={shadeExcluded}
            style={STYLES.checkboxInput}
            onChange={(event) => setShadeExcluded(event.target.checked)}
          />
          {t('Gạch bỏ phần không thỏa (SGK)', 'Hatch excluded regions')}
        </label>

        <label style={STYLES.checkbox}>
          <input
            type="checkbox"
            checked={showVertices}
            style={STYLES.checkboxInput}
            onChange={(event) => setShowVertices(event.target.checked)}
          />
          {t('Hiện tọa độ đỉnh miền nghiệm', 'Show feasible region vertices')}
        </label>
      </div>

      <button
        type="button"
        disabled={!isValid}
        onClick={() => drawSystem(false)}
        style={{
          ...STYLES.primaryButton,
          opacity: isValid ? 1 : 0.45,
          cursor: isValid ? 'pointer' : 'not-allowed',
        }}
      >
        <Crosshair size={16} />
        {t('Vẽ / Cập nhật miền nghiệm', 'Plot / Update Feasible Region')}
      </button>

      <div style={STYLES.row}>
        <button
          type="button"
          disabled={!isValid}
          onClick={() => drawSystem(true)}
          style={{
            ...STYLES.secondaryButton,
            flex: 1,
            opacity: isValid ? 1 : 0.45,
            cursor: isValid ? 'pointer' : 'not-allowed',
          }}
        >
          <Plus size={15} />
          {t('Thêm hệ mới', 'Add New System')}
        </button>

        <button
          type="button"
          disabled={!system}
          onClick={() => {
            if (system) {
              boardStore.removeGeometryObjects([system.id]);
            }
          }}
          style={{
            ...STYLES.secondaryButton,
            flex: 1,
            color: '#fca5a5',
            opacity: system ? 1 : 0.45,
            cursor: system ? 'pointer' : 'not-allowed',
          }}
        >
          <Trash2 size={14} />
          {t('Xóa hệ', 'Delete System')}
        </button>
      </div>
    </section>
  );
}

function GraphPanel({
  graph,
  visible,
}: {
  graph: AxesGraphItem | undefined;
  visible: boolean;
}) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const [functions, setFunctions] = useState<GraphFunctionSpec[]>(() =>
    graph?.functions.map((item) => ({ ...item })) ??
    createFunctions(['x^3 - 3*x', 'm']),
  );

  const [draftM, setDraftM] = useState(graph?.paramM ?? 0);
  const [showIntersections, setShowIntersections] = useState(
    graph?.showIntersections ?? true,
  );
  const [playing, setPlaying] = useState(false);

  const graphId = graph?.id;
  const paramM = graph?.paramM ?? draftM;

  const mRef = useRef(paramM);
  const directionRef = useRef<1 | -1>(1);

  const isValid =
    functions.length > 0 &&
    functions.every((item) => item.expr.trim().length > 0);

  useEffect(() => {
    if (!playing) {
      mRef.current = paramM;
    }
  }, [paramM, playing]);

  useEffect(() => {
    if (!visible) {
      setPlaying(false);
    }
  }, [visible]);

  useEffect(() => {
    if (!playing || !visible) {
      return;
    }

    const limit = 4;
    const speed = 2;
    let lastTime = performance.now();

    mRef.current = Math.max(-limit, Math.min(limit, mRef.current));

    const intervalId = window.setInterval(() => {
      const now = performance.now();
      const elapsed = Math.min((now - lastTime) / 1000, 0.05);

      lastTime = now;

      let next = mRef.current + directionRef.current * speed * elapsed;

      if (next >= limit) {
        next = limit - (next - limit);
        directionRef.current = -1;
      } else if (next <= -limit) {
        next = -limit + (-limit - next);
        directionRef.current = 1;
      }

      mRef.current = next;
      setDraftM(next);

      if (graphId) {
        boardStore.updateGeometryObject(graphId, (it) =>
          it.kind === 'axes-graph' ? { ...it, paramM: next } : it,
        );
      }
    }, 1000 / 60);

    return () => window.clearInterval(intervalId);
  }, [playing, visible, graphId]);

  function updateFunction(
    id: string,
    patch: Partial<Pick<GraphFunctionSpec, 'expr' | 'color'>>,
  ): void {
    setFunctions((current) =>
      current.map((item) =>
        item.id === id ? { ...item, ...patch } : item,
      ),
    );
  }

  function addFunction(): void {
    setFunctions((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        expr: '',
        color: getColor(current.length),
      },
    ]);
  }

  function removeFunction(id: string): void {
    setFunctions((current) =>
      current.filter((item) => item.id !== id),
    );
  }

  function updateParameter(value: number): void {
    setPlaying(false);
    mRef.current = value;
    setDraftM(value);

    if (graphId) {
      boardStore.updateGeometryObject(graphId, (it) =>
        it.kind === 'axes-graph' ? { ...it, paramM: value } : it,
      );
    }
  }

  function updateIntersections(checked: boolean): void {
    setShowIntersections(checked);

    if (graphId) {
      boardStore.updateGeometryObject(graphId, (it) =>
        it.kind === 'axes-graph' ? { ...it, showIntersections: checked } : it,
      );
    }
  }

  function drawGraph(): void {
    if (!isValid) return;

    const patch = {
      functions: functions.map((item) => ({
        ...item,
        expr: item.expr.trim(),
      })),
      paramM: mRef.current,
      showIntersections,
    };

    if (graph) {
      boardStore.updateGeometryObject(graph.id, (it) =>
        it.kind === 'axes-graph' ? { ...it, ...patch } : it,
      );
      return;
    }

    const center = boardStore.getViewportCenterWorld();
    const slot = findSmartInsertRect(
      boardStore.getPage(),
      (AXES_DEFAULTS.xMax - AXES_DEFAULTS.xMin) * AXES_DEFAULTS.unitPx + 60,
      (AXES_DEFAULTS.yMax - AXES_DEFAULTS.yMin) * AXES_DEFAULTS.unitPx + 60,
      center,
    );
    const item: AxesGraphItem = {
      id: crypto.randomUUID(),
      kind: 'axes-graph',
      color: '#94a3b8',
      ...AXES_DEFAULTS,
      originX: slot.cx,
      originY: slot.cy,
      ...patch,
    };

    boardStore.addGeometryObjects([item]);
  }

  return (
    <section style={STYLES.section}>
      <div style={STYLES.row}>
        <h3 style={STYLES.sectionHeading}>{t('Đồ thị hàm số', 'Function Graph')}</h3>
        <span style={{ ...STYLES.grade, marginLeft: 'auto' }}>
          {t('Toán 10–12', 'Grades 10–12')}
        </span>
      </div>

      <div style={STYLES.stack}>
        {functions.map((item, index) => {
          const prettyTex = item.expr.trim()
            ? exprToLatex(item.expr, { prefix: 'y = ' })
            : '';
          const preview = prettyTex ? renderLatexPreviewHtml(prettyTex) : null;
          return (
            <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={STYLES.row}>
                <ColorSwatch
                  value={item.color}
                  label={t(`Màu đồ thị ${index + 1}`, `Graph ${index + 1} color`)}
                  onChange={(color) => updateFunction(item.id, { color })}
                />

                <span style={{ ...STYLES.label, flexShrink: 0 }}>
                  y =
                </span>

                <input
                  type="text"
                  value={item.expr}
                  placeholder={t('Ví dụ: (2x-1)/(x-1) hoặc x^3-3x+1', 'Example: (2x-1)/(x-1) or x^3-3x+1')}
                  aria-label={t(`Hàm số ${index + 1}`, `Function ${index + 1}`)}
                  aria-invalid={!item.expr.trim()}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) =>
                    updateFunction(item.id, { expr: event.target.value })
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && isValid) {
                      event.preventDefault();
                      drawGraph();
                    }
                  }}
                  style={STYLES.input}
                />

                <button
                  type="button"
                  aria-label={t(`Xóa hàm số ${index + 1}`, `Remove function ${index + 1}`)}
                  title={t('Xóa hàm số', 'Remove function')}
                  onClick={() => removeFunction(item.id)}
                  style={STYLES.iconButton}
                >
                  <Minus size={15} />
                </button>
              </div>

              {preview?.ok && (
                <div
                  style={{
                    marginLeft: 36,
                    padding: '4px 10px',
                    borderRadius: 7,
                    background: 'rgba(30, 41, 59, 0.72)',
                    border: '1px solid rgba(148, 163, 184, 0.16)',
                    color: '#e2e8f0',
                    fontSize: 14,
                    overflowX: 'auto',
                  }}
                  dangerouslySetInnerHTML={{ __html: preview.html }}
                />
              )}
            </div>
          );
        })}

        <button
          type="button"
          style={STYLES.secondaryButton}
          onClick={addFunction}
        >
          <Plus size={15} />
          {t('Thêm hàm số', 'Add Function')}
        </button>

        <p style={STYLES.hint}>
          {locale === 'en' ? (
            <>
              Press <strong>Enter</strong> to plot with formatted LaTeX. Use the <strong>Select (V)</strong> tool to drag or resize the graph from its 4 corners.
            </>
          ) : (
            <>
              Nhập xong bấm <strong>Enter</strong> để vẽ ngay với công thức LaTeX đẹp. Dùng công cụ <strong>Chọn (V)</strong> để kéo di chuyển hoặc kéo 4 góc co giãn đồ thị.
            </>
          )}
        </p>
      </div>

      <div style={STYLES.stack}>
        <span style={STYLES.label}>{t('Đồ thị mẫu', 'Sample Graphs')}</span>

        <div style={STYLES.presetGroup}>
          {GRAPH_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              style={STYLES.presetButton}
              onClick={() =>
                setFunctions(createFunctions(preset.expressions))
              }
            >
              {locale === 'en' ? preset.labelEn : preset.label}
            </button>
          ))}
        </div>
      </div>

      <div style={STYLES.parameterBox}>
        <div
          style={{
            ...STYLES.row,
            justifyContent: 'space-between',
          }}
        >
          <label htmlFor="algebra-param-m" style={STYLES.label}>
            {t('Tham số m', 'Parameter m')}
          </label>

          <output
            htmlFor="algebra-param-m"
            style={STYLES.parameterValue}
          >
            {paramM.toFixed(1)}
          </output>
        </div>

        <input
          id="algebra-param-m"
          type="range"
          min={-6}
          max={6}
          step={0.1}
          value={paramM}
          aria-label={t('Giá trị tham số m', 'Parameter m value')}
          onChange={(event) =>
            updateParameter(event.target.valueAsNumber)
          }
          style={{
            width: '100%',
            margin: 0,
            accentColor: '#60a5fa',
            cursor: 'pointer',
          }}
        />

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            color: '#94a3b8',
            fontSize: 10,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span>−6</span>
          <span>0</span>
          <span>6</span>
        </div>

        <button
          type="button"
          aria-pressed={playing}
          onClick={() => {
            mRef.current = paramM;
            setPlaying((current) => !current);
          }}
          style={{
            ...STYLES.secondaryButton,
            color: playing ? '#fcd34d' : '#86efac',
            borderColor: playing
              ? 'rgba(251, 191, 36, 0.25)'
              : 'rgba(74, 222, 128, 0.25)',
          }}
        >
          {playing ? (
            <>
              <Pause size={15} fill="currentColor" />
              {t('Dừng', 'Pause')}
            </>
          ) : (
            <>
              <Play size={15} fill="currentColor" />
              {t('Chạy m', 'Animate m')}
            </>
          )}
        </button>

        <label style={STYLES.checkbox}>
          <input
            type="checkbox"
            checked={showIntersections}
            style={STYLES.checkboxInput}
            onChange={(event) =>
              updateIntersections(event.target.checked)
            }
          />
          {t('Chấm sáng giao điểm', 'Highlight Intersections')}
        </label>
      </div>

      <button
        type="button"
        disabled={!isValid}
        onClick={drawGraph}
        style={{
          ...STYLES.primaryButton,
          opacity: isValid ? 1 : 0.45,
          cursor: isValid ? 'pointer' : 'not-allowed',
        }}
      >
        <ChartNoAxesCombined size={16} />
        {t('Vẽ / Cập nhật đồ thị', 'Plot / Update Graph')}
      </button>
    </section>
  );
}

function NumberLinePanel() {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const [expr, setExpr] = useState<string>(NUMBER_LINE_PRESETS[0]);
  const [error, setError] = useState<string | null>(null);

  function updateExpression(value: string): void {
    setExpr(value);
    setError(null);
  }

  function drawNumberLine(): void {
    setError(null);

    const expression = expr.trim();

    if (!expression) {
      setError(
        t(
          'Vui lòng nhập bất phương trình cần xét dấu.',
          'Please enter an inequality to analyze its sign.',
        ),
      );
      return;
    }

    let result: ReturnType<typeof buildSignNumberLine>;

    try {
      result = buildSignNumberLine(expression);
    } catch {
      result = null;
    }

    if (!result) {
      setError(
        t(
          'Chưa thể xét dấu biểu thức này. Hãy kiểm tra dấu ngoặc, phép toán và dấu bất phương trình.',
          'Unable to analyze this expression. Please check parentheses, operators, and the inequality sign.',
        ),
      );
      return;
    }

    const center = boardStore.getViewportCenterWorld();
    const slot = findSmartInsertRect(boardStore.getPage(), 820, 140, center);
    const item: NumberLineItem = {
      id: crypto.randomUUID(),
      kind: 'number-line',
      color: '#60a5fa',
      x: slot.x,
      y: slot.y,
      width: 800,
      expr: expression,
      roots: result.roots,
      intervals: result.intervals,
    };

    boardStore.addGeometryObjects([item]);
  }

  return (
    <section style={STYLES.section}>
      <div style={STYLES.row}>
        <h3 style={STYLES.sectionHeading}>{t('Xét dấu biểu thức', 'Sign Analysis')}</h3>
        <span style={{ ...STYLES.grade, marginLeft: 'auto' }}>
          {t('Toán 10–11', 'Grades 10–11')}
        </span>
      </div>

      <div style={STYLES.stack}>
        <label
          htmlFor="algebra-number-line-expression"
          style={STYLES.label}
        >
          {t('Bất phương trình một ẩn', 'Single-Variable Inequality')}
        </label>

        <input
          id="algebra-number-line-expression"
          type="text"
          value={expr}
          placeholder="x^2 - 3*x + 2 > 0"
          aria-invalid={error !== null}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => updateExpression(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              drawNumberLine();
            }
          }}
          style={{
            ...STYLES.input,
            borderColor: error
              ? 'rgba(248, 113, 113, 0.48)'
              : STYLES.input.border,
          }}
        />

        <p style={STYLES.hint}>
          {t(
            'Nhập đa thức hoặc phân thức theo biến x. Các nghiệm, điểm không xác định và khoảng thỏa mãn sẽ được biểu diễn trên trục số.',
            'Enter a polynomial or rational expression in x. Roots, undefined points, and solution intervals will be plotted on the number line.',
          )}
        </p>
      </div>

      <div style={STYLES.stack}>
        <span style={STYLES.label}>{t('Ví dụ SGK', 'Textbook Examples')}</span>

        {NUMBER_LINE_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => updateExpression(preset)}
            style={{
              ...STYLES.presetButton,
              width: '100%',
              textAlign: 'left',
              fontFamily: 'ui-monospace, Consolas, monospace',
              fontSize: 12,
            }}
          >
            {preset}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" style={STYLES.error}>
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </p>
      )}

      <button
        type="button"
        disabled={!expr.trim()}
        onClick={drawNumberLine}
        style={{
          ...STYLES.primaryButton,
          opacity: expr.trim() ? 1 : 0.45,
          cursor: expr.trim() ? 'pointer' : 'not-allowed',
        }}
      >
        <Minus size={17} />
        {t('Vẽ trục số xét dấu', 'Plot Sign Number Line')}
      </button>
    </section>
  );
}

function VariationTablePanel() {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const [expr, setExpr] = useState<string>('x^3 - 3x + 1');
  const [error, setError] = useState<string | null>(null);

  const prettyTex = expr.trim() ? exprToLatex(expr, { prefix: 'y = ' }) : '';
  const preview = prettyTex ? renderLatexPreviewHtml(prettyTex) : null;
  const liveAnalysis = expr.trim() ? analyzeVariationTable(expr, 0) : null;
  const derivPreview =
    liveAnalysis?.ok && liveAnalysis.derivativeLatex
      ? renderLatexPreviewHtml(`y' = ${liveAnalysis.derivativeLatex}`)
      : null;

  function drawVariation(withGraph: boolean): void {
    setError(null);
    const trimmed = expr.trim();
    if (!trimmed) {
      setError(
        t(
          'Vui lòng nhập công thức hàm số cần lập bảng biến thiên.',
          'Please enter a function to build its variation table.',
        ),
      );
      return;
    }
    const analysis = analyzeVariationTable(trimmed, 0);
    if (!analysis.ok) {
      setError(
        analysis.error ??
          t(
            'Chưa thể phân tích hàm số này. Kiểm tra lại cú pháp dấu ngoặc hoặc phép toán.',
            'Unable to analyze this function. Please check parentheses and operators.',
          ),
      );
      return;
    }

    const center = boardStore.getViewportCenterWorld();
    const tableW = 940;
    const tableH = 380;
    const slot = withGraph
      ? { x: Math.round(center.x - 840), y: Math.round(center.y - 200) }
      : findSmartInsertRect(boardStore.getPage(), tableW, tableH, center);
    const tableItem: VariationTableItem = {
      id: crypto.randomUUID(),
      kind: 'variation-table',
      color: '#3b82f6',
      x: slot.x,
      y: slot.y,
      width: withGraph ? 820 : 940,
      height: 360,
      expr: trimmed,
    };

    if (!withGraph) {
      boardStore.addGeometryObjects([tableItem]);
      boardStore.setSelectedGeoId(tableItem.id);
      return;
    }

    const graphFnId = crypto.randomUUID();
    const graphItem: AxesGraphItem = {
      id: crypto.randomUUID(),
      kind: 'axes-graph',
      color: '#94a3b8',
      originX: Math.round(center.x + 420),
      originY: Math.round(center.y),
      unitPx: 54,
      xMin: -6,
      xMax: 6,
      yMin: -5,
      yMax: 5,
      functions: [
        {
          id: graphFnId,
          expr: trimmed,
          color: '#2563eb',
        },
      ],
      paramM: 0,
      showIntersections: true,
      lesson: {
        functionId: graphFnId,
        variationTableId: tableItem.id,
        mode: {
          kind: 'tracer',
          startX: -5.4,
          endX: 5.4,
          showTangent: true,
          syncBbt: true,
        },
      },
    };

    boardStore.addGeometryObjects([tableItem, graphItem]);
    boardStore.setSelectedGeoId(tableItem.id);
  }

  return (
    <section style={STYLES.section}>
      <div style={STYLES.row}>
        <h3 style={STYLES.sectionHeading}>{t('Bảng biến thiên hàm số', 'Function Variation Table')}</h3>
        <span style={{ ...STYLES.grade, marginLeft: 'auto' }}>
          {t('Toán 10–12 SGK', 'Grades 10–12')}
        </span>
      </div>

      <div style={STYLES.stack}>
        <label htmlFor="algebra-variation-expr" style={STYLES.label}>
          {t('Hàm số y = f(x)', 'Function y = f(x)')}
        </label>

        <div style={STYLES.row}>
          <span style={{ ...STYLES.label, flexShrink: 0 }}>y =</span>
          <input
            id="algebra-variation-expr"
            type="text"
            value={expr}
            placeholder={t('Ví dụ: x^3 - 3x + 1 hoặc (2x-1)/(x-1)', 'Example: x^3 - 3x + 1 or (2x-1)/(x-1)')}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setExpr(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                drawVariation(false);
              }
            }}
            style={STYLES.input}
          />
        </div>

        {preview?.ok && (
          <div
            style={{
              padding: '7px 10px',
              borderRadius: 9,
              background: 'rgba(15, 23, 42, 0.78)',
              border: '1px solid rgba(96, 165, 250, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              color: '#f8fafc',
              fontSize: 15,
              overflowX: 'auto',
            }}
          >
            <div dangerouslySetInnerHTML={{ __html: preview.html }} />
            {derivPreview?.ok && (
              <div
                style={{ fontSize: 12.5, color: '#93c5fd', opacity: 0.92 }}
                dangerouslySetInnerHTML={{ __html: derivPreview.html }}
              />
            )}
          </div>
        )}

        <p style={STYLES.hint}>
          {locale === 'en' ? (
            <>
              Automatically computes domain, vertical asymptotes (||), extrema, signs of y&apos;, and monotonicity arrows. Press <strong>V</strong> to move or resize freely.
            </>
          ) : (
            <>
              Tự động tìm miền xác định, tiệm cận đứng (||), cực trị, dấu y&apos; và mũi tên chuẩn SGK. Kéo di chuyển &amp; co giãn tự do bằng phím <strong>V</strong>.
            </>
          )}
        </p>
      </div>

      <div style={STYLES.stack}>
        <span style={STYLES.label}>{t('Hàm chuẩn SGK THPT', 'High-School Presets')}</span>
        <div style={STYLES.presetGroup}>
          {VARIATION_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              style={STYLES.presetButton}
              onClick={() => {
                setExpr(preset.expr);
                setError(null);
              }}
            >
              {locale === 'en' ? preset.labelEn : preset.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" style={STYLES.error}>
          <AlertCircle size={15} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </p>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button
          id="algebra-draw-variation-btn"
          type="button"
          disabled={!expr.trim()}
          onClick={() => drawVariation(false)}
          style={{
            ...STYLES.primaryButton,
            opacity: expr.trim() ? 1 : 0.45,
          }}
        >
          <Table2 size={15} />
          {t('Vẽ Bảng BT', 'Variation Table')}
        </button>

        <button
          id="algebra-draw-variation-graph-btn"
          type="button"
          disabled={!expr.trim()}
          onClick={() => drawVariation(true)}
          style={{
            ...STYLES.secondaryButton,
            borderColor: 'rgba(96, 165, 250, 0.42)',
            color: '#bfdbfe',
            opacity: expr.trim() ? 1 : 0.45,
          }}
        >
          <ChartNoAxesCombined size={15} />
          {t('BBT + Đồ thị', 'Table + Graph')}
        </button>
      </div>
    </section>
  );
}

function PedagogyGraphPanel({
  graph,
  bbts,
}: {
  graph?: AxesGraphItem;
  bbts: VariationTableItem[];
}) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const pb = useGraphPlayback(graph?.id ?? null);

  const [subMode, setSubMode] = useState<'points' | 'tracer' | 'integral' | 'transform'>(
    graph?.lesson?.mode.kind ?? 'points',
  );
  const [pointPhase, setPointPhase] = useState<'points-step' | 'points-density'>('points-step');
  const [showTangent, setShowTangent] = useState(true);
  const [syncBbt, setSyncBbt] = useState(true);
  const [intA, setIntA] = useState('-2');
  const [intB, setIntB] = useState('2');
  const [intMethod, setIntMethod] = useState<GraphRiemannMethod>('mid');
  const [intN, setIntN] = useState(12);
  const [transOp, setTransOp] = useState<GraphTransformOp>('absY');
  const [shiftA, setShiftA] = useState('2');
  const [shiftB, setShiftB] = useState('1');
  const [linkedBbtId, setLinkedBbtId] = useState<string>(
    graph?.lesson?.variationTableId ?? bbts[0]?.id ?? '',
  );

  useEffect(() => {
    if (graph?.lesson?.mode.kind) {
      setSubMode(graph.lesson.mode.kind);
    }
  }, [graph?.id, graph?.lesson?.mode.kind]);

  if (!graph || graph.functions.length === 0) {
    return (
      <section style={STYLES.section}>
        <div style={STYLES.row}>
          <h3 style={STYLES.sectionHeading}>
            {t('Minh họa Đồ thị Sư phạm', 'Pedagogical Graph Studio')}
          </h3>
        </div>
        <p style={{ margin: 0, fontSize: 12.5, color: '#94a3b8', lineHeight: 1.5 }}>
          {t(
            'Chưa có đồ thị nào trên trang này. Bấm nút bên dưới để tạo nhanh đồ thị mẫu y = x² - 2x - 1 và bắt đầu minh họa ngay!',
            'No graph on this page yet. Click below to create a sample graph y = x² - 2x - 1 and start demonstrating immediately!',
          )}
        </p>
        <button
          id="pedagogy-create-sample-btn"
          type="button"
          style={STYLES.primaryButton}
          onClick={() => {
            const center = boardStore.getViewportCenterWorld();
            const slot = findSmartInsertRect(boardStore.getPage(), 760, 520, center);
            const fnId = crypto.randomUUID();
            const graphId = crypto.randomUUID();
            boardStore.addGeometryObjects([
              {
                id: graphId,
                kind: 'axes-graph',
                color: '#94a3b8',
                originX: slot.cx,
                originY: slot.cy,
                unitPx: 64,
                xMin: -5,
                xMax: 5,
                yMin: -4,
                yMax: 4,
                functions: [{ id: fnId, expr: 'x^2 - 2*x - 1', color: '#38bdf8' }],
                paramM: 0,
                showIntersections: true,
                lesson: {
                  functionId: fnId,
                  mode: { kind: 'points', startCount: 7, endCount: 150 },
                },
              },
            ]);
            graphPlaybackStore.setState(
              {
                pageId: boardStore.getPage().id,
                graphId,
                phase: 'points-step',
                value: 1,
                minVal: 0,
                maxVal: 7,
                rate: 1.1,
                playing: false,
                loop: 'none',
              },
              { immediateSync: true },
            );
          }}
        >
          {t('✨ Tạo đồ thị mẫu & Bắt đầu Dựng điểm', '✨ Create Sample Graph & Start Point Builder')}
        </button>
      </section>
    );
  }

  const targetFn =
    graph.functions.find((f) => f.id === graph.lesson?.functionId) ?? graph.functions[0]!;
  const pageId = boardStore.getPage().id;

  const applyLessonConfig = (
    modeKind: 'points' | 'tracer' | 'integral' | 'transform',
    override?: Partial<{
      pointPhase: 'points-step' | 'points-density';
      showTangent: boolean;
      syncBbt: boolean;
      a: number;
      b: number;
      n: number;
      method: GraphRiemannMethod;
      op: GraphTransformOp;
      shiftA: number;
      shiftB: number;
      bbtId: string;
    }>,
  ) => {
    setSubMode(modeKind);
    let lesson: GraphLessonConfig;

    if (modeKind === 'points') {
      const ph = override?.pointPhase ?? pointPhase;
      setPointPhase(ph);
      lesson = {
        functionId: targetFn.id,
        mode: { kind: 'points', startCount: 7, endCount: 150 },
      };
      boardStore.updateGeometryObject(graph.id, (g) =>
        g.kind === 'axes-graph' ? { ...g, lesson } : g,
      );
      graphPlaybackStore.setState(
        ph === 'points-step'
          ? {
              pageId,
              graphId: graph.id,
              phase: 'points-step',
              value: 1,
              minVal: 0,
              maxVal: 7,
              rate: 1.0,
              playing: false,
              loop: 'none',
            }
          : {
              pageId,
              graphId: graph.id,
              phase: 'points-density',
              value: 0,
              minVal: 0,
              maxVal: 1,
              rate: 0.16,
              playing: false,
              loop: 'none',
            },
        { immediateSync: true },
      );
      return;
    }

    if (modeKind === 'tracer') {
      const tan = override?.showTangent ?? showTangent;
      const sb = override?.syncBbt ?? syncBbt;
      const bbtId = override?.bbtId ?? linkedBbtId;
      const sX = graph.xMin + 0.4;
      const eX = graph.xMax - 0.4;
      lesson = {
        functionId: targetFn.id,
        variationTableId: bbtId || undefined,
        mode: {
          kind: 'tracer',
          startX: sX,
          endX: eX,
          showTangent: tan,
          syncBbt: sb,
        },
      };
      boardStore.updateGeometryObject(graph.id, (g) =>
        g.kind === 'axes-graph' ? { ...g, lesson } : g,
      );
      graphPlaybackStore.setState(
        {
          pageId,
          graphId: graph.id,
          phase: 'trace',
          value: Math.max(sX, Math.min(eX, 0)),
          minVal: sX,
          maxVal: eX,
          rate: Math.max(0.8, (eX - sX) / 8),
          playing: false,
          loop: 'bounce',
        },
        { immediateSync: true },
      );
      return;
    }

    if (modeKind === 'integral') {
      const aNum = override?.a ?? (Number(intA) || -2);
      const bNum = override?.b ?? (Number(intB) || 2);
      const nNum = override?.n ?? intN;
      const meth = override?.method ?? intMethod;
      lesson = {
        functionId: targetFn.id,
        mode: { kind: 'integral', a: aNum, b: bNum, n: nNum, method: meth },
      };
      boardStore.updateGeometryObject(graph.id, (g) =>
        g.kind === 'axes-graph' ? { ...g, lesson } : g,
      );
      graphPlaybackStore.setState(
        {
          pageId,
          graphId: graph.id,
          phase: 'integral-n',
          value: nNum,
          minVal: 4,
          maxVal: 120,
          rate: 16,
          playing: false,
          loop: 'none',
        },
        { immediateSync: true },
      );
      return;
    }

    const op = override?.op ?? transOp;
    const sa = override?.shiftA ?? (Number(shiftA) || 2);
    const sbShift = override?.shiftB ?? (Number(shiftB) || 1);
    lesson = {
      functionId: targetFn.id,
      mode: { kind: 'transform', op, shiftA: sa, shiftB: sbShift },
    };
    boardStore.updateGeometryObject(graph.id, (g) =>
      g.kind === 'axes-graph' ? { ...g, lesson } : g,
    );
    graphPlaybackStore.setState(
      {
        pageId,
        graphId: graph.id,
        phase: 'morph',
        value: 0,
        minVal: 0,
        maxVal: 1,
        rate: 0.35,
        playing: false,
        loop: 'none',
      },
      { immediateSync: true },
    );
  };

  const exitPedagogyMode = () => {
    graphPlaybackStore.clear(graph.id);
    boardStore.updateGeometryObject(graph.id, (g) =>
      g.kind === 'axes-graph' ? { ...g, lesson: undefined } : g,
    );
  };

  const liveVal = pb ? graphPlaybackStore.evaluateValue(pb) : 0;

  return (
    <section style={STYLES.section}>
      <div style={STYLES.row}>
        <h3 style={STYLES.sectionHeading}>
          {t('✨ Minh họa Đồ thị Sư phạm', '✨ Pedagogical Graph Studio')}
        </h3>
        {graph.lesson && (
          <button
            id="pedagogy-exit-btn"
            type="button"
            onClick={exitPedagogyMode}
            style={{
              ...STYLES.smallButton,
              marginLeft: 'auto',
              fontSize: 11,
              background: '#1e293b',
              color: '#e2e8f0',
              borderColor: 'rgba(148,163,184,0.35)',
            }}
          >
            {t('Đồ thị thường', 'Normal Mode')}
          </button>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
        {(
          [
            ['points', 'Dựng điểm → Đường cong', 'Points → Curve'],
            ['tracer', "Tiếp tuyến f'(x) & BBT", "Tangent f'(x) & BBT"],
            ['integral', 'Tích phân Riemann', 'Riemann Integral'],
            ['transform', 'Biến đổi |f(x)| / f(|x|)', 'Transform |f(x)|'],
          ] as const
        ).map(([mKey, lv, le]) => {
          const active = graph.lesson?.mode.kind === mKey || (!graph.lesson && subMode === mKey);
          return (
            <button
              key={mKey}
              id={`pedagogy-mode-${mKey}`}
              type="button"
              aria-pressed={active}
              onClick={() => applyLessonConfig(mKey)}
              style={{
                ...STYLES.smallButton,
                background: active ? '#2563eb' : '#1e293b',
                borderColor: active ? '#60a5fa' : 'rgba(148,163,184,0.24)',
                color: '#f8fafc',
                fontWeight: active ? 700 : 500,
              }}
            >
              {locale === 'en' ? le : lv}
            </button>
          );
        })}
      </div>

      {subMode === 'points' && (
        <div style={STYLES.stack}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              id="pedagogy-points-step-tab"
              type="button"
              onClick={() => applyLessonConfig('points', { pointPhase: 'points-step' })}
              style={{
                ...STYLES.smallButton,
                background: pointPhase === 'points-step' ? '#0f766e' : '#1e293b',
              }}
            >
              {t('1. Chấm từng điểm', '1. Step Points')}
            </button>
            <button
              id="pedagogy-points-density-tab"
              type="button"
              onClick={() => applyLessonConfig('points', { pointPhase: 'points-density' })}
              style={{
                ...STYLES.smallButton,
                background: pointPhase === 'points-density' ? '#0f766e' : '#1e293b',
              }}
            >
              {t('2. Tăng mật độ → ∞', '2. Density → ∞')}
            </button>
          </div>

          {pointPhase === 'points-step' ? (
            <div style={STYLES.row}>
              <button
                id="pedagogy-next-point-btn"
                type="button"
                style={{ ...STYLES.primaryButton, flex: 1 }}
                onClick={() => {
                  if (graph.lesson?.mode.kind !== 'points') applyLessonConfig('points', { pointPhase: 'points-step' });
                  const cur = graphPlaybackStore.get(graph.id);
                  const nextV = Math.min(7, Math.floor((cur ? graphPlaybackStore.evaluateValue(cur) : 0) + 1));
                  graphPlaybackStore.setState(
                    {
                      pageId,
                      graphId: graph.id,
                      phase: 'points-step',
                      value: nextV,
                      minVal: 0,
                      maxVal: 7,
                      rate: 1.0,
                      playing: false,
                      loop: 'none',
                    },
                    { immediateSync: true },
                  );
                }}
              >
                {t('+ Chấm điểm tiếp theo', '+ Plot Next Point')}
              </button>
            </div>
          ) : (
            <div style={STYLES.stack}>
              <div style={STYLES.row}>
                <span style={STYLES.label}>{t('Mật độ (5 → 150 → Đường cong)', 'Density (5 → 150 → Curve)')}</span>
                <span style={{ marginLeft: 'auto', fontSize: 12, color: '#38bdf8', fontWeight: 700 }}>
                  {Math.round(liveVal * 100)}%
                </span>
              </div>
              <input
                id="pedagogy-density-slider"
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={pb?.phase === 'points-density' ? liveVal : 0}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  graphPlaybackStore.setState({
                    pageId,
                    graphId: graph.id,
                    phase: 'points-density',
                    value: v,
                    minVal: 0,
                    maxVal: 1,
                    rate: 0.16,
                    playing: false,
                    loop: 'none',
                  });
                }}
              />
            </div>
          )}
        </div>
      )}

      {subMode === 'tracer' && (
        <div style={STYLES.stack}>
          <div style={STYLES.row}>
            <span style={STYLES.label}>{t('Hoành độ điểm M (x₀)', 'Tracer Point x₀')}</span>
            <span style={{ marginLeft: 'auto', fontSize: 12, color: '#fbbf24', fontWeight: 700 }}>
              x = {liveVal.toFixed(2)}
            </span>
          </div>
          <input
            id="pedagogy-tracer-slider"
            type="range"
            min={graph.xMin + 0.4}
            max={graph.xMax - 0.4}
            step={0.02}
            value={pb?.phase === 'trace' ? liveVal : 0}
            onChange={(e) => {
              const v = Number(e.target.value);
              graphPlaybackStore.setState({
                pageId,
                graphId: graph.id,
                phase: 'trace',
                value: v,
                minVal: graph.xMin + 0.4,
                maxVal: graph.xMax - 0.4,
                rate: 1.1,
                playing: false,
                loop: 'bounce',
              });
            }}
          />
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showTangent}
                onChange={(e) => {
                  const v = e.target.checked;
                  setShowTangent(v);
                  applyLessonConfig('tracer', { showTangent: v });
                }}
              />
              {t("Tiếp tuyến f'(x)", "Tangent f'(x)")}
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={syncBbt}
                onChange={(e) => {
                  const v = e.target.checked;
                  setSyncBbt(v);
                  applyLessonConfig('tracer', { syncBbt: v });
                }}
              />
              {t('Đồng bộ BBT', 'Sync BBT')}
            </label>
          </div>
          {syncBbt && bbts.length > 0 && (
            <select
              value={linkedBbtId}
              onChange={(e) => {
                setLinkedBbtId(e.target.value);
                applyLessonConfig('tracer', { bbtId: e.target.value });
              }}
              style={{ ...STYLES.input, fontFamily: 'inherit', fontSize: 12 }}
            >
              <option value="">{t('Tự ghép BBT cùng hàm số', 'Auto-link matching BBT')}</option>
              {bbts.map((b, i) => (
                <option key={b.id} value={b.id}>
                  BBT #{i + 1}: y = {b.expr}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {subMode === 'integral' && (
        <div style={STYLES.stack}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <label style={STYLES.stack}>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>{t('Cận dưới a', 'Lower bound a')}</span>
              <input
                type="number"
                step="0.5"
                value={intA}
                onChange={(e) => {
                  setIntA(e.target.value);
                  const num = Number(e.target.value);
                  if (Number.isFinite(num)) applyLessonConfig('integral', { a: num });
                }}
                style={STYLES.input}
              />
            </label>
            <label style={STYLES.stack}>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>{t('Cận trên b', 'Upper bound b')}</span>
              <input
                type="number"
                step="0.5"
                value={intB}
                onChange={(e) => {
                  setIntB(e.target.value);
                  const num = Number(e.target.value);
                  if (Number.isFinite(num)) applyLessonConfig('integral', { b: num });
                }}
                style={STYLES.input}
              />
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
            {(
              [
                ['left', 'Trái', 'Left'],
                ['mid', 'Giữa', 'Mid'],
                ['right', 'Phải', 'Right'],
                ['trapezoid', 'Thang', 'Trap'],
              ] as const
            ).map(([m, lv, le]) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setIntMethod(m);
                  applyLessonConfig('integral', { method: m });
                }}
                style={{
                  ...STYLES.smallButton,
                  padding: '5px 4px',
                  fontSize: 11,
                  background: intMethod === m ? '#059669' : '#1e293b',
                }}
              >
                {locale === 'en' ? le : lv}
              </button>
            ))}
          </div>
          <div style={STYLES.row}>
            <span style={STYLES.label}>{t('Số hình chữ nhật n', 'Rectangles n')}</span>
            <span style={{ marginLeft: 'auto', fontSize: 12, color: '#34d399', fontWeight: 700 }}>
              n = {Math.round(pb?.phase === 'integral-n' ? liveVal : intN)}
            </span>
          </div>
          <input
            id="pedagogy-integral-slider"
            type="range"
            min={4}
            max={120}
            step={1}
            value={Math.round(pb?.phase === 'integral-n' ? liveVal : intN)}
            onChange={(e) => {
              const n = Number(e.target.value);
              setIntN(n);
              graphPlaybackStore.setState({
                pageId,
                graphId: graph.id,
                phase: 'integral-n',
                value: n,
                minVal: 4,
                maxVal: 120,
                rate: 16,
                playing: false,
                loop: 'none',
              });
            }}
          />
        </div>
      )}

      {subMode === 'transform' && (
        <div style={STYLES.stack}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
            {(
              [
                ['absY', '|f(x)|'],
                ['absX', 'f(|x|)'],
                ['translate', 'f(x-a)+b'],
              ] as const
            ).map(([op, lbl]) => (
              <button
                key={op}
                id={`pedagogy-trans-${op}`}
                type="button"
                onClick={() => {
                  setTransOp(op);
                  applyLessonConfig('transform', { op });
                }}
                style={{
                  ...STYLES.smallButton,
                  background: transOp === op ? '#db2777' : '#1e293b',
                  fontWeight: 700,
                }}
              >
                {lbl}
              </button>
            ))}
          </div>
          {transOp === 'translate' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <label style={STYLES.stack}>
                <span style={{ fontSize: 11, color: '#94a3b8' }}>a (Ox)</span>
                <input
                  type="number"
                  step="0.5"
                  value={shiftA}
                  onChange={(e) => {
                    setShiftA(e.target.value);
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) applyLessonConfig('transform', { shiftA: n });
                  }}
                  style={STYLES.input}
                />
              </label>
              <label style={STYLES.stack}>
                <span style={{ fontSize: 11, color: '#94a3b8' }}>b (Oy)</span>
                <input
                  type="number"
                  step="0.5"
                  value={shiftB}
                  onChange={(e) => {
                    setShiftB(e.target.value);
                    const n = Number(e.target.value);
                    if (Number.isFinite(n)) applyLessonConfig('transform', { shiftB: n });
                  }}
                  style={STYLES.input}
                />
              </label>
            </div>
          )}
          <div style={STYLES.row}>
            <span style={STYLES.label}>{t('Tiến trình biến đổi', 'Morph Progress')}</span>
            <span style={{ marginLeft: 'auto', fontSize: 12, color: '#f472b6', fontWeight: 700 }}>
              {Math.round((pb?.phase === 'morph' ? liveVal : 0) * 100)}%
            </span>
          </div>
          <input
            id="pedagogy-morph-slider"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={pb?.phase === 'morph' ? liveVal : 0}
            onChange={(e) => {
              const v = Number(e.target.value);
              graphPlaybackStore.setState({
                pageId,
                graphId: graph.id,
                phase: 'morph',
                value: v,
                minVal: 0,
                maxVal: 1,
                rate: 0.35,
                playing: false,
                loop: 'none',
              });
            }}
          />
        </div>
      )}

      <div
        style={{
          position: 'sticky',
          bottom: 0,
          display: 'grid',
          gridTemplateColumns: '1.4fr 1fr',
          gap: 6,
          paddingTop: 8,
          borderTop: '1px solid rgba(148,163,184,0.2)',
          background: 'rgba(15, 23, 42, 0.96)',
        }}
      >
        <button
          id="pedagogy-play-btn"
          type="button"
          style={STYLES.primaryButton}
          onClick={() => {
            if (!graph.lesson || graph.lesson.mode.kind !== subMode) {
              applyLessonConfig(subMode);
            }
            const defaultRate =
              subMode === 'points'
                ? pointPhase === 'points-step'
                  ? 0.9
                  : 0.18
                : subMode === 'tracer'
                  ? 1.15
                  : subMode === 'integral'
                    ? 16
                    : 0.38;
            graphPlaybackStore.togglePlay(graph.id, defaultRate);
          }}
        >
          {pb?.playing ? <Pause size={15} /> : <Play size={15} />}
          {pb?.playing ? t('Tạm dừng', 'Pause') : t('Chạy minh họa', 'Play Demo')}
        </button>

        <button
          id="pedagogy-reset-btn"
          type="button"
          style={{
            ...STYLES.smallButton,
            background: '#1e293b',
            color: '#f8fafc',
            borderColor: 'rgba(148,163,184,0.35)',
          }}
          onClick={() => applyLessonConfig(subMode)}
        >
          {t('↺ Đặt lại', '↺ Reset')}
        </button>
      </div>
    </section>
  );
}

function AlgebraDockContent({
  onClose,
  snapshot,
}: Omit<AlgebraDockProps, 'open'>) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const [tab, setTab] = useState<AlgebraTab>('graph');
  const [selectedGraphId, setSelectedGraphId] = useState<string | null>(
    null,
  );

  const activePage =
    snapshot.document.pages[snapshot.document.activePageIndex] ??
    snapshot.document.pages[0];

  const objects = activePage?.geometryObjects ?? [];

  const systems = objects.filter(
    (item): item is InequalitySystemItem =>
      item.kind === 'inequality-system',
  );

  const graphs = objects.filter(
    (item): item is AxesGraphItem =>
      item.kind === 'axes-graph',
  );

  const bbts = objects.filter(
    (item): item is VariationTableItem =>
      item.kind === 'variation-table',
  );

  const activeSystem = systems[systems.length - 1];

  const activeGraph =
    graphs.find((graph) => graph.id === selectedGraphId) ??
    graphs[graphs.length - 1];

  return (
    <aside
      className="algebra-dock glass-panel"
      style={STYLES.panel}
      aria-label={t('Đại số và giải tích trực quan', 'Visual Algebra and Calculus')}
    >
      <header style={STYLES.header}>
        <h2 style={STYLES.title}>
          {t('Đại số & Giải tích trực quan', 'Visual Algebra & Calculus')}
        </h2>

        <button
          type="button"
          aria-label={t('Đóng bảng đại số', 'Close algebra panel')}
          title={t('Đóng', 'Close')}
          onClick={onClose}
          style={STYLES.iconButton}
        >
          <X size={18} />
        </button>
      </header>

      <div
        role="tablist"
        aria-label={t('Công cụ đại số', 'Algebra tools')}
        style={STYLES.tabs}
      >
        {TABS.map((item) => (
          <button
            key={item.value}
            id={`algebra-tab-${item.value}`}
            type="button"
            role="tab"
            aria-selected={tab === item.value}
            aria-controls={`algebra-panel-${item.value}`}
            onClick={() => setTab(item.value)}
            style={{
              ...STYLES.tab,
              ...(tab === item.value ? STYLES.activeTab : {}),
            }}
          >
            {locale === 'en' ? item.labelEn : item.label}
          </button>
        ))}
      </div>

      <div
        id="algebra-panel-inequalities"
        role="tabpanel"
        aria-labelledby="algebra-tab-inequalities"
        hidden={tab !== 'inequalities'}
      >
        <InequalityPanel
          key={activeSystem?.id ?? 'new-system'}
          system={activeSystem}
        />
      </div>

      <div
        id="algebra-panel-graph"
        role="tabpanel"
        aria-labelledby="algebra-tab-graph"
        hidden={tab !== 'graph'}
      >
        {graphs.length > 1 && (
          <div style={{ ...STYLES.stack, marginBottom: 12 }}>
            <label htmlFor="algebra-active-graph" style={STYLES.label}>
              {t('Hệ trục đang chỉnh sửa', 'Active Coordinate System')}
            </label>

            <select
              id="algebra-active-graph"
              value={activeGraph?.id ?? ''}
              onChange={(event) =>
                setSelectedGraphId(event.target.value)
              }
              style={{
                ...STYLES.input,
                fontFamily: 'inherit',
              }}
            >
              {graphs.map((graph, index) => (
                <option key={graph.id} value={graph.id}>
                  {t(`Hệ trục ${index + 1}`, `Axes ${index + 1}`)}
                  {graph.functions[0]
                    ? ` · y = ${graph.functions[0].expr}`
                    : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <GraphPanel
          key={activeGraph?.id ?? 'new-graph'}
          graph={activeGraph}
          visible={tab === 'graph'}
        />
      </div>

      <div
        id="algebra-panel-pedagogy"
        role="tabpanel"
        aria-labelledby="algebra-tab-pedagogy"
        hidden={tab !== 'pedagogy'}
      >
        <PedagogyGraphPanel graph={activeGraph} bbts={bbts} />
      </div>

      <div
        id="algebra-panel-variation"
        role="tabpanel"
        aria-labelledby="algebra-tab-variation"
        hidden={tab !== 'variation'}
      >
        <VariationTablePanel />
      </div>

      <div
        id="algebra-panel-number-line"
        role="tabpanel"
        aria-labelledby="algebra-tab-number-line"
        hidden={tab !== 'number-line'}
      >
        <NumberLinePanel />
      </div>
    </aside>
  );
}

export function AlgebraDock({
  open,
  onClose,
  snapshot,
}: AlgebraDockProps) {
  if (!open) return null;

  const activePage =
    snapshot.document.pages[snapshot.document.activePageIndex] ??
    snapshot.document.pages[0];

  return (
    <AlgebraDockContent
      key={activePage?.id ?? 'page'}
      onClose={onClose}
      snapshot={snapshot}
    />
  );
}

export default AlgebraDock;