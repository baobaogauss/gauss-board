import { useState, type CSSProperties } from 'react';
import {
  Circle,
  Compass,
  ExternalLink,
  Ruler,
  Shapes,
  Triangle,
  X,
  type LucideIcon,
} from 'lucide-react';

import { useLocale, tr } from '../core/i18n';
import { boardStore, type BoardStoreSnapshot } from '../core/store';
import type {
  GeometryToolMode,
  MathInstrumentsState,
} from '../core/types';

interface GeometryDockProps {
  open: boolean;
  onClose: () => void;
  snapshot: BoardStoreSnapshot;
  onOpenGeoGebra: () => void;
  onAddAxesGraph: (expr: string) => void;
}

interface GeometryModeOption {
  mode: GeometryToolMode;
  label: string;
  labelEn: string;
  hint: string;
  hintEn: string;
}

const GEOMETRY_MODES: readonly GeometryModeOption[] = [
  { mode: 'move', label: 'Kéo điểm', labelEn: 'Move Point', hint: 'Kéo điểm tự do hoặc điểm trượt để hình chạy động.', hintEn: 'Drag a free or sliding point to animate the figure.' },
  { mode: 'rename', label: 'Đổi tên điểm', labelEn: 'Rename Point', hint: 'Bấm vào bất kỳ điểm nào để đổi tên (vd: A → M, G, H...).', hintEn: 'Click any point to rename it (e.g., A → M, G, H...).' },
  { mode: 'point', label: 'Điểm tự do', labelEn: 'Free Point', hint: 'Chạm vào bảng để tạo điểm mới.', hintEn: 'Click on the board to create a new point.' },
  { mode: 'point-on-object', label: 'Điểm trượt', labelEn: 'Point on Object', hint: 'Bấm lên đoạn thẳng, đường thẳng hoặc đường tròn để gắn điểm trượt.', hintEn: 'Click on a segment, line, or circle to attach a sliding point.' },
  { mode: 'trace-locus', label: 'Quỹ tích (Vết)', labelEn: 'Locus Trace', hint: 'Bấm vào điểm phụ thuộc để bật/tắt đường quỹ tích khi di chuyển.', hintEn: 'Click a dependent point to toggle its locus trace while moving.' },
  { mode: 'segment', label: 'Đoạn thẳng', labelEn: 'Segment', hint: 'Chọn 2 điểm để dựng đoạn thẳng.', hintEn: 'Select 2 points to construct a segment.' },
  { mode: 'segment-fixed', label: 'Đoạn dài (cm)', labelEn: 'Fixed Segment', hint: 'Nhập độ dài cm, bấm điểm đầu rồi bấm hướng để dựng đoạn thẳng đúng độ dài.', hintEn: 'Enter length in cm, click start point, then click direction.' },
  { mode: 'ray', label: 'Tia (Ray)', labelEn: 'Ray', hint: 'Chọn điểm gốc rồi chọn điểm định hướng để dựng tia kéo dài 1 phía.', hintEn: 'Select origin point then direction point to construct a ray.' },
  { mode: 'vector', label: 'Vectơ (Mũi tên)', labelEn: 'Vector', hint: 'Chọn điểm đầu và điểm cuối để dựng vectơ có mũi tên.', hintEn: 'Select start and end points to construct a vector.' },
  { mode: 'line', label: 'Đường thẳng', labelEn: 'Line', hint: 'Chọn 2 điểm để dựng đường thẳng.', hintEn: 'Select 2 points to construct a line.' },
  { mode: 'midpoint', label: 'Trung điểm', labelEn: 'Midpoint', hint: 'Chọn 2 điểm (hoặc 1 đoạn thẳng) để dựng trung điểm.', hintEn: 'Select 2 points (or 1 segment) to construct the midpoint.' },
  { mode: 'perpendicular', label: 'Vuông góc', labelEn: 'Perpendicular', hint: 'Chọn 1 điểm và 1 đường thẳng để dựng đường vuông góc.', hintEn: 'Select 1 point and 1 line to construct a perpendicular line.' },
  { mode: 'parallel', label: 'Song song', labelEn: 'Parallel', hint: 'Chọn 1 điểm và 1 đường thẳng để dựng đường song song.', hintEn: 'Select 1 point and 1 line to construct a parallel line.' },
  { mode: 'perp-bisector', label: 'Trung trực', labelEn: 'Perp. Bisector', hint: 'Chọn 2 điểm hoặc 1 đoạn thẳng để dựng đường trung trực.', hintEn: 'Select 2 points or 1 segment to construct the perpendicular bisector.' },
  { mode: 'angle-fixed', label: 'Góc cho trước α°', labelEn: 'Fixed Angle α°', hint: 'Nhập số đo góc α°, chọn điểm A (cạnh) rồi chọn đỉnh B để dựng góc ABC = α°.', hintEn: 'Enter angle α°, select leg point A then vertex B to construct ∠ABC = α°.' },
  { mode: 'angle-bisector', label: 'Phân giác góc', labelEn: 'Angle Bisector', hint: 'Chọn lần lượt 3 điểm A, B, C để dựng tia phân giác góc B.', hintEn: 'Select 3 points A, B, C in order to construct the bisector of ∠B.' },
  { mode: 'sym-point', label: 'Đối xứng tâm', labelEn: 'Point Symmetry', hint: 'Chọn điểm cần đối xứng, sau đó chọn tâm đối xứng.', hintEn: 'Select the point to reflect, then select the center of symmetry.' },
  { mode: 'sym-line', label: 'Đối xứng trục', labelEn: 'Line Symmetry', hint: 'Chọn điểm cần đối xứng, sau đó chọn trục đối xứng.', hintEn: 'Select the point to reflect, then select the axis of symmetry.' },
  { mode: 'circle', label: 'Đường tròn', labelEn: 'Circle', hint: 'Chọn tâm và một điểm nằm trên đường tròn.', hintEn: 'Select center and a point on the circle.' },
  { mode: 'circle-radius', label: 'ĐTròn (Tâm, R)', labelEn: 'Circle (Center, R)', hint: 'Nhập bán kính R (cm) rồi bấm chọn tâm O để dựng đường tròn (O; R).', hintEn: 'Enter radius R (cm) then click center O to construct circle (O; R).' },
  { mode: 'circumcircle', label: 'ĐTròn ngoại tiếp', labelEn: 'Circumcircle', hint: 'Chọn 3 điểm không thẳng hàng để dựng đường tròn ngoại tiếp.', hintEn: 'Select 3 non-collinear points to construct the circumcircle.' },
  { mode: 'incircle', label: 'ĐTròn nội tiếp', labelEn: 'Incircle', hint: 'Chọn 3 đỉnh tam giác A, B, C để dựng đường tròn nội tiếp.', hintEn: 'Select 3 triangle vertices A, B, C to construct the incircle.' },
  { mode: 'tangent', label: 'Tiếp tuyến ĐTròn', labelEn: 'Tangent Line', hint: 'Chọn 1 điểm M và 1 đường tròn (O) để dựng tiếp tuyến chính xác.', hintEn: 'Select a point M and a circle (O) to construct exact tangent lines.' },
  { mode: 'intersection', label: 'Giao điểm', labelEn: 'Intersection', hint: 'Chọn 2 đối tượng hình học để xác định giao điểm.', hintEn: 'Select 2 geometric objects to find their intersection.' },
  { mode: 'regular-polygon', label: 'Đa giác đều', labelEn: 'Regular Polygon', hint: 'Chọn số cạnh, sau đó chọn 2 đỉnh liên tiếp.', hintEn: 'Choose the number of sides, then select 2 consecutive vertices.' },
  { mode: 'polygon', label: 'Đa giác tô màu', labelEn: 'Filled Polygon', hint: 'Bấm lần lượt các đỉnh A, B, C... rồi bấm lại đỉnh A để khép kín đa giác.', hintEn: 'Click vertices A, B, C... in order, then click A again to close.' },
  { mode: 'angle-measure', label: 'Đo cung góc', labelEn: 'Measure Angle', hint: 'Chọn 3 điểm A, B, C để tô cung và đo góc B theo độ.', hintEn: 'Select 3 points A, B, C to draw the arc and measure ∠B in degrees.' },
  { mode: 'measure-length', label: 'Đo độ dài', labelEn: 'Measure Length', hint: 'Chọn 2 điểm (hoặc 1 đoạn thẳng) để hiện độ dài cm.', hintEn: 'Select 2 points (or 1 segment) to display length in cm.' },
  { mode: 'toggle-dashed', label: 'Đảo nét đứt/liền', labelEn: 'Dashed / Solid', hint: 'Bấm vào bất kỳ đoạn, đường hoặc đường tròn để đổi nét đứt/liền.', hintEn: 'Click any segment, line, or circle to toggle dashed/solid style.' },
  { mode: 'toggle-hidden', label: 'Ẩn/Hiện hình', labelEn: 'Hide / Show', hint: 'Bấm vào đường phụ / đường tròn / điểm để ẩn đi mà KHÔNG xóa mất giao điểm; bấm lại nét mờ để hiện lại.', hintEn: 'Click an auxiliary line/circle/point to hide it WITHOUT deleting intersections; click the ghost outline to unhide.' },
  { mode: 'axes-graph', label: 'Hệ trục & Đồ thị', labelEn: 'Axes & Graph', hint: 'Nhập hàm số rồi nhấn Vẽ đồ thị.', hintEn: 'Enter a function expression and click Plot Graph.' },
];

