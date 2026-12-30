import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from 'react';
import {
  Box,
  Calculator,
  Compass,
  Ruler,
  Shapes,
  Triangle,
  X,
} from 'lucide-react';

import { useLocale, tr } from '../core/i18n';
import { boardStore, type BoardStoreSnapshot } from '../core/store';
import { createDefaultSolid3D } from '../core/solid3dEngine';
import { calculatorStore } from '../core/casio/calculatorStore';
import { FX580_MANIFEST } from '../core/casio/models/fx580vnx.keymap';
import {
  blitLcdToCanvas,
  LCD_H,
  LCD_W,
  unpackLcdBase64,
} from '../core/casio/lcdRenderer';
import {
  isDarkBackground,
  type GeometryToolMode,
  type MathInstrumentsState,
  type Solid3DPresetKind,
  type Solid3DToolMode,
} from '../core/types';

export type StudentMathTab = '2d' | '3d' | 'casio' | null;

interface StudentMathDrawerProps {
  activeTab: StudentMathTab;
  onClose: () => void;
  snapshot: BoardStoreSnapshot;
}

const STUDENT_2D_TOOLS: ReadonlyArray<{ mode: GeometryToolMode; label: string; labelEn: string }> = [
  { mode: 'move', label: 'Kéo điểm', labelEn: 'Move Point' },
  { mode: 'point', label: 'Điểm', labelEn: 'Point' },
  { mode: 'segment', label: 'Đoạn thẳng', labelEn: 'Segment' },
  { mode: 'line', label: 'Đường thẳng', labelEn: 'Line' },
  { mode: 'ray', label: 'Tia (Ray)', labelEn: 'Ray' },
  { mode: 'vector', label: 'Vectơ', labelEn: 'Vector' },
  { mode: 'midpoint', label: 'Trung điểm', labelEn: 'Midpoint' },
  { mode: 'perpendicular', label: 'Vuông góc', labelEn: 'Perpendicular' },
  { mode: 'parallel', label: 'Song song', labelEn: 'Parallel' },
  { mode: 'perp-bisector', label: 'Trung trực', labelEn: 'Perp. Bisector' },
  { mode: 'angle-bisector', label: 'Phân giác', labelEn: 'Angle Bisector' },
  { mode: 'intersection', label: 'Giao điểm', labelEn: 'Intersection' },
  { mode: 'circle', label: 'Đường tròn', labelEn: 'Circle' },
  { mode: 'circumcircle', label: 'Ngoại tiếp', labelEn: 'Circumcircle' },
  { mode: 'incircle', label: 'Nội tiếp', labelEn: 'Incircle' },
  { mode: 'tangent', label: 'Tiếp tuyến', labelEn: 'Tangent' },
  { mode: 'angle-fixed', label: 'Góc α°', labelEn: 'Angle α°' },
  { mode: 'angle-measure', label: 'Đo góc', labelEn: 'Measure Angle' },
  { mode: 'measure-length', label: 'Đo độ dài', labelEn: 'Measure Length' },
  { mode: 'regular-polygon', label: 'Đa giác đều', labelEn: 'Regular Polygon' },
  { mode: 'polygon', label: 'Đa giác tô', labelEn: 'Filled Polygon' },
  { mode: 'toggle-dashed', label: 'Nét đứt/liền', labelEn: 'Dashed / Solid' },
  { mode: 'toggle-hidden', label: 'Ẩn/Hiện hình', labelEn: 'Hide / Show' },
];

const STUDENT_3D_PRESETS: ReadonlyArray<{ kind: Solid3DPresetKind; label: string; labelEn: string }> = [
  { kind: 'tetrahedron', label: 'Chóp S.ABC', labelEn: 'Tetrahedron S.ABC' },
  { kind: 'pyramid-sa', label: 'Chóp SA ⊥ đáy', labelEn: 'Pyramid SA ⊥ base' },
  { kind: 'pyramid-regular', label: 'Chóp đều', labelEn: 'Regular Pyramid' },
  { kind: 'prism-tri', label: 'Lăng trụ đứng', labelEn: 'Right Prism' },
  { kind: 'prism-oblique', label: 'Lăng trụ xiên', labelEn: 'Oblique Prism' },
  { kind: 'box', label: 'Hình hộp CN', labelEn: 'Rectangular Box' },
  { kind: 'cube', label: 'Lập phương', labelEn: 'Cube' },
  { kind: 'cone', label: 'Hình nón', labelEn: 'Cone' },
  { kind: 'cylinder', label: 'Hình trụ', labelEn: 'Cylinder' },
  { kind: 'sphere', label: 'Hình cầu', labelEn: 'Sphere' },
];

