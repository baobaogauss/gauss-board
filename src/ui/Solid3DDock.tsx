import type { CSSProperties } from 'react';
import {
  Box,
  Circle,
  Cylinder,
  Eye,
  Layers,
  Link2,
  MapPin,
  Move,
  RotateCw,
  Ruler,
  Square,
  Trash2,
  Triangle,
  X,
  type LucideIcon,
} from 'lucide-react';

import { useLocale, tr } from '../core/i18n';
import { boardStore, type BoardStoreSnapshot } from '../core/store';
import type {
  GeometryObjectItem,
  Solid3DObjectData,
  Solid3DPresetKind,
  Solid3DToolMode,
} from '../core/types';

interface Solid3DDockProps {
  open: boolean;
  onClose: () => void;
  snapshot: BoardStoreSnapshot;
  selectedSolidId: string | null;
  onSelectSolid: (id: string | null) => void;
  onInsertSolid: (preset: Solid3DPresetKind) => void;
}

type Solid3DItem = Extract<GeometryObjectItem, { kind: 'solid-3d' }>;

interface PresetOption {
  value: Solid3DPresetKind;
  label: string;
  labelEn: string;
  icon: LucideIcon;
}

interface ModeOption {
  value: Solid3DToolMode;
  label: string;
  labelEn: string;
  hint: string;
  hintEn: string;
  icon: LucideIcon;
}

const PRESETS: readonly PresetOption[] = [
  { value: 'tetrahedron', label: 'Chóp tam giác S.ABC', labelEn: 'Tetrahedron S.ABC', icon: Triangle },
  { value: 'pyramid-sa', label: 'Chóp S.ABCD (SA ⊥ đáy)', labelEn: 'Pyramid S.ABCD (SA ⊥ base)', icon: Triangle },
  { value: 'pyramid-regular', label: 'Chóp đều S.ABCD', labelEn: 'Regular Pyramid S.ABCD', icon: Triangle },
  { value: 'prism-tri', label: 'Lăng trụ đứng tam giác', labelEn: 'Right Triangular Prism', icon: Box },
  { value: 'prism-oblique', label: 'Lăng trụ xiên', labelEn: 'Oblique Prism', icon: Box },
  { value: 'box', label: 'Hình hộp chữ nhật', labelEn: 'Rectangular Box', icon: Box },
  { value: 'cube', label: 'Hình lập phương', labelEn: 'Cube', icon: Box },
  { value: 'cone', label: 'Hình nón', labelEn: 'Cone', icon: Triangle },
  { value: 'cylinder', label: 'Hình trụ', labelEn: 'Cylinder', icon: Cylinder },
  { value: 'sphere', label: 'Hình cầu', labelEn: 'Sphere', icon: Circle },
];