const POLYGON_PRESETS = [
  { sides: 3, label: '3 (Tam giác đều)', labelEn: '3 (Equilateral)' },
  { sides: 4, label: '4 (Hình vuông)', labelEn: '4 (Square)' },
  { sides: 5, label: '5', labelEn: '5' },
  { sides: 6, label: '6', labelEn: '6' },
] as const;

const GRAPH_PRESETS = [
  'x^2 - 2*x - 3',
  'sin(x)',
  '(2*x+1)/(x-1)',
  'sqrt(x)',
] as const;

const INSTRUMENTS: ReadonlyArray<{
  key: keyof MathInstrumentsState;
  label: string;
  labelEn: string;
  icon: LucideIcon;
}> = [
  { key: 'ruler', label: 'Thước kẻ', labelEn: 'Ruler', icon: Ruler },
  { key: 'setSquare', label: 'Ê-ke', labelEn: 'Set Square', icon: Triangle },
  { key: 'protractor', label: 'Thước đo góc', labelEn: 'Protractor', icon: Circle },
  { key: 'compass', label: 'Compa', labelEn: 'Compass', icon: Compass },
];

const GEO_COLORS = [
  { value: '#f8fafc', label: 'Trắng phấn', labelEn: 'Chalk White' },
  { value: '#1d4ed8', label: 'Xanh dương', labelEn: 'Blue' },
  { value: '#dc2626', label: 'Đỏ', labelEn: 'Red' },
  { value: '#16a34a', label: 'Xanh lá', labelEn: 'Green' },
  { value: '#d97706', label: 'Cam', labelEn: 'Orange' },
  { value: '#0f172a', label: 'Đen', labelEn: 'Black' },
] as const;