const STUDENT_3D_MODES: ReadonlyArray<{ mode: Solid3DToolMode; label: string; labelEn: string }> = [
  { mode: 'orbit', label: 'Xoay 3D', labelEn: 'Orbit 3D' },
  { mode: 'add-edge-point', label: 'Điểm trên cạnh', labelEn: 'Point on Edge' },
  { mode: 'add-segment', label: 'Nối nét phụ', labelEn: 'Connect Segment' },
  { mode: 'section-3pts', label: 'Thiết diện 3Đ', labelEn: '3-Pt Section' },
  { mode: 'section-parallel-face', label: 'Thiết diện // mặt', labelEn: 'Section // Face' },
];

const DRAWER_COLORS = [
  '#f8fafc',
  '#38bdf8',
  '#facc15',
  '#4ade80',
  '#f87171',
  '#1d4ed8',
] as const;

const drawerShell: CSSProperties = {
  position: 'fixed',
  top: 56,
  left: 14,
  zIndex: 65,
  width: 316,
  maxWidth: 'calc(100vw - 28px)',
  maxHeight: 'calc(100vh - 140px)',
  overflowY: 'auto',
  boxSizing: 'border-box',
  padding: 10,
  borderRadius: 14,
  background: 'rgba(15, 23, 42, 0.95)',
  border: '1px solid rgba(96, 165, 250, 0.38)',
  boxShadow: '0 14px 36px rgba(0, 0, 0, 0.45)',
  color: '#f8fafc',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  fontSize: 12,
};

const chipBtn = (active: boolean): CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 4,
  minHeight: 32,
  padding: '4px 7px',
  borderRadius: 8,
  border: active
    ? '1.5px solid #93c5fd'
    : '1px solid rgba(148, 163, 184, 0.22)',
  background: active ? '#1d4ed8' : 'rgba(51, 65, 85, 0.65)',
  color: '#f8fafc',
  fontSize: 11.5,
  fontWeight: 600,
  cursor: 'pointer',
});