const MODES: readonly ModeOption[] = [
  {
    value: 'orbit',
    label: 'Xoay 3D',
    labelEn: 'Orbit 3D',
    hint: 'Kéo trên khối để thay đổi góc nhìn trong không gian.',
    hintEn: 'Drag on the solid to rotate the 3D view.',
    icon: RotateCw,
  },
  {
    value: 'move',
    label: 'Di chuyển khối',
    labelEn: 'Move Solid',
    hint: 'Kéo khối đến vị trí mong muốn trên bảng.',
    hintEn: 'Drag the solid to reposition it on the board.',
    icon: Move,
  },
  {
    value: 'add-point',
    label: 'Đặt điểm lên cạnh',
    labelEn: 'Point on Edge',
    hint: 'Chọn một cạnh để đặt điểm theo tỉ lệ đã chọn.',
    hintEn: 'Click an edge to place a point at the chosen ratio.',
    icon: MapPin,
  },
  {
    value: 'connect',
    label: 'Nối đoạn 3D',
    labelEn: 'Connect 3D Segment',
    hint: 'Chọn lần lượt hai điểm để dựng đoạn thẳng.',
    hintEn: 'Select two points in order to construct a 3D segment.',
    icon: Link2,
  },
  {
    value: 'rename',
    label: 'Đổi tên điểm 3D',
    labelEn: 'Rename 3D Point',
    hint: 'Bấm vào bất kỳ đỉnh hoặc điểm cạnh 3D để đổi nhãn.',
    hintEn: 'Click any 3D vertex or edge point to rename its label.',
    icon: MapPin,
  },
  {
    value: 'section-3pts',
    label: 'Thiết diện 3 điểm (M,N,P)',
    labelEn: '3-Point Cross-Section',
    hint: 'Chọn ba điểm không thẳng hàng để dựng thiết diện.',
    hintEn: 'Select three non-collinear points to construct a cross-section.',
    icon: Layers,
  },
  {
    value: 'section-par-face',
    label: 'Thiết diện // Mặt phẳng',
    labelEn: 'Cross-Section // Face',
    hint: 'Chọn một điểm, sau đó chọn mặt phẳng song song.',
    hintEn: 'Select a point, then select a parallel face.',
    icon: Square,
  },
  {
    value: 'section-par-edge',
    label: 'Thiết diện // Đường thẳng',
    labelEn: 'Cross-Section // Edge',
    hint: 'Chọn hai điểm, sau đó chọn cạnh song song.',
    hintEn: 'Select two points, then select a parallel edge.',
    icon: Ruler,
  },
];

const RATIOS: readonly {
  label: string;
  labelEn: string;
  value: number | 'free';
}[] = [
  { label: 'Trung điểm 1/2', labelEn: 'Midpoint 1/2', value: 0.5 },
  { label: '1/3', labelEn: '1/3', value: 1 / 3 },
  { label: '2/3', labelEn: '2/3', value: 2 / 3 },
  { label: 'Tự do', labelEn: 'Free', value: 'free' },
];

const SECTION_COLORS = [
  { value: '#ef4444', label: 'Đỏ', labelEn: 'Red' },
  { value: '#f59e0b', label: 'Vàng hổ phách', labelEn: 'Amber' },
  { value: '#10b981', label: 'Xanh ngọc', labelEn: 'Emerald' },
  { value: '#8b5cf6', label: 'Tím', labelEn: 'Violet' },
] as const;

const SOLID_COLORS = [
  { value: '#1e3a8a', label: 'Xanh đậm', labelEn: 'Navy' },
  { value: '#2563eb', label: 'Xanh dương', labelEn: 'Blue' },
  { value: '#dc2626', label: 'Đỏ', labelEn: 'Red' },
  { value: '#16a34a', label: 'Xanh lá', labelEn: 'Green' },
  { value: '#d97706', label: 'Cam', labelEn: 'Orange' },
  { value: '#f8fafc', label: 'Trắng phấn', labelEn: 'Chalk White' },
] as const;