const dockStyle: CSSProperties = {
  position: 'fixed',
  top: 64,
  left: 12,
  zIndex: 40,
  width: 'calc(100vw - 24px)',
  maxWidth: 360,
  maxHeight: 'calc(100vh - 82px)',
  boxSizing: 'border-box',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  background: '#ffffff',
  color: '#0f172a',
  border: '1px solid #e2e8f0',
  borderRadius: 14,
  boxShadow: '0 12px 36px rgba(15, 23, 42, 0.16)',
  fontSize: 13,
};

const headerStyle: CSSProperties = {
  position: 'sticky',
  top: 0,
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  padding: '12px 14px',
  background: '#ffffff',
  borderBottom: '1px solid #e2e8f0',
};

const sectionStyle: CSSProperties = {
  padding: '12px 14px',
  borderBottom: '1px solid #e2e8f0',
};

const sectionTitleStyle: CSSProperties = {
  margin: '0 0 10px',
  fontSize: 12,
  fontWeight: 700,
  color: '#475569',
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  gap: 6,
};

const inputStyle: CSSProperties = {
  boxSizing: 'border-box',
  minWidth: 0,
  padding: '9px 10px',
  background: '#ffffff',
  color: '#0f172a',
  border: '1px solid #cbd5e1',
  borderRadius: 7,
  font: 'inherit',
};

