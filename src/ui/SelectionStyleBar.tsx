import { useLayoutEffect, useState, type CSSProperties } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  Lasso,
  Minimize2,
  PenTool,
  RotateCcw,
  Scissors,
  Sparkles,
  SquareDashed,
  Trash2,
} from 'lucide-react';

import { boardStore, type BoardStoreSnapshot } from '../core/store';
import type { GeometryObjectItem, PdfGapPattern } from '../core/types';
import { isPdfExpandableImage } from '../core/pdfGapEngine';
import { collectGeoDeleteIds } from '../plugins/selectPlugin';
import { useLocale, tr } from '../core/i18n';

interface SelectionStyleBarProps {
  snapshot: BoardStoreSnapshot;
}

const QUICK_COLORS = [
  { value: '#0f172a', label: 'Đen', labelEn: 'Black' },
  { value: '#dc2626', label: 'Đỏ', labelEn: 'Red' },
  { value: '#2563eb', label: 'Xanh dương', labelEn: 'Blue' },
  { value: '#16a34a', label: 'Xanh lá', labelEn: 'Green' },
  { value: '#d97706', label: 'Cam', labelEn: 'Orange' },
  { value: '#f8fafc', label: 'Trắng', labelEn: 'White' },
] as const;

const THICKNESS_OPTIONS = [2, 3, 5, 8] as const;

const DASHABLE_GEO_KINDS = new Set<GeometryObjectItem['kind']>([
  'segment',
  'line',
  'ray',
  'vector',
  'perpendicular',
  'parallel',
  'perp-bisector',
  'angle-bisector',
  'circle',
  'circle-radius',
  'circumcircle',
  'incircle',
  'tangent',
  'polygon',
  'regular-polygon',
]);

const barStyle: CSSProperties = {
  position: 'fixed',
  top: 64,
  left: '50%',
  transform: 'translateX(-50%)',
  zIndex: 38,
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  justifyContent: 'center',
  gap: 7,
  width: 'max-content',
  maxWidth: 'calc(100vw - 24px)',
  padding: '5px 10px',
  borderRadius: 14,
  border: '1px solid rgba(148, 163, 184, 0.24)',
  background: 'rgba(15, 23, 42, 0.92)',
  backdropFilter: 'blur(18px)',
  boxShadow: '0 10px 30px rgba(0, 0, 0, 0.34)',
  color: '#e2e8f0',
  fontSize: 12,
};

const groupStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
};

const dividerStyle: CSSProperties = {
  width: 1,
  height: 20,
  background: 'rgba(148, 163, 184, 0.24)',
  flexShrink: 0,
};

const pillBtnBase: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 5,
  height: 28,
  padding: '0 9px',
  borderRadius: 8,
  border: '1px solid rgba(148, 163, 184, 0.2)',
  background: 'rgba(148, 163, 184, 0.08)',
  color: '#cbd5e1',
  fontFamily: 'inherit',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

function pillBtn(active: boolean): CSSProperties {
  return active
    ? {
        ...pillBtnBase,
        borderColor: 'rgba(96, 165, 250, 0.72)',
        background: '#2563eb',
        color: '#ffffff',
      }
    : pillBtnBase;
}