const styles = {
  panel: {
    position: 'fixed',
    top: 64,
    left: 16,
    zIndex: 48,
    width: 360,
    maxWidth: 'calc(100vw - 32px)',
    maxHeight: 'calc(100vh - 82px)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    boxSizing: 'border-box',
    padding: 14,
    border: '1px solid rgba(148, 163, 184, 0.2)',
    borderRadius: 18,
    background: 'rgba(15, 23, 42, 0.94)',
    backdropFilter: 'blur(20px)',
    boxShadow: '0 16px 48px rgba(0, 0, 0, 0.35)',
    color: '#e2e8f0',
    fontSize: 12,
    lineHeight: 1.5,
    scrollbarWidth: 'thin',
  },

  header: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 16,
  },

  title: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 9,
    margin: 0,
    fontSize: 15,
    fontWeight: 700,
    lineHeight: 1.5,
    color: '#f8fafc',
  },

  section: {
    padding: '13px 0',
    borderTop: '1px solid rgba(148, 163, 184, 0.14)',
  },

  sectionTitle: {
    margin: '0 0 10px',
    fontSize: 12,
    fontWeight: 700,
    color: '#cbd5e1',
  },

  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 6,
  },

  button: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minWidth: 0,
    minHeight: 34,
    padding: '7px 9px',
    border: '1px solid rgba(148, 163, 184, 0.16)',
    borderRadius: 9,
    background: 'rgba(148, 163, 184, 0.07)',
    color: '#cbd5e1',
    fontFamily: 'inherit',
    fontSize: 11,
    fontWeight: 500,
    lineHeight: 1.4,
    cursor: 'pointer',
    transition: 'background 150ms, border-color 150ms, color 150ms',
  },

  active: {
    borderColor: 'rgba(96, 165, 250, 0.6)',
    background: 'rgba(59, 130, 246, 0.18)',
    color: '#bfdbfe',
  },

  danger: {
    borderColor: 'rgba(239, 68, 68, 0.3)',
    background: 'rgba(239, 68, 68, 0.09)',
    color: '#fca5a5',
  },

  row: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },

  field: {
    display: 'flex',
    flexDirection: 'column',
    gap: 7,
    marginTop: 12,
  },

  label: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: 600,
  },

  hint: {
    margin: '10px 0 0',
    padding: '7px 9px',
    borderLeft: '2px solid #60a5fa',
    borderRadius: 4,
    background: 'rgba(59, 130, 246, 0.07)',
    color: '#a5c9f5',
    fontSize: 11,
  },

  select: {
    width: '100%',
    padding: '8px 10px',
    border: '1px solid rgba(148, 163, 184, 0.2)',
    borderRadius: 8,
    background: '#1e293b',
    color: '#e2e8f0',
    fontFamily: 'inherit',
    fontSize: 12,
    cursor: 'pointer',
  },
} satisfies Record<string, CSSProperties>;

function buttonStyle(active = false): CSSProperties {
  return {
    ...styles.button,
    ...(active ? styles.active : {}),
  };
}

function isSolid3D(object: GeometryObjectItem): object is Solid3DItem {
  return object.kind === 'solid-3d';
}