function StudentCasioPanel({ onClose }: { onClose: () => void }) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const casioSnap = useSyncExternalStore(
    calculatorStore.subscribe,
    calculatorStore.getSnapshot,
  );
  const lcdRef = useRef<HTMLCanvasElement | null>(null);
  const mirror = casioSnap.mirror;

  useEffect(() => {
    const canvas = lcdRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pixels = unpackLcdBase64(mirror.lcdBase64, mirror.bitsPerPixel);
    blitLcdToCanvas(ctx, pixels, mirror.model, 0, 0, canvas.width, canvas.height);
  }, [mirror.lcdBase64, mirror.bitsPerPixel, mirror.model, mirror.revision]);

  const rows = Array.from(new Set(FX580_MANIFEST.keys.map((k) => k.row))).sort(
    (a, b) => a - b,
  );

  return (
    <div
      id="student-math-drawer-casio"
      data-student-ui="true"
      className="student-math-drawer glass-panel"
      style={{
        ...drawerShell,
        left: 'auto',
        right: 14,
        width: 306,
        padding: 10,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, color: '#7dd3fc' }}>
          <Calculator size={15} />
          {t('GAUSS fx-580VN X (Học sinh)', 'GAUSS fx-580VN X (Student)')}
        </span>
        <button
          type="button"
          onClick={onClose}
          style={{ ...chipBtn(false), minHeight: 26, width: 26, padding: 0 }}
          aria-label={t('Đóng máy tính', 'Close calculator')}
        >
          <X size={14} />
        </button>
      </div>

      {/* High-contrast synced LCD */}
      <div
        style={{
          padding: 6,
          borderRadius: 10,
          background: '#c9d6c0',
          border: '2px solid #334155',
          display: 'flex',
          justifyContent: 'center',
        }}
      >
        <canvas
          ref={lcdRef}
          width={LCD_W * 2}
          height={LCD_H * 2}
          style={{
            width: '100%',
            maxWidth: 274,
            height: 'auto',
            imageRendering: 'pixelated',
            display: 'block',
          }}
        />
      </div>

      {mirror.trail.length > 0 && (
        <div
          style={{
            fontSize: 10.5,
            color: '#cbd5e1',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            padding: '2px 4px',
            borderRadius: 6,
            background: 'rgba(30, 41, 59, 0.7)',
          }}
        >
          {mirror.trail.map((t) => (typeof t === 'string' ? t : t.label)).join(' → ')}
        </div>
      )}

      {/* Authentic FX-580 touch keypad (relays to Teacher's single authoritative engine!) */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {rows.map((rowNum) => {
          const rowKeys = FX580_MANIFEST.keys
            .filter((k) => k.row === rowNum)
            .sort((a, b) => a.col - b.col);
          return (
            <div
              key={rowNum}
              style={{
                display: 'grid',
                gridTemplateColumns: `repeat(${rowKeys.length}, 1fr)`,
                gap: 4,
              }}
            >
              {rowKeys.map((k) => {
                const bg =
                  k.variant === 'shift'
                    ? '#b45309'
                    : k.variant === 'alpha'
                      ? '#be185d'
                      : k.variant === 'del-ac'
                        ? '#b91c1c'
                        : k.variant === 'exe'
                          ? '#1d4ed8'
                          : k.variant === 'num'
                            ? '#334155'
                            : k.variant === 'op'
                              ? '#1e3a5f'
                              : '#1e293b';
                return (
                  <button
                    key={k.id}
                    id={`student-casio-key-${k.id}`}
                    type="button"
                    onClick={() => boardStore.sendStudentCasioKey(k.id, 'fx580vnx')}
                    style={{
                      minHeight: k.variant === 'num' || k.variant === 'exe' || k.variant === 'op' ? 32 : 27,
                      padding: '2px 2px',
                      borderRadius: 7,
                      border: '1px solid rgba(148, 163, 184, 0.25)',
                      background: bg,
                      color: '#f8fafc',
                      fontSize: k.primary.length > 4 ? 9.5 : 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {k.primary}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function StudentMathDrawer({
  activeTab,
  onClose,
  snapshot,
}: StudentMathDrawerProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);

  if (!activeTab) return null;

  const { toolSettings, instruments, document: doc, viewport } = snapshot;
  const activePage = doc.pages[doc.activePageIndex];
  const darkBg = isDarkBackground(activePage?.background ?? 'white');

  if (activeTab === 'casio') {
    return <StudentCasioPanel onClose={onClose} />;
  }

  const toggleInstrument = (key: keyof MathInstrumentsState) => {
    boardStore.updateInstrument(key, (prev) => ({
      ...prev,
      visible: !prev.visible,
    }));
  };

  const insertSolid3D = (preset: Solid3DPresetKind) => {
    const cx = 960 - (viewport?.panX ?? 0) / (viewport?.zoom || 1);
    const cy = 540 - (viewport?.panY ?? 0) / (viewport?.zoom || 1);
    const data = createDefaultSolid3D(preset, cx, cy);
    const color = darkBg ? '#f8fafc' : '#1e3a8a';
    boardStore.setActiveTool('solid3d');
    boardStore.addGeometryObjects([
      {
        id: crypto.randomUUID(),
        kind: 'solid-3d',
        color,
        data,
      },
    ]);
  };

  const latestSolid = [...(activePage?.geometryObjects ?? [])]
    .reverse()
    .find((g) => g.kind === 'solid-3d');

  if (activeTab === '3d') {
    return (
      <div
        id="student-math-drawer-3d"
        data-student-ui="true"
        className="student-math-drawer glass-panel"
        style={drawerShell}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, color: '#93c5fd' }}>
            <Box size={15} />
            {t('Hình học 3D (Học sinh)', '3D Geometry (Student)')}
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{ ...chipBtn(false), minHeight: 26, width: 26, padding: 0 }}
            aria-label={t('Đóng bảng 3D', 'Close 3D panel')}
          >
            <X size={14} />
          </button>
        </div>

        <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600 }}>
          {t('Chạm để chèn khối SGK 11–12:', 'Tap to insert 3D solid (Grades 11–12):')}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
          {STUDENT_3D_PRESETS.map((p) => (
            <button
              key={p.kind}
              id={`student-3d-preset-${p.kind}`}
              type="button"
              onClick={() => insertSolid3D(p.kind)}
              style={chipBtn(false)}
            >
              {locale === 'en' ? p.labelEn : p.label}
            </button>
          ))}
        </div>

        <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, marginTop: 2 }}>
          {t('Thao tác trực tiếp trên khối 3D:', 'Direct 3D solid actions:')}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
          {STUDENT_3D_MODES.map((m) => {
            const active =
              toolSettings.activeToolId === 'solid3d' &&
              toolSettings.solid3dMode === m.mode;
            return (
              <button
                key={m.mode}
                type="button"
                onClick={() => {
                  boardStore.setActiveTool('solid3d');
                  boardStore.updateToolSettings({ solid3dMode: m.mode });
                }}
                style={chipBtn(active)}
              >
                {locale === 'en' ? m.labelEn : m.label}
              </button>
            );
          })}
        </div>

        {latestSolid && latestSolid.kind === 'solid-3d' && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
            <button
              type="button"
              onClick={() =>
                boardStore.updateGeometryObject(latestSolid.id, (g) =>
                  g.kind === 'solid-3d'
                    ? { ...g, data: { ...g.data, showOxyz: !g.data.showOxyz } }
                    : g,
                )
              }
              style={chipBtn(Boolean(latestSolid.data.showOxyz))}
            >
              {t('Hệ trục Oxyz', 'Oxyz Axes')}
            </button>
            <button
              type="button"
              onClick={() =>
                boardStore.updateGeometryObject(latestSolid.id, (g) =>
                  g.kind === 'solid-3d'
                    ? { ...g, data: { ...g.data, cutaway: !g.data.cutaway } }
                    : g,
                )
              }
              style={chipBtn(Boolean(latestSolid.data.cutaway))}
            >
              {t('Mờ nửa trên', 'Fade Upper Half')}
            </button>
          </div>
        )}
      </div>
    );
  }

  // Tab === '2d'
  return (
    <div
      id="student-math-drawer-2d"
      data-student-ui="true"
      className="student-math-drawer glass-panel"
      style={drawerShell}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, color: '#93c5fd' }}>
          <Shapes size={15} />
          {t('Hình học 2D (Học sinh)', '2D Geometry (Student)')}
        </span>
        <button
          type="button"
          onClick={onClose}
          style={{ ...chipBtn(false), minHeight: 26, width: 26, padding: 0 }}
          aria-label={t('Đóng bảng 2D', 'Close 2D panel')}
        >
          <X size={14} />
        </button>
      </div>

      {/* Quick 2D ink colors */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 11, color: '#94a3b8' }}>{t('Màu:', 'Color:')}</span>
        {DRAWER_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => boardStore.updateToolSettings({ geoColor: c })}
            style={{
              width: 24,
              height: 24,
              borderRadius: '50%',
              background: c,
              border:
                toolSettings.geoColor.toLowerCase() === c
                  ? '2.5px solid #38bdf8'
                  : '1.5px solid rgba(148,163,184,0.45)',
              cursor: 'pointer',
            }}
            aria-label={t(`Màu 2D ${c}`, `2D color ${c}`)}
          />
        ))}
      </div>

      {/* Core touch-friendly 2D construction tools */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
        {STUDENT_2D_TOOLS.map((tool) => {
          const active =
            toolSettings.activeToolId === 'geometry' &&
            toolSettings.geoMode === tool.mode;
          return (
            <button
              key={tool.mode}
              id={`student-2d-tool-${tool.mode}`}
              type="button"
              onClick={() => {
                boardStore.setActiveTool('geometry');
                boardStore.updateToolSettings({ geoMode: tool.mode });
              }}
              style={chipBtn(active)}
            >
              {locale === 'en' ? tool.labelEn : tool.label}
            </button>
          );
        })}
      </div>

      {/* Contextual zero-keyboard presets for Angle-fixed & Regular Polygon */}
      {toolSettings.activeToolId === 'geometry' &&
        toolSettings.geoMode === 'angle-fixed' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 2 }}>
            <div style={{ fontSize: 11, color: '#fde047', fontWeight: 700 }}>
              {t('Chọn nhanh số đo góc α°:', 'Quick angle measure α°:')}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
              {[30, 45, 60, 90, 120, 135].map((deg) => (
                <button
                  key={deg}
                  type="button"
                  onClick={() => boardStore.updateToolSettings({ geoFixedAngleDeg: deg })}
                  style={chipBtn(toolSettings.geoFixedAngleDeg === deg)}
                >
                  {deg}°
                </button>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
              <button
                type="button"
                onClick={() => boardStore.updateToolSettings({ geoFixedAngleClockwise: false })}
                style={chipBtn(!toolSettings.geoFixedAngleClockwise)}
              >
                {t('↺ Ngược KĐH', '↺ CCW')}
              </button>
              <button
                type="button"
                onClick={() => boardStore.updateToolSettings({ geoFixedAngleClockwise: true })}
                style={chipBtn(toolSettings.geoFixedAngleClockwise)}
              >
                {t('↻ Cùng KĐH', '↻ CW')}
              </button>
            </div>
          </div>
        )}

      {/* Visual classroom instruments (Ruler, Set-square, Protractor, Compass) */}
      <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, marginTop: 2 }}>
        {t('Dụng cụ đo trực quan:', 'Visual instruments:')}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
        <button
          type="button"
          onClick={() => toggleInstrument('ruler')}
          style={chipBtn(instruments.ruler.visible)}
        >
          <Ruler size={13} /> {t('Thước kẻ', 'Ruler')}
        </button>
        <button
          type="button"
          onClick={() => toggleInstrument('setSquare')}
          style={chipBtn(instruments.setSquare.visible)}
        >
          <Triangle size={13} /> {t('Ê-ke', 'Set Square')}
        </button>
        <button
          type="button"
          onClick={() => toggleInstrument('protractor')}
          style={chipBtn(instruments.protractor.visible)}
        >
          {t('Đo góc', 'Protractor')}
        </button>
        <button
          type="button"
          onClick={() => toggleInstrument('compass')}
          style={chipBtn(instruments.compass.visible)}
        >
          <Compass size={13} /> {t('Compa', 'Compass')}
        </button>
      </div>
    </div>
  );
}