const optionsStyle: CSSProperties = {
  display: 'grid',
  gap: 8,
  marginTop: 10,
  padding: 10,
  background: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: 8,
};

function buttonStyle(active = false): CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 34,
    padding: '7px 9px',
    background: active ? '#dbeafe' : '#f8fafc',
    color: active ? '#1d4ed8' : '#334155',
    border: `1px solid ${active ? '#60a5fa' : '#e2e8f0'}`,
    borderRadius: 8,
    font: 'inherit',
    fontWeight: 600,
    textAlign: 'center',
    cursor: 'pointer',
  };
}

export function GeometryDock({
  open,
  onClose,
  snapshot,
  onOpenGeoGebra,
  onAddAxesGraph,
}: GeometryDockProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const [polygonSidesDraft, setPolygonSidesDraft] = useState<string | null>(null);

  if (!open) return null;

  const { toolSettings, instruments } = snapshot;
  const {
    geoMode,
    regularPolygonSides,
    geoFixedAngleDeg,
    geoFixedAngleClockwise,
    geoFixedLengthCm,
    geoFixedRadiusCm,
    graphExpr,
    snapToInstruments,
  } = toolSettings;

  const activeMode = GEOMETRY_MODES.find(({ mode }) => mode === geoMode);
  const graphExprIsEmpty = !graphExpr.trim();

  function selectMode(mode: GeometryToolMode): void {
    boardStore.updateToolSettings({
      activeToolId: 'geometry',
      geoMode: mode,
    });
  }

  function selectPolygonSides(sides: number): void {
    setPolygonSidesDraft(null);
    boardStore.updateToolSettings({ regularPolygonSides: sides });
  }

  function toggleInstrument(key: keyof MathInstrumentsState): void {
    const nextVisible = !instruments[key].visible;
    if (!nextVisible) {
      boardStore.updateInstruments({
        [key]: {
          ...instruments[key],
          visible: false,
        },
      });
      return;
    }

    const center = boardStore.getViewportCenterWorld();
    if (key === 'ruler') {
      boardStore.updateInstruments({
        ruler: {
          ...instruments.ruler,
          visible: true,
          x: Math.round(center.x - instruments.ruler.length / 2),
          y: Math.round(center.y - 36),
        },
      });
    } else if (key === 'setSquare') {
      boardStore.updateInstruments({
        setSquare: {
          ...instruments.setSquare,
          visible: true,
          x: Math.round(center.x - 140),
          y: Math.round(center.y - 140),
        },
      });
    } else if (key === 'protractor') {
      boardStore.updateInstruments({
        protractor: {
          ...instruments.protractor,
          visible: true,
          x: Math.round(center.x),
          y: Math.round(center.y + 40),
        },
      });
    } else {
      boardStore.updateInstruments({
        compass: {
          ...instruments.compass,
          visible: true,
          cx: Math.round(center.x),
          cy: Math.round(center.y),
        },
      });
    }
  }

  return (
    <aside
      className="geometry-dock"
      aria-label={t('Hình học và dụng cụ đo', 'Geometry and measuring instruments')}
      style={dockStyle}
    >
      <header className="geometry-dock-header" style={headerStyle}>
        <h2
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            margin: 0,
            fontSize: 14,
            fontWeight: 700,
          }}
        >
          <Shapes size={19} color="#2563eb" aria-hidden="true" />
          {t('Hình học & Dụng cụ đo', 'Geometry & Instruments')}
        </h2>

        <button
          type="button"
          title={t('Đóng', 'Close')}
          aria-label={t('Đóng bảng công cụ hình học', 'Close geometry panel')}
          onClick={onClose}
          style={{ ...buttonStyle(), padding: 6 }}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>

      <section style={sectionStyle}>
        <h3 style={sectionTitleStyle}>
          {t('Màu nét hình học 2D', '2D Geometry Color')}
        </h3>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {GEO_COLORS.map(({ value, label, labelEn }) => {
            const active =
              toolSettings.geoColor.toLowerCase() === value.toLowerCase();
            const colorLabel = locale === 'en' ? labelEn : label;
            return (
              <button
                key={value}
                type="button"
                title={colorLabel}
                aria-label={t(`Màu hình 2D ${label}`, `2D color ${labelEn}`)}
                aria-pressed={active}
                onClick={() => boardStore.updateToolSettings({ geoColor: value })}
                style={{
                  width: 24,
                  height: 24,
                  padding: 0,
                  borderRadius: '50%',
                  background: value,
                  border: active ? '2px solid #2563eb' : '1px solid #cbd5e1',
                  boxShadow: active ? '0 0 0 2px #93c5fd' : 'none',
                  cursor: 'pointer',
                }}
              />
            );
          })}
          <input
            type="color"
            value={
              /^#[0-9a-f]{6}$/i.test(toolSettings.geoColor)
                ? toolSettings.geoColor
                : '#f8fafc'
            }
            title={t('Chọn màu hình 2D tùy ý', 'Pick custom 2D color')}
            aria-label={t('Chọn màu hình 2D tùy ý', 'Pick custom 2D color')}
            onChange={(e) =>
              boardStore.updateToolSettings({ geoColor: e.target.value })
            }
            style={{
              width: 28,
              height: 26,
              padding: 1,
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              cursor: 'pointer',
            }}
          />
        </div>
      </section>

      <section style={sectionStyle}>
        <h3 style={sectionTitleStyle}>
          {t('Hình học động (chuẩn GeoGebra)', 'Dynamic Geometry (GeoGebra-style)')}
        </h3>

        <div className="geometry-dock-grid" style={gridStyle}>
          {GEOMETRY_MODES.map(({ mode, label, labelEn, hint, hintEn }) => {
            const isModeActive =
              toolSettings.activeToolId === 'geometry' && geoMode === mode;
            return (
              <button
                key={mode}
                type="button"
                title={locale === 'en' ? hintEn : hint}
                aria-pressed={isModeActive}
                onClick={() => selectMode(mode)}
                style={buttonStyle(isModeActive)}
              >
                {locale === 'en' ? labelEn : label}
              </button>
            );
          })}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 6,
            marginTop: 8,
          }}
        >
          <button
            type="button"
            aria-pressed={snapshot.toolSettings.locusAnimating}
            onClick={() =>
              boardStore.updateToolSettings({
                locusAnimating: !snapshot.toolSettings.locusAnimating,
              })
            }
            style={{
              ...buttonStyle(snapshot.toolSettings.locusAnimating),
              background: snapshot.toolSettings.locusAnimating
                ? '#059669'
                : '#ecfdf5',
              color: snapshot.toolSettings.locusAnimating
                ? '#ffffff'
                : '#047857',
              borderColor: '#6ee7b7',
            }}
          >
            {snapshot.toolSettings.locusAnimating
              ? t('⏸ Dừng chạy điểm', '⏸ Stop Animation')
              : t('▶ Chạy quỹ tích', '▶ Animate Locus')}
          </button>

          <button
            type="button"
            onClick={() =>
              boardStore.updateToolSettings({
                locusClearEpoch: snapshot.toolSettings.locusClearEpoch + 1,
              })
            }
            style={{
              ...buttonStyle(false),
              background: '#fff1f2',
              color: '#be123c',
              borderColor: '#fecdd3',
            }}
          >
            {t('Xóa vết quỹ tích', 'Clear Locus Trace')}
          </button>
        </div>

        {(() => {
          const page =
            snapshot.document.pages[snapshot.document.activePageIndex] ??
            snapshot.document.pages[0];
          const hiddenCount = (page?.geometryObjects ?? []).filter((g) =>
            Boolean(g.hidden),
          ).length;
          const showGhost = Boolean(toolSettings.showHiddenGeometry);
          return (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 6,
                marginTop: 6,
              }}
            >
              <button
                id="geo-toggle-ghost-btn"
                type="button"
                aria-pressed={showGhost}
                onClick={() =>
                  boardStore.updateToolSettings({ showHiddenGeometry: !showGhost })
                }
                title={t(
                  'Hiện mờ các đối tượng đang ẩn trên màn hình Giáo viên để chọn/hiện lại (TV Học sinh vẫn ẩn sạch)',
                  'Show hidden objects faintly on the Teacher screen to select/unhide (stays hidden on Student TV)',
                )}
                style={{
                  ...buttonStyle(showGhost),
                  background: showGhost ? '#2563eb' : '#f8fafc',
                  color: showGhost ? '#ffffff' : '#334155',
                  borderColor: showGhost ? '#2563eb' : '#cbd5e1',
                }}
              >
                {showGhost
                  ? t(`👁️ Đang soi ẩn (${hiddenCount})`, `👁️ Showing Hidden (${hiddenCount})`)
                  : t(`👁️ Soi nét ẩn (${hiddenCount})`, `👁️ Show Hidden Ghost (${hiddenCount})`)}
              </button>

              <button
                id="geo-unhide-all-btn"
                type="button"
                disabled={hiddenCount === 0}
                onClick={() => boardStore.unhideAllGeometry()}
                title={t(
                  'Hiện lại toàn bộ đối tượng hình học đang ẩn trên trang này',
                  'Unhide all hidden geometry objects on this page',
                )}
                style={{
                  ...buttonStyle(false),
                  background: hiddenCount > 0 ? '#eff6ff' : '#f8fafc',
                  color: hiddenCount > 0 ? '#1d4ed8' : '#94a3b8',
                  borderColor: hiddenCount > 0 ? '#93c5fd' : '#e2e8f0',
                  cursor: hiddenCount > 0 ? 'pointer' : 'not-allowed',
                }}
              >
                {t('Hiện tất cả', 'Show All')}
              </button>
            </div>
          );
        })()}

        {geoMode === 'angle-fixed' && (
          <div className="geometry-dock-options" style={optionsStyle}>
            <strong>{t('Số đo góc cho trước (α°)', 'Fixed Angle Measure (α°)')}</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
              {[30, 45, 60, 90, 120, 135].map((deg) => (
                <button
                  key={deg}
                  type="button"
                  aria-pressed={geoFixedAngleDeg === deg}
                  style={buttonStyle(geoFixedAngleDeg === deg)}
                  onClick={() => boardStore.updateToolSettings({ geoFixedAngleDeg: deg })}
                >
                  {deg}°
                </button>
              ))}
            </div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              {t('Góc tùy chọn (1°–359°)', 'Custom angle (1°–359°)')}
              <input
                type="number"
                min={1}
                max={359}
                step={1}
                value={geoFixedAngleDeg}
                style={{ ...inputStyle, width: 84 }}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value);
                  if (Number.isFinite(v) && v >= 1 && v <= 359) {
                    boardStore.updateToolSettings({ geoFixedAngleDeg: v });
                  }
                }}
              />
            </label>
            <div style={gridStyle}>
              <button
                type="button"
                aria-pressed={!geoFixedAngleClockwise}
                style={buttonStyle(!geoFixedAngleClockwise)}
                onClick={() => boardStore.updateToolSettings({ geoFixedAngleClockwise: false })}
              >
                {t('↺ Ngược chiều KĐH', '↺ Counterclockwise')}
              </button>
              <button
                type="button"
                aria-pressed={geoFixedAngleClockwise}
                style={buttonStyle(geoFixedAngleClockwise)}
                onClick={() => boardStore.updateToolSettings({ geoFixedAngleClockwise: true })}
              >
                {t('↻ Cùng chiều KĐH', '↻ Clockwise')}
              </button>
            </div>
          </div>
        )}

        {geoMode === 'segment-fixed' && (
          <div className="geometry-dock-options" style={optionsStyle}>
            <strong>{t('Độ dài đoạn thẳng (cm)', 'Segment Length (cm)')}</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
              {[3, 4, 5, 6].map((cm) => (
                <button
                  key={cm}
                  type="button"
                  aria-pressed={geoFixedLengthCm === cm}
                  style={buttonStyle(geoFixedLengthCm === cm)}
                  onClick={() => boardStore.updateToolSettings({ geoFixedLengthCm: cm })}
                >
                  {cm} cm
                </button>
              ))}
            </div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              {t('Độ dài tùy ý (cm)', 'Custom length (cm)')}
              <input
                type="number"
                min={0.5}
                max={30}
                step={0.5}
                value={geoFixedLengthCm}
                style={{ ...inputStyle, width: 84 }}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value);
                  if (Number.isFinite(v) && v >= 0.5 && v <= 30) {
                    boardStore.updateToolSettings({ geoFixedLengthCm: v });
                  }
                }}
              />
            </label>
          </div>
        )}

        {geoMode === 'circle-radius' && (
          <div className="geometry-dock-options" style={optionsStyle}>
            <strong>{t('Bán kính đường tròn R (cm)', 'Circle Radius R (cm)')}</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
              {[2, 3, 4, 5].map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={geoFixedRadiusCm === r}
                  style={buttonStyle(geoFixedRadiusCm === r)}
                  onClick={() => boardStore.updateToolSettings({ geoFixedRadiusCm: r })}
                >
                  R = {r}
                </button>
              ))}
            </div>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              {t('Bán kính R (cm)', 'Radius R (cm)')}
              <input
                type="number"
                min={0.5}
                max={15}
                step={0.5}
                value={geoFixedRadiusCm}
                style={{ ...inputStyle, width: 84 }}
                onChange={(e) => {
                  const v = Number(e.currentTarget.value);
                  if (Number.isFinite(v) && v >= 0.5 && v <= 15) {
                    boardStore.updateToolSettings({ geoFixedRadiusCm: v });
                  }
                }}
              />
            </label>
          </div>
        )}

        {geoMode === 'regular-polygon' && (
          <div className="geometry-dock-options" style={optionsStyle}>
            <strong>{t('Số cạnh đa giác đều', 'Regular Polygon Sides')}</strong>

            <div style={gridStyle}>
              {POLYGON_PRESETS.map(({ sides, label, labelEn }) => (
                <button
                  key={sides}
                  type="button"
                  aria-pressed={regularPolygonSides === sides}
                  style={buttonStyle(regularPolygonSides === sides)}
                  onClick={() => selectPolygonSides(sides)}
                >
                  {locale === 'en' ? labelEn : label}
                </button>
              ))}
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              {t('Số cạnh (3–12)', 'Sides (3–12)')}
              <input
                type="number"
                min={3}
                max={12}
                step={1}
                value={polygonSidesDraft ?? regularPolygonSides}
                style={{ ...inputStyle, width: 80 }}
                onChange={(event) => {
                  const { value, valueAsNumber } = event.currentTarget;

                  setPolygonSidesDraft(value);

                  if (
                    Number.isInteger(valueAsNumber) &&
                    valueAsNumber >= 3 &&
                    valueAsNumber <= 12
                  ) {
                    boardStore.updateToolSettings({
                      regularPolygonSides: valueAsNumber,
                    });
                  }
                }}
                onBlur={() => setPolygonSidesDraft(null)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.currentTarget.blur();
                  }
                }}
              />
            </label>
          </div>
        )}

        {geoMode === 'axes-graph' && (
          <form
            className="geometry-dock-options"
            style={optionsStyle}
            onSubmit={(event) => {
              event.preventDefault();

              const expr = graphExpr.trim();

              if (expr) {
                onAddAxesGraph(expr);
              }
            }}
          >
            <label style={{ display: 'grid', gap: 6 }}>
              <strong>{t('Hàm số y = f(x)', 'Function y = f(x)')}</strong>

              <input
                type="text"
                value={graphExpr}
                placeholder={t('Ví dụ: x^2 - 2*x - 3', 'Example: x^2 - 2*x - 3')}
                autoComplete="off"
                spellCheck={false}
                style={{ ...inputStyle, width: '100%' }}
                onChange={(event) =>
                  boardStore.updateToolSettings({
                    graphExpr: event.currentTarget.value,
                  })
                }
              />
            </label>

            <div style={gridStyle}>
              {GRAPH_PRESETS.map((expr) => (
                <button
                  key={expr}
                  type="button"
                  aria-pressed={graphExpr === expr}
                  style={{
                    ...buttonStyle(graphExpr === expr),
                    fontSize: 12,
                    fontFamily: 'monospace',
                  }}
                  onClick={() =>
                    boardStore.updateToolSettings({ graphExpr: expr })
                  }
                >
                  {expr}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={graphExprIsEmpty}
              style={{
                ...buttonStyle(),
                background: '#2563eb',
                color: '#ffffff',
                borderColor: '#2563eb',
                opacity: graphExprIsEmpty ? 0.5 : 1,
                cursor: graphExprIsEmpty ? 'not-allowed' : 'pointer',
              }}
            >
              {t('Vẽ đồ thị', 'Plot Graph')}
            </button>
          </form>
        )}

        {activeMode && (
          <p
            aria-live="polite"
            style={{
              margin: '10px 0 0',
              padding: '8px 10px',
              background: '#eff6ff',
              color: '#1e40af',
              borderRadius: 7,
              fontSize: 12,
              lineHeight: 1.5,
            }}
          >
            {locale === 'en' ? activeMode.hintEn : activeMode.hint}
          </p>
        )}
      </section>

      <section style={sectionStyle}>
        <h3 style={sectionTitleStyle}>
          {t('Dụng cụ trực quan (Đồng bộ lên TV)', 'Visual Instruments (Synced to TV)')}
        </h3>

        <div className="geometry-dock-grid" style={gridStyle}>
          {INSTRUMENTS.map(({ key, label, labelEn, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-pressed={instruments[key].visible}
              onClick={() => toggleInstrument(key)}
              style={buttonStyle(instruments[key].visible)}
            >
              <Icon size={16} aria-hidden="true" />
              {locale === 'en' ? labelEn : label}
            </button>
          ))}
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginTop: 12,
            color: '#334155',
            lineHeight: 1.4,
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={snapToInstruments}
            style={{
              width: 16,
              height: 16,
              flexShrink: 0,
              accentColor: '#2563eb',
            }}
            onChange={(event) =>
              boardStore.updateToolSettings({
                snapToInstruments: event.currentTarget.checked,
              })
            }
          />
          {t('Bắt dính bút vào mép thước & ê-ke', 'Snap pen to ruler & set-square edges')}
        </label>
      </section>

      <section style={{ padding: '12px 14px' }}>
        <h3 style={sectionTitleStyle}>{t('Mở rộng', 'Extensions')}</h3>

        <button
          type="button"
          onClick={onOpenGeoGebra}
          style={{
            ...buttonStyle(),
            width: '100%',
            background: '#eff6ff',
            borderColor: '#bfdbfe',
            color: '#1d4ed8',
          }}
        >
          <ExternalLink size={15} aria-hidden="true" />
          {t('Mở GeoGebra Classic (2D/3D)', 'Open GeoGebra Classic (2D/3D)')}
        </button>
      </section>
    </aside>
  );
}