export function Solid3DDock({
  open,
  onClose,
  snapshot,
  selectedSolidId,
  onSelectSolid,
  onInsertSolid,
}: Solid3DDockProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);

  if (!open) {
    return null;
  }

  const { toolSettings } = snapshot;

  const mode = toolSettings.solid3dMode ?? 'orbit';
  const ratio = toolSettings.solid3dRatio ?? 'free';
  const sectionColor = toolSettings.solid3dSectionColor ?? '#ef4444';

  const activePage =
    snapshot.document.pages[snapshot.document.activePageIndex] ??
    snapshot.document.pages[0];

  const solids = (activePage?.geometryObjects ?? []).filter(isSolid3D);

  const solid =
    solids.find((item) => item.id === selectedSolidId) ??
    solids[solids.length - 1];

  const activeModeObj = MODES.find((item) => item.value === mode);
  const activeHint = activeModeObj
    ? locale === 'en'
      ? activeModeObj.hintEn
      : activeModeObj.hint
    : undefined;

  const sections = solid?.data.sections ?? [];
  const hasSections = sections.length > 0;

  const showAuxLines =
    hasSections && sections.every((section) => section.showAuxLines);

  const cutawayTop =
    hasSections && sections.every((section) => section.cutawayTop);

  function insertSolid(preset: Solid3DPresetKind) {
    boardStore.updateToolSettings({ activeToolId: 'solid3d' });
    onInsertSolid(preset);
  }

  function changeMode(nextMode: Solid3DToolMode) {
    boardStore.updateToolSettings({
      activeToolId: 'solid3d',
      solid3dMode: nextMode,
    });
  }

  function updateSolid(patch: Partial<Solid3DObjectData>) {
    if (!solid) {
      return;
    }

    boardStore.updateGeometryObject(solid.id, (item) =>
      item.kind === 'solid-3d'
        ? {
            ...item,
            data: {
              ...item.data,
              ...patch,
            },
          }
        : item,
    );
  }

  function updateSolidColor(color: string) {
    if (!solid) {
      return;
    }

    boardStore.updateGeometryObject(solid.id, (item) =>
      item.kind === 'solid-3d' ? { ...item, color } : item,
    );
  }

  function toggleSectionOption(
    key: 'showAuxLines' | 'cutawayTop',
    value: boolean,
  ) {
    updateSolid({
      sections: sections.map((section) => ({
        ...section,
        [key]: value,
      })),
    });
  }

  function removeSolid() {
    if (!solid) {
      return;
    }

    const remainingSolids = solids.filter((item) => item.id !== solid.id);

    boardStore.removeGeometryObjects([solid.id]);
    onSelectSolid(remainingSolids[remainingSolids.length - 1]?.id ?? null);
  }

  return (
    <aside
      className="solid3d-dock glass-panel"
      style={styles.panel}
      aria-label={t('Bảng công cụ hình học không gian 3D', '3D Solid Geometry toolbar')}
    >
      <header style={styles.header}>
        <h2 style={styles.title}>
          <Box
            size={21}
            color="#60a5fa"
            style={{ flexShrink: 0, marginTop: 2 }}
            aria-hidden="true"
          />
          {t('Hình học Không gian 3D & Thiết diện', '3D Solid Geometry & Cross-Sections')}
        </h2>

        <button
          type="button"
          title={t('Đóng bảng công cụ', 'Close toolbar')}
          aria-label={t('Đóng bảng công cụ', 'Close toolbar')}
          onClick={onClose}
          style={{
            ...styles.button,
            flexShrink: 0,
            width: 28,
            minHeight: 28,
            padding: 4,
          }}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>

      <section style={styles.section}>
        <h3 style={styles.sectionTitle}>
          {t('Kho khối 3D chuẩn SGK 11–12', '3D Solids Library (Grades 11–12)')}
        </h3>

        <div style={styles.grid}>
          {PRESETS.map(({ value, label, labelEn, icon: Icon }) => (
            <button
              key={value}
              type="button"
              title={t(`Chèn ${label}`, `Insert ${labelEn}`)}
              onClick={() => insertSolid(value)}
              style={{
                ...styles.button,
                justifyContent: 'flex-start',
                textAlign: 'left',
                minHeight: 38,
              }}
            >
              <Icon
                size={17}
                color="#93c5fd"
                style={{ flexShrink: 0 }}
                aria-hidden="true"
              />
              <span>{locale === 'en' ? labelEn : label}</span>
            </button>
          ))}
        </div>
      </section>

      <section style={styles.section}>
        <h3 style={styles.sectionTitle}>
          {t('Thao tác 3D & Dựng thiết diện', '3D Actions & Cross-Section')}
        </h3>

        <div style={styles.grid}>
          {MODES.map(({ value, label, labelEn, icon: Icon }) => {
            const isModeActive =
              snapshot.toolSettings.activeToolId === 'solid3d' && mode === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={isModeActive}
                onClick={() => changeMode(value)}
                style={{
                  ...buttonStyle(isModeActive),
                  justifyContent: 'flex-start',
                  textAlign: 'left',
                  ...(value === 'section-par-edge'
                    ? { gridColumn: '1 / -1' }
                    : {}),
                }}
              >
                <Icon
                  size={15}
                  style={{ flexShrink: 0 }}
                  aria-hidden="true"
                />
                <span>{locale === 'en' ? labelEn : label}</span>
              </button>
            );
          })}
        </div>

        {mode === 'add-point' && (
          <div style={styles.field}>
            <span style={styles.label}>{t('Tỉ lệ chia cạnh', 'Edge division ratio')}</span>

            <div style={styles.row}>
              {RATIOS.map(({ label, labelEn, value }) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={ratio === value}
                  onClick={() =>
                    boardStore.updateToolSettings({
                      solid3dRatio: value,
                    })
                  }
                  style={{
                    ...buttonStyle(ratio === value),
                    minHeight: 28,
                    padding: '4px 8px',
                    borderRadius: 999,
                  }}
                >
                  {locale === 'en' ? labelEn : label}
                </button>
              ))}
            </div>
          </div>
        )}

        {mode.startsWith('section-') && (
          <div style={styles.field}>
            <span style={styles.label}>{t('Màu thiết diện', 'Cross-section color')}</span>

            <div style={{ ...styles.row, gap: 10 }}>
              {SECTION_COLORS.map(({ value, label, labelEn }) => (
                <button
                  key={value}
                  type="button"
                  title={locale === 'en' ? labelEn : label}
                  aria-label={t(`Màu thiết diện ${label}`, `Cross-section color ${labelEn}`)}
                  aria-pressed={sectionColor === value}
                  onClick={() =>
                    boardStore.updateToolSettings({
                      solid3dSectionColor: value,
                    })
                  }
                  style={{
                    width: 26,
                    height: 26,
                    padding: 0,
                    borderRadius: '50%',
                    background: value,
                    border:
                      sectionColor === value
                        ? '2px solid #f8fafc'
                        : '2px solid transparent',
                    boxShadow:
                      sectionColor === value
                        ? `0 0 0 2px ${value}`
                        : 'none',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {activeHint && (
          <p style={styles.hint} role="status">
            {activeHint}
          </p>
        )}
      </section>

      {solid && (
        <section style={{ ...styles.section, paddingBottom: 0 }}>
          <h3 style={styles.sectionTitle}>
            {t('Tùy chỉnh khối đang chọn', 'Customize Selected Solid')}
          </h3>

          {solids.length > 1 && (
            <label
              style={{
                ...styles.field,
                marginTop: 0,
                marginBottom: 10,
              }}
            >
              <span style={styles.label}>{t('Khối 3D', '3D Solid')}</span>

              <select
                value={solid.id}
                onChange={(event) => onSelectSolid(event.target.value)}
                style={styles.select}
              >
                {solids.map((item, index) => {
                  const matched = PRESETS.find(
                    (preset) => preset.value === item.data.preset,
                  );
                  return (
                    <option key={item.id} value={item.id}>
                      {index + 1}.{' '}
                      {matched
                        ? locale === 'en'
                          ? matched.labelEn
                          : matched.label
                        : item.data.preset}
                    </option>
                  );
                })}
              </select>
            </label>
          )}

          <div style={styles.row}>
            <button
              type="button"
              aria-pressed={solid.data.showOxyz}
              onClick={() =>
                updateSolid({ showOxyz: !solid.data.showOxyz })
              }
              style={{
                ...buttonStyle(solid.data.showOxyz),
                borderRadius: 999,
              }}
            >
              {t('Trục Oxyz (Toán 12)', 'Oxyz Axes (Grade 12)')}
            </button>

            <button
              type="button"
              aria-pressed={solid.data.showAltitude}
              onClick={() =>
                updateSolid({
                  showAltitude: !solid.data.showAltitude,
                })
              }
              style={{
                ...buttonStyle(solid.data.showAltitude),
                borderRadius: 999,
              }}
            >
              {t('Đường cao + Góc vuông', 'Altitude + Right Angle')}
            </button>
          </div>

          {hasSections && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: 6,
                marginTop: 10,
              }}
            >
              <button
                type="button"
                aria-pressed={showAuxLines}
                onClick={() =>
                  toggleSectionOption('showAuxLines', !showAuxLines)
                }
                style={{
                  ...buttonStyle(showAuxLines),
                  justifyContent: 'flex-start',
                  borderRadius: 999,
                }}
              >
                <Ruler size={14} aria-hidden="true" />
                {t('Đường phụ kéo dài (Tự luận)', 'Auxiliary Extension Lines')}
              </button>

              <button
                type="button"
                aria-pressed={cutawayTop}
                onClick={() =>
                  toggleSectionOption('cutawayTop', !cutawayTop)
                }
                style={{
                  ...buttonStyle(cutawayTop),
                  justifyContent: 'flex-start',
                  borderRadius: 999,
                  textAlign: 'left',
                }}
              >
                <Layers size={14} aria-hidden="true" />
                {t('Làm mờ phần trên mặt cắt (Cutaway)', 'Fade Upper Cutaway')}
              </button>

              <button
                type="button"
                onClick={() => updateSolid({ sections: [] })}
                style={{
                  ...styles.button,
                  ...styles.danger,
                }}
              >
                <Trash2 size={14} aria-hidden="true" />
                {t('Xóa thiết diện', 'Clear Cross-Section')}
              </button>
            </div>
          )}

          <div style={styles.field}>
            <span style={styles.label}>{t('Màu sắc khối 3D', '3D Solid Color')}</span>
            <div style={{ ...styles.row, gap: 8 }}>
              {SOLID_COLORS.map(({ value, label, labelEn }) => {
                const active =
                  solid.color.toLowerCase() === value.toLowerCase();
                return (
                  <button
                    key={value}
                    type="button"
                    title={locale === 'en' ? labelEn : label}
                    aria-label={t(`Màu khối ${label}`, `Solid color ${labelEn}`)}
                    aria-pressed={active}
                    onClick={() => updateSolidColor(value)}
                    style={{
                      width: 24,
                      height: 24,
                      padding: 0,
                      borderRadius: '50%',
                      background: value,
                      border: active
                        ? '2px solid #f8fafc'
                        : '1px solid rgba(148, 163, 184, 0.45)',
                      boxShadow: active ? '0 0 0 2px #3b82f6' : 'none',
                      cursor: 'pointer',
                    }}
                  />
                );
              })}
              <input
                type="color"
                value={
                  /^#[0-9a-f]{6}$/i.test(solid.color) ? solid.color : '#2563eb'
                }
                title={t('Chọn màu tùy ý cho khối 3D', 'Pick custom 3D solid color')}
                aria-label={t('Chọn màu tùy ý cho khối 3D', 'Pick custom 3D solid color')}
                onChange={(e) => updateSolidColor(e.target.value)}
                style={{
                  width: 26,
                  height: 26,
                  padding: 1,
                  borderRadius: 6,
                  border: '1px solid rgba(148, 163, 184, 0.35)',
                  background: '#1e293b',
                  cursor: 'pointer',
                }}
              />
            </div>
          </div>

          <div style={styles.field}>
            <span style={styles.label}>{t('Độ dày cạnh & Kiểu nét', 'Edge Thickness & Line Style')}</span>
            <div style={styles.row}>
              {[2, 3, 5, 7].map((w) => {
                const curW = Math.round(solid.data.lineWidth ?? 3);
                return (
                  <button
                    key={w}
                    type="button"
                    aria-pressed={curW === w}
                    onClick={() => updateSolid({ lineWidth: w })}
                    style={{
                      ...buttonStyle(curW === w),
                      minHeight: 28,
                      padding: '4px 9px',
                    }}
                  >
                    {w}px
                  </button>
                );
              })}
            </div>
            <div style={styles.row}>
              {(
                [
                  ['auto', 'Tự động SGK', 'Auto'],
                  ['solid', '━ Liền', '━ Solid'],
                  ['dashed', '┅ Đứt', '┅ Dashed'],
                ] as const
              ).map(([val, lblVi, lblEn]) => {
                const active = (solid.data.lineStyle ?? 'auto') === val;
                return (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateSolid({ lineStyle: val })}
                    style={{
                      ...buttonStyle(active),
                      minHeight: 28,
                      padding: '4px 9px',
                    }}
                  >
                    {locale === 'en' ? lblEn : lblVi}
                  </button>
                );
              })}
            </div>
          </div>

          <label style={styles.field}>
            <span
              style={{
                ...styles.label,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              {t('Độ đậm nhạt tổng thể', 'Overall Opacity')}
              <output
                style={{
                  color: '#bfdbfe',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {Math.round((solid.data.opacity ?? 1) * 100)}%
              </output>
            </span>
            <input
              type="range"
              min={15}
              max={100}
              step={5}
              value={Math.round((solid.data.opacity ?? 1) * 100)}
              onChange={(event) =>
                updateSolid({
                  opacity: event.currentTarget.valueAsNumber / 100,
                })
              }
              style={{
                width: '100%',
                margin: 0,
                accentColor: '#60a5fa',
                cursor: 'pointer',
              }}
            />
          </label>

          <label style={styles.field}>
            <span
              style={{
                ...styles.label,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              {t('Độ phủ mờ mặt khối', 'Face Fill Opacity')}
              <output
                style={{
                  color: '#bfdbfe',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {Math.round((solid.data.fillOpacity ?? 0.22) * 100)}%
              </output>
            </span>
            <input
              type="range"
              min={0}
              max={60}
              step={5}
              value={Math.round((solid.data.fillOpacity ?? 0.22) * 100)}
              onChange={(event) =>
                updateSolid({
                  fillOpacity: event.currentTarget.valueAsNumber / 100,
                })
              }
              style={{
                width: '100%',
                margin: 0,
                accentColor: '#34d399',
                cursor: 'pointer',
              }}
            />
          </label>

          <label style={styles.field}>
            <span
              style={{
                ...styles.label,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              {t('Kích thước khối', 'Solid Scale')}

              <output
                style={{
                  color: '#bfdbfe',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {Math.round(solid.data.scale)}
              </output>
            </span>

            <input
              type="range"
              min={80}
              max={240}
              step={1}
              value={solid.data.scale}
              onChange={(event) =>
                updateSolid({
                  scale: event.currentTarget.valueAsNumber,
                })
              }
              style={{
                width: '100%',
                margin: 0,
                accentColor: '#60a5fa',
                cursor: 'pointer',
              }}
            />
          </label>

          <div style={styles.field}>
            <span style={styles.label}>{t('Góc nhìn nhanh', 'Quick Views')}</span>

            <div style={styles.grid}>
              <button
                type="button"
                onClick={() =>
                  updateSolid({ yaw: 0.52, pitch: 0.38, orientation: undefined })
                }
                style={styles.button}
              >
                <Box size={14} aria-hidden="true" />
                {t('Góc chuẩn SGK', 'Standard View')}
              </button>

              <button
                type="button"
                onClick={() =>
                  updateSolid({ yaw: 0, pitch: 1.42, orientation: undefined })
                }
                style={styles.button}
              >
                <Eye size={14} aria-hidden="true" />
                {t('Nhìn từ trên', 'Top View')}
              </button>
            </div>
          </div>

          {!['cone', 'cylinder', 'sphere'].includes(solid.data.preset) && (
            <button
              id="solid3d-explode-2d-btn"
              type="button"
              title={t(
                'Rã khối 3D ở góc nhìn hiện tại thành các điểm và đoạn thẳng 2D độc lập',
                'Explode the 3D solid at the current view into independent 2D points and segments',
              )}
              onClick={() => {
                if (boardStore.explodeSolid3D(solid.id)) {
                  onSelectSolid(null);
                  boardStore.setActiveTool('select');
                }
              }}
              style={{
                ...styles.button,
                width: '100%',
                marginTop: 12,
                borderColor: 'rgba(56, 189, 248, 0.45)',
                background: 'rgba(14, 165, 233, 0.14)',
                color: '#7dd3fc',
              }}
            >
              <Layers size={15} aria-hidden="true" />
              {t('Rã thành hình 2D độc lập', 'Explode to 2D Geometry')}
            </button>
          )}

          <button
            type="button"
            onClick={removeSolid}
            style={{
              ...styles.button,
              ...styles.danger,
              width: '100%',
              marginTop: 8,
            }}
          >
            <Trash2 size={15} aria-hidden="true" />
            {t('Xóa khối 3D', 'Delete 3D Solid')}
          </button>
        </section>
      )}
    </aside>
  );
}

export default Solid3DDock;