export function SelectionStyleBar({ snapshot }: SelectionStyleBarProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const [topOffset, setTopOffset] = useState(64);

  useLayoutEffect(() => {
    const queryToolbar = () =>
      window.document.querySelector<HTMLElement>(
        '#teacher-floating-toolbar, .teacher-toolbar',
      );
    const updateTop = () => {
      const tb = queryToolbar();
      if (!tb) {
        setTopOffset(64);
        return;
      }
      const rect = tb.getBoundingClientRect();
      // Only offset below top-docked toolbars (ignore bottom-docked Swiss Drafting CAD bar)
      if (rect.height > 0 && rect.top < 120) {
        setTopOffset(Math.max(64, Math.ceil(rect.bottom + 8)));
      } else {
        setTopOffset(14);
      }
    };
    updateTop();
    window.addEventListener('resize', updateTop);
    const tb = queryToolbar();
    const ro = typeof ResizeObserver !== 'undefined' && tb ? new ResizeObserver(updateTop) : null;
    if (ro && tb) ro.observe(tb);
    return () => {
      window.removeEventListener('resize', updateTop);
      ro?.disconnect();
    };
  }, [snapshot.toolSettings.activeToolId]);

  const { toolSettings, selection, document } = snapshot;
  const activePage =
    document.pages[document.activePageIndex] ?? document.pages[0];

  const isSelectTool = toolSettings.activeToolId === 'select';
  const isPdfGapTool = toolSettings.activeToolId === 'pdf-gap';
  const selectMode = toolSettings.selectMode ?? 'rect';

  const pdfImagesOnPage = activePage.images.filter(isPdfExpandableImage);
  const activePdfImage =
    activePage.images.find(
      (img) => selection.imageIds.includes(img.id) && isPdfExpandableImage(img),
    ) ?? pdfImagesOnPage[0] ?? null;

  const totalSelected =
    selection.strokeIds.length +
    selection.imageIds.length +
    selection.latexIds.length +
    selection.geoIds.length;

  if (!isSelectTool && !isPdfGapTool && totalSelected === 0 && !activePdfImage) {
    return null;
  }

  const selectedStrokes =
    selection.strokeIds.length > 0
      ? activePage.strokes.filter((s) => selection.strokeIds.includes(s.id))
      : [];
  const selectedImages =
    selection.imageIds.length > 0
      ? activePage.images.filter((i) => selection.imageIds.includes(i.id))
      : [];
  const selectedLatex =
    selection.latexIds.length > 0
      ? activePage.latexNodes.filter((n) => selection.latexIds.includes(n.id))
      : [];
  const selectedGeos =
    selection.geoIds.length > 0
      ? activePage.geometryObjects.filter((g) => selection.geoIds.includes(g.id))
      : [];

  const selectedSolids = selectedGeos.filter(
    (g): g is Extract<GeometryObjectItem, { kind: 'solid-3d' }> =>
      g.kind === 'solid-3d',
  );
  const hasSolids = selectedSolids.length > 0;
  const onlySolids =
    hasSolids &&
    selectedSolids.length === selectedGeos.length &&
    selectedStrokes.length === 0 &&
    selectedImages.length === 0 &&
    selectedLatex.length === 0;

  const hasColorable =
    selectedStrokes.length > 0 ||
    selectedLatex.length > 0 ||
    selectedGeos.length > 0;

  const hasThickness =
    selectedStrokes.length > 0 || selectedGeos.length > 0;

  const hasDashable2d = selectedGeos.some((g) => DASHABLE_GEO_KINDS.has(g.kind));
  const hasDashable =
    selectedStrokes.length > 0 || hasDashable2d || hasSolids;

  // Read representative current values
  const primaryColor =
    selectedSolids[0]?.color ??
    selectedGeos[0]?.color ??
    selectedStrokes[0]?.color ??
    selectedLatex[0]?.color ??
    '#2563eb';

  const primaryOpacity =
    selectedSolids[0]?.data.opacity ??
    (selectedGeos[0] as { opacity?: number } | undefined)?.opacity ??
    selectedStrokes[0]?.opacity ??
    selectedImages[0]?.opacity ??
    1;

  const primarySize =
    selectedSolids[0]?.data.lineWidth ??
    (selectedGeos[0] as { lineWidth?: number } | undefined)?.lineWidth ??
    selectedStrokes[0]?.size ??
    3;

  const primaryDashed =
    selectedStrokes[0]?.dashed ??
    Boolean((selectedGeos[0] as { dashed?: boolean } | undefined)?.dashed);

  const primarySolid = selectedSolids[0];
  const solidLineStyle = primarySolid?.data.lineStyle ?? 'auto';
  const solidFillOpacity = primarySolid?.data.fillOpacity ?? 0.22;

  const handleDelete = (): void => {
    const extraGeoIds: string[] = [];
    for (const gid of selection.geoIds) {
      extraGeoIds.push(
        ...collectGeoDeleteIds(activePage.geometryObjects, gid),
      );
    }
    boardStore.deleteSelection(extraGeoIds);
  };

  return (
    <div
      id="selection-style-bar"
      className="selection-style-bar glass-panel"
      role="toolbar"
      aria-label={t('Thanh tùy chỉnh vùng chọn và đối tượng', 'Selection and object style toolbar')}
      style={{ ...barStyle, top: topOffset }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {isSelectTool && (
        <div style={groupStyle} role="group" aria-label={t('Chế độ chọn nhiều đối tượng', 'Multi-select mode')}>
          <button
            type="button"
            id="select-mode-rect"
            aria-pressed={selectMode === 'rect'}
            title={t('Kéo tạo khung hình chữ nhật để chọn nhiều đối tượng', 'Drag a rectangle to select multiple objects')}
            onClick={() => boardStore.updateToolSettings({ selectMode: 'rect' })}
            style={pillBtn(selectMode === 'rect')}
          >
            <SquareDashed size={14} aria-hidden="true" />
            <span>{t('Khung chọn', 'Marquee')}</span>
          </button>
          <button
            type="button"
            id="select-mode-lasso"
            aria-pressed={selectMode === 'lasso'}
            title={t('Vẽ đường khoanh tự do bao quanh các đối tượng cần chọn', 'Draw a freehand lasso around objects to select')}
            onClick={() => boardStore.updateToolSettings({ selectMode: 'lasso' })}
            style={pillBtn(selectMode === 'lasso')}
          >
            <Lasso size={14} aria-hidden="true" />
            <span>{t('Khoanh tự do', 'Lasso')}</span>
          </button>
        </div>
      )}

      {activePdfImage && (
        <>
          {isSelectTool && <span style={dividerStyle} aria-hidden="true" />}
          <div style={groupStyle} role="group" aria-label={t('Kéo giãn câu hỏi PDF', 'PDF answer space controls')}>
            <button
              type="button"
              id="pdf-gap-mode-btn"
              aria-pressed={isPdfGapTool}
              title={t(
                'Bật chế độ kéo giãn câu hỏi trên PDF để chừa ô vở viết lời giải',
                'Toggle PDF question stretcher to add notebook answer spaces',
              )}
              onClick={() =>
                boardStore.updateToolSettings({
                  activeToolId: isPdfGapTool ? 'pen' : 'pdf-gap',
                })
              }
              style={pillBtn(isPdfGapTool)}
            >
              <Scissors size={13} aria-hidden="true" />
              <span>{t('Kéo giãn câu', 'Expand Qs')}</span>
            </button>

            {(activePdfImage.pdfMeta?.detectedCuts?.length ?? 0) > 0 && (
              <button
                type="button"
                id="pdf-auto-expand-btn"
                title={t(
                  'Tự động tách & chừa ô vở dưới mỗi câu hỏi trên trang PDF này',
                  'Auto-detect questions and insert answer spaces on this PDF page',
                )}
                onClick={() => {
                  boardStore.autoExpandPdfQuestions(activePdfImage.id);
                }}
                style={pillBtnBase}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>{t('Tự tách câu', 'Auto-split')}</span>
              </button>
            )}

            {(isPdfGapTool || (activePdfImage.gaps?.length ?? 0) > 0) && (
              <>
                {(
                  [
                    { id: 'lined', vi: 'Dòng kẻ', en: 'Lined' },
                    { id: 'grid', vi: 'Ô ly', en: 'Grid' },
                    { id: 'dots', vi: 'Chấm', en: 'Dots' },
                    { id: 'blank', vi: 'Trắng', en: 'Blank' },
                  ] as const
                ).map((pat) => {
                  const curPattern: PdfGapPattern =
                    activePdfImage.pdfMeta?.defaultGapPattern ??
                    activePdfImage.gaps?.[0]?.pattern ??
                    'lined';
                  return (
                    <button
                      key={pat.id}
                      type="button"
                      id={`pdf-gap-style-${pat.id}`}
                      aria-pressed={curPattern === pat.id}
                      onClick={() =>
                        boardStore.setPdfGapsPattern(activePdfImage.id, pat.id)
                      }
                      style={{
                        ...pillBtn(curPattern === pat.id),
                        padding: '0 7px',
                        fontSize: 11.5,
                      }}
                    >
                      {locale === 'en' ? pat.en : pat.vi}
                    </button>
                  );
                })}
              </>
            )}

            {(activePdfImage.gaps?.length ?? 0) > 0 && (
              <button
                type="button"
                id="pdf-collapse-all-btn"
                title={t('Gộp lại tất cả các ô khoảng trống', 'Collapse all answer spaces')}
                onClick={() => boardStore.collapseAllPdfGaps(activePdfImage.id)}
                style={pillBtnBase}
              >
                <Minimize2 size={13} aria-hidden="true" />
                <span>{t('Gộp ô', 'Collapse')}</span>
              </button>
            )}

            {isPdfGapTool && (
              <button
                type="button"
                id="pdf-gap-done-btn"
                title={t('Xong — quay lại Bút viết để giải bài', 'Done — return to Pen to write solutions')}
                onClick={() =>
                  boardStore.updateToolSettings({ activeToolId: 'pen' })
                }
                style={{
                  ...pillBtnBase,
                  borderColor: 'rgba(52, 211, 153, 0.5)',
                  background: 'rgba(16, 185, 129, 0.2)',
                  color: '#6ee7b7',
                }}
              >
                <PenTool size={13} aria-hidden="true" />
                <span>{t('Viết bài', 'Write')}</span>
              </button>
            )}
          </div>
        </>
      )}

      {totalSelected > 0 && (
        <>
          {isSelectTool && <span style={dividerStyle} aria-hidden="true" />}

          {totalSelected > 1 && (
            <span
              id="selection-count-badge"
              style={{
                padding: '2px 8px',
                borderRadius: 999,
                background: 'rgba(59, 130, 246, 0.22)',
                border: '1px solid rgba(96, 165, 250, 0.4)',
                color: '#bfdbfe',
                fontWeight: 700,
                fontSize: 11,
              }}
            >
              {t(`${totalSelected} mục`, `${totalSelected} items`)}
            </span>
          )}

          {hasColorable && (
            <div style={groupStyle} aria-label={t('Màu đối tượng', 'Object color')}>
              {QUICK_COLORS.map(({ value, label, labelEn }) => {
                const active =
                  primaryColor.toLowerCase() === value.toLowerCase();
                const colorName = locale === 'en' ? labelEn : label;
                return (
                  <button
                    key={value}
                    type="button"
                    title={t(`Đổi màu ${colorName}`, `Color: ${colorName}`)}
                    aria-label={t(`Đổi màu ${colorName}`, `Color: ${colorName}`)}
                    aria-pressed={active}
                    onClick={() =>
                      boardStore.applySelectionStyle({ color: value })
                    }
                    style={{
                      width: 22,
                      height: 22,
                      padding: 0,
                      borderRadius: '50%',
                      background: value,
                      border: active
                        ? '2px solid #ffffff'
                        : '1px solid rgba(148, 163, 184, 0.5)',
                      boxShadow: active ? '0 0 0 2px #3b82f6' : 'none',
                      cursor: 'pointer',
                    }}
                  />
                );
              })}

              <input
                id="sel-custom-color"
                type="color"
                value={
                  /^#[0-9a-f]{6}$/i.test(primaryColor)
                    ? primaryColor
                    : '#2563eb'
                }
                title={t('Chọn màu tùy ý', 'Custom color')}
                aria-label={t('Chọn màu tùy ý', 'Custom color')}
                onChange={(e) =>
                  boardStore.applySelectionStyle({ color: e.target.value })
                }
                style={{
                  width: 24,
                  height: 24,
                  padding: 1,
                  borderRadius: 6,
                  border: '1px solid rgba(148, 163, 184, 0.35)',
                  background: '#1e293b',
                  cursor: 'pointer',
                }}
              />
            </div>
          )}

          <span style={dividerStyle} aria-hidden="true" />

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              color: '#cbd5e1',
              fontSize: 11,
              fontWeight: 600,
            }}
            title={t('Điều chỉnh độ đậm nhạt (Opacity)', 'Adjust opacity')}
          >
            <span>{t('Đậm', 'Opacity')}</span>
            <input
              id="sel-opacity-slider"
              type="range"
              min={15}
              max={100}
              step={5}
              value={Math.round(primaryOpacity * 100)}
              aria-label={t('Độ đậm nhạt', 'Opacity')}
              onChange={(e) =>
                boardStore.applySelectionStyle({
                  opacity: e.currentTarget.valueAsNumber / 100,
                })
              }
              style={{
                width: 68,
                margin: 0,
                accentColor: '#60a5fa',
                cursor: 'pointer',
              }}
            />
            <span
              style={{
                minWidth: 30,
                color: '#93c5fd',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {Math.round(primaryOpacity * 100)}%
            </span>
          </label>

          {hasThickness && (
            <>
              <span style={dividerStyle} aria-hidden="true" />
              <div style={groupStyle} aria-label={t('Độ dày nét', 'Stroke thickness')}>
                {THICKNESS_OPTIONS.map((sz) => {
                  const active = Math.round(primarySize) === sz;
                  return (
                    <button
                      key={sz}
                      type="button"
                      id={`sel-size-${sz}`}
                      aria-pressed={active}
                      title={t(`Độ dày ${sz}px`, `Thickness ${sz}px`)}
                      onClick={() =>
                        boardStore.applySelectionStyle({ size: sz })
                      }
                      style={{
                        ...pillBtn(active),
                        minWidth: 26,
                        padding: '0 6px',
                      }}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {hasDashable && (
            <>
              <span style={dividerStyle} aria-hidden="true" />
              {onlySolids ? (
                <div style={groupStyle} role="group" aria-label={t('Kiểu nét khối 3D', '3D solid edge style')}>
                  {(
                    [
                      ['auto', t('Tự động', 'Auto')],
                      ['solid', t('Liền', 'Solid')],
                      ['dashed', t('Đứt', 'Dashed')],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      id={`sel-solid-line-${val}`}
                      aria-pressed={solidLineStyle === val}
                      title={
                        val === 'auto'
                          ? t('Cạnh khuất nét đứt, cạnh thấy nét liền (chuẩn SGK)', 'Hidden edges dashed, visible edges solid')
                          : val === 'solid'
                            ? t('Tất cả cạnh nét liền', 'All edges solid')
                            : t('Tất cả cạnh nét đứt', 'All edges dashed')
                      }
                      onClick={() =>
                        boardStore.applySelectionStyle({ solidLineStyle: val })
                      }
                      style={pillBtn(solidLineStyle === val)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={groupStyle} role="group" aria-label={t('Kiểu nét liền hoặc nét đứt', 'Solid or dashed line style')}>
                  <button
                    type="button"
                    id="sel-dashed-solid"
                    aria-pressed={!primaryDashed}
                    title={t('Chuyển sang nét liền', 'Switch to solid line')}
                    onClick={() =>
                      boardStore.applySelectionStyle({ dashed: false })
                    }
                    style={pillBtn(!primaryDashed)}
                  >
                    {t('━ Liền', '━ Solid')}
                  </button>
                  <button
                    type="button"
                    id="sel-dashed-dashed"
                    aria-pressed={primaryDashed}
                    title={t('Chuyển sang nét đứt', 'Switch to dashed line')}
                    onClick={() =>
                      boardStore.applySelectionStyle({ dashed: true })
                    }
                    style={pillBtn(primaryDashed)}
                  >
                    {t('┅ Đứt', '┅ Dashed')}
                  </button>
                </div>
              )}
            </>
          )}

          {onlySolids && primarySolid && (
            <>
              <span style={dividerStyle} aria-hidden="true" />
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  color: '#cbd5e1',
                  fontSize: 11,
                  fontWeight: 600,
                }}
                title={t('Độ phủ mờ mặt khối 3D', '3D face fill opacity')}
              >
                <span>{t('Phủ mặt', 'Face fill')}</span>
                <input
                  id="sel-solid-fill-slider"
                  type="range"
                  min={0}
                  max={60}
                  step={5}
                  value={Math.round(solidFillOpacity * 100)}
                  aria-label={t('Độ phủ mờ mặt khối 3D', '3D face fill opacity')}
                  onChange={(e) =>
                    boardStore.applySelectionStyle({
                      solidFillOpacity: e.currentTarget.valueAsNumber / 100,
                    })
                  }
                  style={{
                    width: 54,
                    margin: 0,
                    accentColor: '#34d399',
                    cursor: 'pointer',
                  }}
                />
              </label>

              <button
                type="button"
                aria-pressed={primarySolid.data.showAltitude}
                title={t('Bật/tắt đường cao & góc vuông', 'Toggle altitude & right angle')}
                onClick={() =>
                  boardStore.applySelectionStyle({
                    solidShowAltitude: !primarySolid.data.showAltitude,
                  })
                }
                style={pillBtn(primarySolid.data.showAltitude)}
              >
                {t('Đường cao', 'Altitude')}
              </button>

              <button
                type="button"
                aria-pressed={primarySolid.data.showOxyz}
                title={t('Bật/tắt trục Oxyz', 'Toggle Oxyz axes')}
                onClick={() =>
                  boardStore.applySelectionStyle({
                    solidShowOxyz: !primarySolid.data.showOxyz,
                  })
                }
                style={pillBtn(primarySolid.data.showOxyz)}
              >
                Oxyz
              </button>

              <button
                type="button"
                title={t('Đặt lại góc nhìn 3D chuẩn SGK', 'Reset 3D viewing angle')}
                onClick={() =>
                  boardStore.applySelectionStyle({ resetSolidRotation: true })
                }
                style={pillBtnBase}
              >
                <RotateCcw size={13} aria-hidden="true" />
              </button>

              {selection.solidSubTarget && (
                <>
                  {(selection.solidSubTarget.kind === 'vertex' ||
                    selection.solidSubTarget.kind === 'edge-point') && (
                    <button
                      type="button"
                      id="sel-3d-rename-btn"
                      title={t('Đổi tên đỉnh / điểm 3D đang chọn', 'Rename selected 3D vertex / point')}
                      onClick={() => {
                        const sub = selection.solidSubTarget;
                        if (!sub || !primarySolid) return;
                        if (sub.kind === 'vertex') {
                          const cur =
                            primarySolid.data.vertexLabels?.[sub.vertexKey]?.trim() ||
                            sub.vertexKey;
                          window.dispatchEvent(
                            new CustomEvent('gauss:rename-point', {
                              detail: {
                                scope: '3d',
                                solidId: primarySolid.id,
                                pointId: sub.vertexKey,
                                isEdgePoint: false,
                                currentLabel: cur,
                              },
                            }),
                          );
                        } else if (sub.kind === 'edge-point') {
                          const ep = primarySolid.data.edgePoints.find(
                            (p) => p.id === sub.pointId,
                          );
                          if (ep) {
                            window.dispatchEvent(
                              new CustomEvent('gauss:rename-point', {
                                detail: {
                                  scope: '3d',
                                  solidId: primarySolid.id,
                                  pointId: ep.id,
                                  isEdgePoint: true,
                                  currentLabel: ep.label,
                                },
                              }),
                            );
                          }
                        }
                      }}
                      style={{
                        ...pillBtnBase,
                        borderColor: 'rgba(250, 204, 21, 0.45)',
                        background: 'rgba(250, 204, 21, 0.14)',
                        color: '#fde047',
                      }}
                    >
                      {t('Đổi tên', 'Rename')}
                    </button>
                  )}

                  <button
                    type="button"
                    id="sel-3d-whole-btn"
                    title={t('Chuyển về chọn toàn bộ khối 3D', 'Select entire 3D solid')}
                    onClick={() =>
                      boardStore.setSelection({
                        strokeIds: [],
                        imageIds: [],
                        latexIds: [],
                        geoIds: [primarySolid.id],
                        solidSubTarget: null,
                      })
                    }
                    style={{
                      ...pillBtnBase,
                      borderColor: 'rgba(56, 189, 248, 0.45)',
                      background: 'rgba(14, 165, 233, 0.16)',
                      color: '#7dd3fc',
                    }}
                  >
                    {t('Cả khối 3D', 'Whole 3D')}
                  </button>
                </>
              )}

              {!selection.solidSubTarget &&
                !['cone', 'cylinder', 'sphere'].includes(primarySolid.data.preset) && (
                  <button
                    type="button"
                    id="sel-3d-explode-btn"
                    title={t('Rã khối 3D thành các điểm & đoạn thẳng 2D độc lập', 'Explode 3D solid into independent 2D points & segments')}
                    onClick={() => boardStore.explodeSolid3D(primarySolid.id)}
                    style={{
                      ...pillBtnBase,
                      borderColor: 'rgba(56, 189, 248, 0.45)',
                      background: 'rgba(14, 165, 233, 0.14)',
                      color: '#7dd3fc',
                    }}
                  >
                    {t('Rã 2D', 'Explode 2D')}
                  </button>
                )}
            </>
          )}

          <span style={dividerStyle} aria-hidden="true" />

          <div style={groupStyle}>
            {selection.geoIds.length > 0 && (() => {
              const selectedGeoItems = (activePage?.geometryObjects ?? []).filter((g) =>
                selection.geoIds.includes(g.id),
              );
              const anyHidden = selectedGeoItems.some((g) => Boolean(g.hidden));
              return (
                <button
                  type="button"
                  id="sel-toggle-hidden-btn"
                  title={
                    anyHidden
                      ? t('Hiện lại các đối tượng hình học đang chọn', 'Show selected geometry objects')
                      : t('Ẩn đối tượng hình học (vẫn giữ nguyên các giao điểm phụ thuộc!)', 'Hide geometry object (dependent intersections remain intact)')
                  }
                  onClick={() => {
                    boardStore.setGeometryHidden(selection.geoIds, !anyHidden);
                    if (!anyHidden) {
                      boardStore.clearSelection();
                    }
                  }}
                  style={{
                    ...pillBtnBase,
                    borderColor: anyHidden
                      ? 'rgba(74, 222, 128, 0.48)'
                      : 'rgba(250, 204, 21, 0.42)',
                    background: anyHidden
                      ? 'rgba(22, 163, 74, 0.16)'
                      : 'rgba(250, 204, 21, 0.12)',
                    color: anyHidden ? '#86efac' : '#fde047',
                  }}
                >
                  {anyHidden ? (
                    <>
                      <Eye size={13} aria-hidden="true" />
                      <span>{t('Hiện lại', 'Show')}</span>
                    </>
                  ) : (
                    <>
                      <EyeOff size={13} aria-hidden="true" />
                      <span>{t('Ẩn hình', 'Hide')}</span>
                    </>
                  )}
                </button>
              );
            })()}

            <button
              type="button"
              id="sel-duplicate-btn"
              title={t('Nhân đôi các đối tượng đang chọn (Ctrl+D)', 'Duplicate selected objects (Ctrl+D)')}
              onClick={() => boardStore.duplicateSelection()}
              style={pillBtnBase}
            >
              <Copy size={13} aria-hidden="true" />
              <span>{t('Nhân đôi', 'Duplicate')}</span>
            </button>

            <button
              type="button"
              id="sel-delete-btn"
              title={t('Xóa các đối tượng đang chọn (Delete)', 'Delete selected objects (Delete)')}
              onClick={handleDelete}
              style={{
                ...pillBtnBase,
                borderColor: 'rgba(248, 113, 113, 0.35)',
                background: 'rgba(239, 68, 68, 0.14)',
                color: '#fca5a5',
              }}
            >
              <Trash2 size={13} aria-hidden="true" />
              <span>{t('Xóa', 'Delete')}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default SelectionStyleBar;
