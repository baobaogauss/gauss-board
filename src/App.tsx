import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
} from 'react';

import { BoardCanvas } from './canvas/BoardCanvas';
import { boardStore } from './core/store';
import { boardRecorder } from './core/recorderService';
import { createDefaultSolid3D, getSolid3DBounds } from './core/solid3dEngine';
import { findSmartInsertRect } from './core/smartPlacement';
import {
  isDarkBackground,
  type LatexBgMode,
  type PdfGapPattern,
  type PdfImportPlacement,
  type Solid3DPresetKind,
} from './core/types';
import { toolRegistry } from './core/registry';
import { registerBuiltins } from './plugins/registerBuiltins';
import Toolbar from './ui/Toolbar';
import { GeometryDock } from './ui/GeometryDock';
import { GeoGebraPanel } from './ui/GeoGebraPanel';
import { Solid3DDock } from './ui/Solid3DDock';
import { AlgebraDock } from './ui/AlgebraDock';
import { LatexDock } from './ui/LatexDock';
import { PdfImportModal } from './ui/PdfImportModal';
import { FileMenuPopover } from './ui/FileMenuPopover';
import { SelectionStyleBar } from './ui/SelectionStyleBar';
import { CasioPanel } from './ui/CasioPanel';
import { LiveClassroomDock } from './ui/LiveClassroomDock';
import { LessonTutorDock } from './ui/LessonTutorDock';
import { LicenseModal } from './ui/LicenseModal';
import { AccountModal } from './ui/AccountModal';
import { WebcamPipOverlay } from './ui/WebcamPipOverlay';
import { useLicense } from './core/licenseStore';
import { useCompactViewport } from './core/useCompactViewport';
import { calculatorStore } from './core/casio/calculatorStore';
import { liveTeacherStore } from './core/live/liveTeacherStore';
import {
  ensureLatexNodeReady,
  getLatexBounds,
  getLatexInkMetrics,
} from './core/latexEngine';
import {
  assertNoUnicodeMath,
  enforcePureLatex,
  formatProblemForBoxWidth,
  latexBlockToInlineSource,
  lineToLatex,
} from './core/tutor/problemFormatter';
import { inferVisualCuesForStep, normalizeLessonScript } from './core/tutor/stepDecomposer';
import { solveGeometricConstraints } from './core/tutor/geoConstraintSolver';
import {
  formatVerificationFeedbackForAi,
  verifyLessonMathematics,
} from './core/tutor/mathVerifier';
import { compressProblemImageDataUrl } from './core/tutor/imageCompress';
import { tutorStore } from './core/tutor/tutorStore';
import { resolveGeometry } from './core/geometryEngine';
import {
  OneEuroFilter2D,
  PressureSmoother,
  clipStylusHooks,
  polishCompletedStroke,
} from './core/inkEngine';
import { measureLatexSize } from './core/latexEngine';
import {
  exportDocumentToPdfBytes,
  importPdfToBoardPages,
  inspectPdfBytes,
  parsePageRange,
} from './core/pdfService';
import { parseGboardFile, serializeGboardFile } from './core/gboardFile';
import { exprToLatex } from './core/exprToLatex';
import { analyzeVariationTable } from './core/variationEngine';
import { graphPlaybackStore } from './core/graphPlaybackStore';
import {
  analyzeDerivativeAt,
  computeRiemannAndIntegral,
} from './core/pedagogicalGraphEngine';
import { compileGraphEvaluator } from './core/algebraEngine';
import { collectGeoDeleteIds } from './plugins/selectPlugin';
import { useLocale, tr, type Locale } from './core/i18n';

registerBuiltins();
(window as unknown as { __gaussBoardRecorder?: typeof boardRecorder; __gaussBoardStore?: typeof boardStore; __gaussBoardInkPro?: unknown }).__gaussBoardRecorder = boardRecorder;
(window as unknown as { __gaussBoardStore?: typeof boardStore }).__gaussBoardStore = boardStore;
(window as unknown as { __gaussBoardInkPro?: unknown }).__gaussBoardInkPro = {
  OneEuroFilter2D,
  PressureSmoother,
  clipStylusHooks,
  polishCompletedStroke,
};
(window as unknown as { __gaussBoardAlgebraPro?: unknown }).__gaussBoardAlgebraPro = {
  exprToLatex,
  analyzeVariationTable,
  graphPlaybackStore,
  analyzeDerivativeAt,
  computeRiemannAndIntegral,
  compileGraphEvaluator,
};
(window as unknown as { __gaussBoardCasio?: unknown }).__gaussBoardCasio = {
  store: calculatorStore,
};
(window as unknown as { __gaussBoardTutor?: unknown }).__gaussBoardTutor = {
  store: tutorStore,
  getLatexBounds,
  getLatexInkMetrics,
  ensureLatexNodeReady,
  formatProblemForBoxWidth,
  enforcePureLatex,
  assertNoUnicodeMath,
  latexBlockToInlineSource,
  lineToLatex,
  inferVisualCuesForStep,
  normalizeLessonScript,
  solveGeometricConstraints,
  verifyLessonMathematics,
  formatVerificationFeedbackForAi,
  compressProblemImageDataUrl,
};
(window as unknown as { __gaussBoardLive?: unknown }).__gaussBoardLive = {
  store: liveTeacherStore,
};

const MAX_IMAGE_WIDTH = 960;
const MAX_IMAGE_HEIGHT = 640;

function readImageFile(file: Blob, locale: Locale): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error(tr('Không thể đọc dữ liệu hình ảnh.', 'Unable to read image data.', locale)));
      }
    };

    reader.onerror = () =>
      reject(reader.error ?? new Error(tr('Không thể đọc tệp ảnh.', 'Unable to read image file.', locale)));

    reader.onabort = () =>
      reject(new Error(tr('Đã hủy đọc tệp ảnh.', 'Image reading aborted.', locale)));

    reader.readAsDataURL(file);
  });
}

function getImageDimensions(
  source: string,
  locale: Locale,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => {
      if (image.naturalWidth <= 0 || image.naturalHeight <= 0) {
        reject(new Error(tr('Kích thước hình ảnh không hợp lệ.', 'Invalid image dimensions.', locale)));
        return;
      }

      resolve({
        width: image.naturalWidth,
        height: image.naturalHeight,
      });
    };

    image.onerror = () =>
      reject(new Error(tr('Không thể tải hình ảnh.', 'Unable to load image.', locale)));

    image.src = source;
  });
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return (
    target.isContentEditable ||
    target.closest('input, textarea, select') !== null
  );
}

function getBaseFileName(filePath: string | null): string | null {
  if (!filePath) return null;
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

export default function App() {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const role = boardStore.role;

  const snapshot = useSyncExternalStore(
    boardStore.subscribe,
    boardStore.getSnapshot
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pdfAbortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);
  const [geometryDockOpen, setGeometryDockOpen] = useState(false);
  const [solid3dDockOpen, setSolid3dDockOpen] = useState(false);
  const [algebraDockOpen, setAlgebraDockOpen] = useState(false);
  const [latexDockOpen, setLatexDockOpen] = useState(false);
  const [frontPanel, setFrontPanel] = useState<'casio' | 'latex'>('casio');
  const license = useLicense();
  const isCompact = useCompactViewport();
  const [licenseModalOpen, setLicenseModalOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [lockedFeatureLabel, setLockedFeatureLabel] = useState<string | null>(null);

  const requirePro = useCallback(
    (featureVi: string, featureEn: string): boolean => {
      if (license.isPro) return true;
      setLockedFeatureLabel(tr(featureVi, featureEn, locale));
      setLicenseModalOpen(true);
      return false;
    },
    [license.isPro, locale],
  );
  const [liveDockOpen, setLiveDockOpen] = useState(false);
  const [tutorDockOpen, setTutorDockOpen] = useState(false);
  const [editingLatexId, setEditingLatexId] = useState<string | null>(null);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [fileBusyLabel, setFileBusyLabel] = useState<string | null>(null);
  const [pdfImportState, setPdfImportState] = useState<{
    fileName: string;
    data: Uint8Array;
    numPages: number;
    recommendedPlacement: PdfImportPlacement;
    busy: boolean;
    progress: { current: number; total: number } | null;
    error: string | null;
  } | null>(null);
  const [selectedSolidId, setSelectedSolidId] = useState<string | null>(null);
  const [geogebraOpen, setGeogebraOpen] = useState(false);
  const [toolbarCollapsed, setToolbarCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [closePopoversTick, setClosePopoversTick] = useState(0);

  const recSnap = useSyncExternalStore(
    boardRecorder.subscribe,
    boardRecorder.getSnapshot,
  );
  const casioSnap = useSyncExternalStore(
    calculatorStore.subscribe,
    calculatorStore.getSnapshot,
  );
  const liveSnap = useSyncExternalStore(
    liveTeacherStore.subscribe,
    liveTeacherStore.getSnapshot,
  );

  // Sync Electron Teacher fullscreen (Present Mode) state
  useEffect(() => {
    if (role !== 'teacher') return;
    let active = true;
    const api = window.gaussBoard;
    if (api?.getFullscreen) {
      void api.getFullscreen().then((fs) => {
        if (active) setIsFullscreen(Boolean(fs));
      });
    }
    const unsub = api?.onFullscreenChange?.((fs) => {
      setIsFullscreen(Boolean(fs));
    });
    const onWebFs = () => {
      if (!api?.getFullscreen) {
        setIsFullscreen(Boolean(document.fullscreenElement));
      }
    };
    document.addEventListener('fullscreenchange', onWebFs);
    return () => {
      active = false;
      unsub?.();
      document.removeEventListener('fullscreenchange', onWebFs);
    };
  }, [role]);

  const handleToggleFullscreen = useCallback(async () => {
    const api = window.gaussBoard;
    if (api?.toggleFullscreen) {
      const next = await api.toggleFullscreen();
      setIsFullscreen(Boolean(next));
      return;
    }
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      await document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const handleCanvasInteractStart = useCallback(() => {
    setFileMenuOpen(false);
    setClosePopoversTick((n) => n + 1);
  }, []);

  const showToast = useCallback((text: string, isError = false) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setStatusToast({ text, isError });
    if (!isError) {
      toastTimerRef.current = window.setTimeout(() => {
        setStatusToast(null);
        toastTimerRef.current = null;
      }, 4800);
    }
  }, []);
  const [renameTarget, setRenameTarget] = useState<
    | { scope: '2d'; id: string; currentLabel: string }
    | {
        scope: '3d';
        solidId: string;
        pointId: string;
        isEdgePoint: boolean;
        currentLabel: string;
      }
    | null
  >(null);
  const [renameValue, setRenameValue] = useState('');

  // Listen for 2D / 3D point rename events (double-click or Rename tool)
  useEffect(() => {
    if (role !== 'teacher') return;
    const onRename = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (!detail) return;
      setRenameTarget(detail);
      setRenameValue(detail.currentLabel ?? '');
    };
    window.addEventListener('gauss:rename-point', onRename);
    return () => window.removeEventListener('gauss:rename-point', onRename);
  }, [role]);

  // Listen for double-click on a LaTeX formula node to open editor in-place
  useEffect(() => {
    if (role !== 'teacher') return;
    const onEditLatex = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id?: string }>).detail;
      if (!detail?.id) return;
      setGeometryDockOpen(false);
      setSolid3dDockOpen(false);
      setAlgebraDockOpen(false);
      setFileMenuOpen(false);
      setEditingLatexId(detail.id);
      setLatexDockOpen(true);
      boardStore.setSelectedImageId(null);
      boardStore.setSelectedLatexId(detail.id);
    };
    window.addEventListener('gauss:edit-latex', onEditLatex);
    return () => window.removeEventListener('gauss:edit-latex', onEditLatex);
  }, [role]);

  // Keep Teacher window title synchronized with current .gboard filename & unsaved marker
  useEffect(() => {
    if (role !== 'teacher') return;
    const baseName = getBaseFileName(snapshot.currentFilePath);
    const dirtyMark = snapshot.isDirty ? ' *' : '';
    const roleLabel = tr('Giáo viên', 'Teacher', locale);
    const title = baseName
      ? `Gauss Board — ${roleLabel} — ${baseName}${dirtyMark}`
      : `Gauss Board — ${roleLabel}${dirtyMark}`;
    window.gaussBoard?.setWindowTitle(title);
  }, [role, snapshot.currentFilePath, snapshot.isDirty, locale]);

  const commitRename = useCallback(() => {
    if (!renameTarget) return;
    const nextLabel = renameValue.trim();
    if (nextLabel) {
      if (renameTarget.scope === '2d') {
        boardStore.updateGeometryObject(renameTarget.id, (item) =>
          'label' in item ? { ...item, label: nextLabel } : item,
        );
      } else {
        boardStore.updateGeometryObject(renameTarget.solidId, (item) => {
          if (item.kind !== 'solid-3d') return item;
          if (renameTarget.isEdgePoint) {
            return {
              ...item,
              data: {
                ...item.data,
                edgePoints: item.data.edgePoints.map((ep) =>
                  ep.id === renameTarget.pointId ? { ...ep, label: nextLabel } : ep,
                ),
              },
            };
          }
          return {
            ...item,
            data: {
              ...item.data,
              vertexLabels: {
                ...(item.data.vertexLabels ?? {}),
                [renameTarget.pointId]: nextLabel,
              },
            },
          };
        });
      }
    }
    setRenameTarget(null);
  }, [renameTarget, renameValue]);

  // Locus Auto-Animation loop for all point-on-object points on active page
  const locusDirRef = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    if (role !== 'teacher' || !snapshot.toolSettings.locusAnimating) {
      return;
    }
    const timer = window.setInterval(() => {
      const page = boardStore.getPage();
      const sliders = page.geometryObjects.filter(
        (o): o is Extract<typeof o, { kind: 'point-on-object' }> =>
          o.kind === 'point-on-object',
      );
      if (sliders.length === 0) return;
      const scene = resolveGeometry(page.geometryObjects);
      for (const s of sliders) {
        const isCircle = scene.circles.has(s.hostId);
        let nextParam = s.param;
        if (isCircle) {
          nextParam = (s.param + 0.045) % (Math.PI * 2);
        } else {
          const line = scene.lines.get(s.hostId);
          const dir = locusDirRef.current.get(s.id) ?? 1;
          if (line?.infinite) {
            nextParam = s.param + dir * 7;
            if (nextParam > 240) {
              nextParam = 240;
              locusDirRef.current.set(s.id, -1);
            } else if (nextParam < -240) {
              nextParam = -240;
              locusDirRef.current.set(s.id, 1);
            }
          } else {
            nextParam = s.param + dir * 0.015;
            if (nextParam >= 1) {
              nextParam = 1;
              locusDirRef.current.set(s.id, -1);
            } else if (nextParam <= 0) {
              nextParam = 0;
              locusDirRef.current.set(s.id, 1);
            }
          }
        }
        boardStore.updateGeometryObject(s.id, (item) =>
          item.kind === 'point-on-object' ? { ...item, param: nextParam } : item,
        );
      }
    }, 33);
    return () => window.clearInterval(timer);
  }, [role, snapshot.toolSettings.locusAnimating]);

  const handleInsertSolid = useCallback((preset: Solid3DPresetKind) => {
    const id = crypto.randomUUID();
    const page = boardStore.getPage();
    const center = boardStore.getViewportCenterWorld();
    const defaultColor = isDarkBackground(page.background)
      ? '#f8fafc'
      : '#1e3a8a';
    const probe = createDefaultSolid3D(preset, Math.round(center.x), Math.round(center.y));
    const probeBounds = getSolid3DBounds(probe);
    const slot = findSmartInsertRect(
      page,
      Math.max(260, Math.round(probeBounds.width)),
      Math.max(260, Math.round(probeBounds.height)),
      center,
    );
    const data = createDefaultSolid3D(preset, slot.cx, slot.cy);
    boardStore.addGeometryObjects([
      {
        id,
        kind: 'solid-3d',
        color: defaultColor,
        data,
      },
    ]);
    setSelectedSolidId(id);
    boardStore.setSelectedGeoId(id);
    boardStore.updateToolSettings({
      activeToolId: 'solid3d',
      solid3dMode: 'orbit',
    });
  }, []);

  const handleAddAxesGraph = useCallback((expr: string) => {
    const cleanExpr = expr.trim() || 'x^2 - 2*x - 3';
    const page = boardStore.getPage();
    const center = boardStore.getViewportCenterWorld();
    const slot = findSmartInsertRect(page, 14 * 64 + 60, 8 * 64 + 60, center);
    boardStore.updateToolSettings({ graphExpr: cleanExpr });
    boardStore.addGeometryObjects([
      {
        id: crypto.randomUUID(),
        kind: 'axes-graph',
        color: boardStore.getToolSettings().geoColor,
        originX: slot.cx,
        originY: slot.cy,
        unitPx: 64,
        xMin: -7,
        xMax: 7,
        yMin: -4,
        yMax: 4,
        functions: [
          {
            id: crypto.randomUUID(),
            expr: cleanExpr,
            color: '#2563eb',
          },
        ],
      },
    ]);
  }, []);

  const insertImage = useCallback(async (file: Blob): Promise<void> => {
    try {
      setImageError(null);

      const source = await readImageFile(file, locale);
      const dimensions = await getImageDimensions(source, locale);

      const zoom = Math.max(1, boardStore.getViewport().zoom || 1);
      const scale =
        Math.min(
          1,
          MAX_IMAGE_WIDTH / dimensions.width,
          MAX_IMAGE_HEIGHT / dimensions.height,
        ) / zoom;

      const width = Math.max(64, dimensions.width * scale);
      const height = Math.max(64, dimensions.height * scale);
      const ptr = boardStore.getLastPointerWorld();
      const target = ptr.inside ? ptr : boardStore.getViewportCenterWorld();
      const id = crypto.randomUUID();

      boardStore.addImage({
        id,
        src: source,
        x: target.x - width / 2,
        y: target.y - height / 2,
        width,
        height,
      });

      boardStore.setActiveTool('select');
      boardStore.setSelectedImageId(id);
    } catch (error: unknown) {
      setImageError(
        error instanceof Error
          ? error.message
          : tr('Không thể chèn hình ảnh.', 'Unable to insert image.', locale)
      );
    }
  }, [locale]);

  const handlePasteImageRequest = useCallback((): void => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>): void => {
      const file = event.currentTarget.files?.[0];

      event.currentTarget.value = '';

      if (file) {
        void insertImage(file);
      }
    },
    [insertImage]
  );

  // ---------------------------------------------------------------------------
  // Phase 3: LaTeX (KaTeX), PDF Import/Export & .gboard File Handlers
  // ---------------------------------------------------------------------------

  const handleInsertLatex = useCallback(
    (item: {
      tex: string;
      fontSize: number;
      color: string;
      bgMode: LatexBgMode;
    }) => {
      const tex = item.tex.trim();
      if (!tex) return;
      const measured = measureLatexSize(tex, item.fontSize);
      const page = boardStore.getPage();
      const center = boardStore.getViewportCenterWorld();
      const slot = findSmartInsertRect(
        page,
        Math.max(180, Math.round(measured.width)),
        Math.max(64, Math.round(measured.height)),
        center,
      );
      const id = `latex-${crypto.randomUUID()}`;
      const x = slot.x;
      const y = slot.y;

      boardStore.addLatexNode({
        id,
        tex,
        x,
        y,
        fontSize: item.fontSize,
        color: item.color,
        width: measured.width,
        height: measured.height,
        bgMode: item.bgMode,
      });
      boardStore.setSelectedImageId(null);
      boardStore.setSelectedLatexId(id);
      boardStore.setActiveTool('select');
    },
    [],
  );

  const handleUpdateLatex = useCallback(
    (
      id: string,
      patch: {
        tex: string;
        fontSize: number;
        color: string;
        bgMode: LatexBgMode;
      },
    ) => {
      const tex = patch.tex.trim();
      if (!tex) return;
      const measured = measureLatexSize(tex, patch.fontSize);
      boardStore.updateLatexNode(
        id,
        {
          tex,
          fontSize: patch.fontSize,
          color: patch.color,
          width: measured.width,
          height: measured.height,
          bgMode: patch.bgMode,
        },
        true,
      );
      boardStore.setSelectedLatexId(id);
      showToast(tr('Đã cập nhật công thức LaTeX.', 'LaTeX formula updated.', locale));
    },
    [showToast, locale],
  );

  const handleSaveGboard = useCallback(
    async (saveAs = false, silentPath?: string) => {
      if (role !== 'teacher') return { saved: false, filePath: null };
      if (!window.gaussBoard) {
        showToast(
          tr(
            'Chỉ hỗ trợ lưu tệp .gboard trên ứng dụng Electron.',
            'Saving .gboard files is only supported in the desktop app.',
            locale,
          ),
          true,
        );
        return { saved: false, filePath: null };
      }
      try {
        setFileMenuOpen(false);
        const snap = boardStore.getSnapshot();
        const title = getBaseFileName(snap.currentFilePath) ?? undefined;
        const json = serializeGboardFile(snap.document, snap.instruments, title);
        const res = await window.gaussBoard.saveGboardFile({
          json,
          filePath: snap.currentFilePath,
          saveAs,
          silentPath,
        });
        if (res.saved && res.filePath) {
          boardStore.markSaved(res.filePath);
          showToast(
            tr(
              `Đã lưu bài giảng: ${res.filePath}`,
              `Lesson saved: ${res.filePath}`,
              locale,
            ),
          );
        }
        return res;
      } catch (error: unknown) {
        showToast(
          error instanceof Error
            ? error.message
            : tr('Không thể lưu tệp .gboard.', 'Unable to save .gboard file.', locale),
          true,
        );
        return { saved: false, filePath: null };
      }
    },
    [role, showToast, locale],
  );

  const handleOpenGboard = useCallback(
    async (silentPath?: string) => {
      if (role !== 'teacher') return { opened: false, filePath: null };
      if (!window.gaussBoard) {
        showToast(
          tr(
            'Chỉ hỗ trợ mở tệp .gboard trên ứng dụng Electron.',
            'Opening .gboard files is only supported in the desktop app.',
            locale,
          ),
          true,
        );
        return { opened: false, filePath: null };
      }
      try {
        setFileMenuOpen(false);
        const res = await window.gaussBoard.openGboardFile({ silentPath });
        if (!res.opened || !res.json) {
          return res;
        }
        const parsed = parseGboardFile(res.json);
        boardStore.loadDocument(
          parsed.document,
          res.filePath,
          parsed.instruments,
        );
        setEditingLatexId(null);
        const pageCount = parsed.document.pages.length;
        showToast(
          tr(
            `Đã mở bài giảng (${pageCount} trang): ${getBaseFileName(res.filePath) ?? ''}`,
            `Opened lesson (${pageCount} ${pageCount === 1 ? 'page' : 'pages'}): ${getBaseFileName(res.filePath) ?? ''}`,
            locale,
          ),
        );
        return res;
      } catch (error: unknown) {
        showToast(
          error instanceof Error
            ? error.message
            : tr('Không thể mở tệp .gboard.', 'Unable to open .gboard file.', locale),
          true,
        );
        return { opened: false, filePath: null };
      }
    },
    [role, showToast, locale],
  );

  const handleNewLesson = useCallback(() => {
    setFileMenuOpen(false);
    setEditingLatexId(null);
    boardStore.resetDocument();
    showToast(tr('Đã tạo bài giảng mới.', 'Created new lesson.', locale));
  }, [showToast, locale]);

  const handleStartImportPdf = useCallback(
    async (silentPath?: string) => {
      if (role !== 'teacher') return null;
      if (!window.gaussBoard) {
        showToast(
          tr(
            'Chỉ hỗ trợ nhập PDF trên ứng dụng Electron.',
            'PDF import is only supported in the desktop app.',
            locale,
          ),
          true,
        );
        return null;
      }
      try {
        setFileMenuOpen(false);
        const res = await window.gaussBoard.openPdfFile({ silentPath });
        if (!res.opened || !res.data || !res.fileName) {
          return null;
        }
        const info = await inspectPdfBytes(res.data);
        const recommendedPlacement: PdfImportPlacement =
          info.firstPageAspect < 1.15 ? 'full-width' : 'center-fit';
        const state = {
          fileName: res.fileName,
          data: res.data,
          numPages: info.numPages,
          recommendedPlacement,
          busy: false,
          progress: null,
          error: null,
        };
        setPdfImportState(state);
        return { numPages: info.numPages, recommendedPlacement };
      } catch (error: unknown) {
        showToast(
          error instanceof Error
            ? error.message
            : tr('Không thể đọc tệp PDF.', 'Unable to read PDF file.', locale),
          true,
        );
        return null;
      }
    },
    [role, showToast, locale],
  );

  const handleConfirmImportPdf = useCallback(
    async (options: {
      pageRangeSpec: string;
      placement: PdfImportPlacement;
      replaceIfBlank: boolean;
      gapPattern: PdfGapPattern;
      autoExpandQuestions: boolean;
      autoGapHeight: number;
    }) => {
      if (!pdfImportState) return;
      const pageNumbers = parsePageRange(
        options.pageRangeSpec,
        pdfImportState.numPages,
      );
      if (pageNumbers.length === 0) {
        setPdfImportState((prev) =>
          prev
            ? {
                ...prev,
                error: tr('Phạm vi trang không hợp lệ.', 'Invalid page range.', locale),
              }
            : null,
        );
        return;
      }

      const controller = new AbortController();
      pdfAbortRef.current = controller;
      setPdfImportState((prev) =>
        prev
          ? {
              ...prev,
              busy: true,
              error: null,
              progress: { current: 0, total: pageNumbers.length },
            }
          : null,
      );

      try {
        const importedPages = await importPdfToBoardPages({
          data: pdfImportState.data,
          pageNumbers,
          placement: options.placement,
          background: 'white',
          gapPattern: options.gapPattern,
          autoExpandQuestions: options.autoExpandQuestions,
          autoGapHeight: options.autoGapHeight,
          signal: controller.signal,
          onProgress: (current, total) => {
            setPdfImportState((prev) =>
              prev ? { ...prev, progress: { current, total } } : null,
            );
          },
        });
        boardStore.appendPages(importedPages, options.replaceIfBlank);
        setPdfImportState(null);
        showToast(
          tr(
            `Đã nhập ${importedPages.length} trang PDF (${pdfImportState.fileName}).`,
            `Imported ${importedPages.length} PDF ${importedPages.length === 1 ? 'page' : 'pages'} (${pdfImportState.fileName}).`,
            locale,
          ),
        );
      } catch (error: unknown) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          setPdfImportState(null);
          showToast(tr('Đã hủy nhập PDF.', 'PDF import cancelled.', locale));
          return;
        }
        setPdfImportState((prev) =>
          prev
            ? {
                ...prev,
                busy: false,
                error:
                  error instanceof Error
                    ? error.message
                    : tr('Lỗi khi nhập các trang PDF.', 'Error importing PDF pages.', locale),
              }
            : null,
        );
      } finally {
        pdfAbortRef.current = null;
      }
    },
    [pdfImportState, showToast, locale],
  );

  const handleCancelImportPdf = useCallback(() => {
    pdfAbortRef.current?.abort();
    pdfAbortRef.current = null;
    setPdfImportState(null);
  }, []);

  const handleExportPdf = useCallback(
    async (silentPath?: string) => {
      if (role !== 'teacher') return { saved: false, filePath: null };
      if (!window.gaussBoard) {
        showToast(
          tr(
            'Chỉ hỗ trợ xuất PDF trên ứng dụng Electron.',
            'PDF export is only supported in the desktop app.',
            locale,
          ),
          true,
        );
        return { saved: false, filePath: null };
      }
      try {
        setFileMenuOpen(false);
        const snap = boardStore.getSnapshot();
        setFileBusyLabel(
          tr(
            `Đang xuất PDF (0/${snap.document.pages.length})...`,
            `Exporting PDF (0/${snap.document.pages.length})...`,
            locale,
          ),
        );
        const pdfBytes = await exportDocumentToPdfBytes(
          snap.document,
          (current, total) => {
            setFileBusyLabel(
              tr(
                `Đang xuất PDF (${current}/${total})...`,
                `Exporting PDF (${current}/${total})...`,
                locale,
              ),
            );
          },
        );
        const currentName = getBaseFileName(snap.currentFilePath);
        const defaultName = currentName
          ? currentName.replace(/\.gboard$/i, '') + '.pdf'
          : undefined;
        const res = await window.gaussBoard.savePdfFile({
          data: pdfBytes,
          defaultName,
          silentPath,
        });
        if (res.saved && res.filePath) {
          showToast(
            tr(
              `Đã xuất PDF: ${res.filePath}`,
              `Exported PDF: ${res.filePath}`,
              locale,
            ),
          );
        }
        return res;
      } catch (error: unknown) {
        showToast(
          error instanceof Error
            ? error.message
            : tr('Không thể xuất tệp PDF.', 'Unable to export PDF file.', locale),
          true,
        );
        return { saved: false, filePath: null };
      } finally {
        setFileBusyLabel(null);
      }
    },
    [role, showToast, locale],
  );

  // Expose Phase 3 & Workspace Pro actions for automated Electron QA verification
  useEffect(() => {
    if (role !== 'teacher') return;
    (window as unknown as Record<string, unknown>).__gaussBoardPhase3 = {
      saveGboard: handleSaveGboard,
      openGboard: handleOpenGboard,
      startImportPdf: handleStartImportPdf,
      exportPdf: handleExportPdf,
      insertLatex: handleInsertLatex,
    };
    (window as unknown as Record<string, unknown>).__gaussBoardWorkspace = {
      toggleFullscreen: handleToggleFullscreen,
      setToolbarCollapsed,
      isFullscreen: () => isFullscreen,
      isToolbarCollapsed: () => toolbarCollapsed,
      insertSolid: handleInsertSolid,
      insertImageBlob: insertImage,
    };
  }, [
    role,
    handleSaveGboard,
    handleOpenGboard,
    handleStartImportPdf,
    handleExportPdf,
    handleInsertLatex,
    handleToggleFullscreen,
    handleInsertSolid,
    insertImage,
    isFullscreen,
    toolbarCollapsed,
  ]);

  useEffect(() => {
    if (role !== 'teacher') {
      return;
    }

    function handlePaste(event: ClipboardEvent): void {
      if (event.defaultPrevented) {
        return;
      }

      // Never steal Ctrl+V away from text inputs/textareas (e.g. Word/PDF copies often
      // include an image bitmap alongside text/plain!) or the Lesson Tutor dock.
      if (isEditableTarget(event.target)) {
        return;
      }
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('#gauss-tutor-dock')
      ) {
        return;
      }

      const items = event.clipboardData?.items;

      if (!items) {
        return;
      }

      for (const item of Array.from(items)) {
        if (item.kind !== 'file' || !item.type.startsWith('image/')) {
          continue;
        }

        const file = item.getAsFile();

        if (file) {
          event.preventDefault();
          void insertImage(file);
          return;
        }
      }
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        isEditableTarget(event.target)
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      const hasCommandModifier = event.ctrlKey || event.metaKey;

      // Presenter clicker / Alt+Arrow shortcuts for Lesson Tutor step-by-step reveal!
      if (event.altKey && !hasCommandModifier) {
        if (key === 'arrowright') {
          event.preventDefault();
          tutorStore.nextStep();
          return;
        }
        if (key === 'arrowleft') {
          event.preventDefault();
          tutorStore.prevStep();
          return;
        }
      }

      if (event.altKey) {
        return;
      }

      if (hasCommandModifier) {
        if (key === 'z') {
          event.preventDefault();

          if (event.shiftKey) {
            boardStore.redo();
          } else {
            boardStore.undo();
          }
        } else if (key === 'y') {
          event.preventDefault();
          boardStore.redo();
        } else if (key === 's') {
          event.preventDefault();
          void handleSaveGboard(event.shiftKey);
        } else if (key === 'o') {
          event.preventDefault();
          void handleOpenGboard();
        } else if (key === '=' || key === '+') {
          event.preventDefault();
          boardStore.zoomBy(1.2);
        } else if (key === '-') {
          event.preventDefault();
          boardStore.zoomBy(1 / 1.2);
        } else if (key === '0') {
          event.preventDefault();
          boardStore.resetViewport();
        } else if (key === 'd') {
          event.preventDefault();
          boardStore.duplicateSelection();
        }

        return;
      }

      switch (key) {
        case 'tab':
          event.preventDefault();
          setToolbarCollapsed((prev) => !prev);
          setFileMenuOpen(false);
          break;

        case 'f11':
          if (!window.gaussBoard) {
            event.preventDefault();
            void handleToggleFullscreen();
          }
          break;

        case 'p': {
          const pen =
            toolRegistry.get('pen') ?? toolRegistry.get('ink');

          if (pen) {
            event.preventDefault();
            boardStore.setActiveTool(pen.id);
          }

          break;
        }

        case 'h':
          event.preventDefault();
          boardStore.setActiveTool('hand');
          break;

        case 'm':
          event.preventDefault();
          boardStore.setActiveTool('highlighter');
          break;

        case 'e':
          event.preventDefault();
          boardStore.setActiveTool('eraser');
          break;

        case 'v':
          event.preventDefault();
          boardStore.setActiveTool('select');
          break;

        case 'k':
          event.preventDefault();
          calculatorStore.toggleVisible();
          setFrontPanel('casio');
          break;

        case 'l':
          event.preventDefault();
          setLatexDockOpen((prev) => {
            const next = !prev;
            if (next) {
              setFrontPanel('latex');
              setGeometryDockOpen(false);
              setSolid3dDockOpen(false);
              setAlgebraDockOpen(false);
              setFileMenuOpen(false);
            } else {
              setEditingLatexId(null);
            }
            return next;
          });
          break;

        case 'home':
          event.preventDefault();
          boardStore.resetViewport();
          break;

        case 'escape':
          boardStore.clearSelection();
          break;

        case 'delete':
        case 'backspace': {
          const sel = boardStore.getSelection();
          const hasAny =
            sel.strokeIds.length > 0 ||
            sel.imageIds.length > 0 ||
            sel.latexIds.length > 0 ||
            sel.geoIds.length > 0;
          if (hasAny) {
            event.preventDefault();
            const extraGeoIds: string[] = [];
            const geoObjs = boardStore.getPage().geometryObjects;
            for (const gid of sel.geoIds) {
              extraGeoIds.push(...collectGeoDeleteIds(geoObjs, gid));
            }
            if (sel.latexIds.length > 0) {
              setEditingLatexId((prev) =>
                prev && sel.latexIds.includes(prev) ? null : prev,
              );
            }
            boardStore.deleteSelection(extraGeoIds);
          }
          break;
        }

        case 'pageup': {
          event.preventDefault();

          const { activePageIndex } = boardStore.getSnapshot().document;

          if (activePageIndex > 0) {
            boardStore.setPage(activePageIndex - 1);
          }

          break;
        }

        case 'pagedown': {
          event.preventDefault();

          const { activePageIndex, pages } =
            boardStore.getSnapshot().document;

          if (activePageIndex < pages.length - 1) {
            boardStore.setPage(activePageIndex + 1);
          }

          break;
        }

        case 'f9':
          if (!window.gaussBoard) {
            event.preventDefault();

            if (!event.repeat) {
              void boardStore.toggleTvMode();
            }
          }

          break;

        case 'f10':
          if (!window.gaussBoard) {
            event.preventDefault();

            if (!event.repeat) {
              void boardStore.toggleTvFreeze();
            }
          }

          break;
      }
    }

    window.addEventListener('paste', handlePaste);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [role, insertImage, handleSaveGboard, handleOpenGboard, handleToggleFullscreen]);

  const activePage =
    snapshot.document.pages[snapshot.document.activePageIndex] ??
    snapshot.document.pages[0];
  const editingLatexNode = useMemo(
    () =>
      editingLatexId
        ? activePage.latexNodes.find((n) => n.id === editingLatexId) ?? null
        : null,
    [activePage.latexNodes, editingLatexId],
  );
  const pluginContext = useMemo(() => boardStore.getPluginContext(), []);

  return (
    <div
      className={`board-app board-app--${role}${isFullscreen ? ' is-fullscreen' : ''}${toolbarCollapsed ? ' is-toolbar-collapsed' : ''}`}
    >
      <main className="board-stage">
        <div className="board-surface">
          <BoardCanvas
            page={activePage}
            toolSettings={snapshot.toolSettings}
            tvState={snapshot.tvState}
            instruments={snapshot.instruments}
            viewport={snapshot.viewport}
            role={role}
            selectedImageId={snapshot.selectedImageId}
            selectedLatexId={snapshot.selectedLatexId}
            selectedGeoId={snapshot.selectedGeoId}
            selection={snapshot.selection}
            liveStrokes={snapshot.liveStrokes}
            remoteCursor={snapshot.remoteCursor}
            renderVersion={snapshot.renderVersion}
            pluginContext={pluginContext}
            showFrameGuide={
              role === 'teacher' && recSnap.status !== 'idle'
            }
            onCanvasInteractStart={
              role === 'teacher' ? handleCanvasInteractStart : undefined
            }
          />
        </div>
      </main>

      <Toolbar
        role={role}
        snapshot={snapshot}
        onPasteImageRequest={handlePasteImageRequest}
        collapsed={toolbarCollapsed}
        onToggleCollapsed={
          role === 'teacher'
            ? () => {
                setToolbarCollapsed((prev) => !prev);
                setFileMenuOpen(false);
              }
            : undefined
        }
        isFullscreen={isFullscreen}
        onToggleFullscreen={
          role === 'teacher'
            ? () => {
                void handleToggleFullscreen();
              }
            : undefined
        }
        closePopoversTick={closePopoversTick}
        isCompact={isCompact}
        geometryDockOpen={geometryDockOpen}
        onToggleGeometryDock={
          role === 'teacher'
            ? () => {
                setGeometryDockOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setSolid3dDockOpen(false);
                    setAlgebraDockOpen(false);
                    setLatexDockOpen(false);
                    setLiveDockOpen(false);
                    setTutorDockOpen(false);
                    setFileMenuOpen(false);
                    if (isCompact) calculatorStore.setVisible(false);
                  }
                  return next;
                });
              }
            : undefined
        }
        solid3dDockOpen={solid3dDockOpen}
        onToggleSolid3dDock={
          role === 'teacher'
            ? () => {
                if (!requirePro('Hình học Không gian 3D & Thiết diện', '3D Solid Geometry & Cross-Sections')) return;
                setSolid3dDockOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setGeometryDockOpen(false);
                    setAlgebraDockOpen(false);
                    setLatexDockOpen(false);
                    setLiveDockOpen(false);
                    setTutorDockOpen(false);
                    setFileMenuOpen(false);
                    if (isCompact) calculatorStore.setVisible(false);
                  }
                  return next;
                });
              }
            : undefined
        }
        algebraDockOpen={algebraDockOpen}
        onToggleAlgebraDock={
          role === 'teacher'
            ? () => {
                if (!requirePro('Đại số Pro (Bảng biến thiên & Đồ thị)', 'Algebra Pro (Variation Table & Graphs)')) return;
                setAlgebraDockOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setGeometryDockOpen(false);
                    setSolid3dDockOpen(false);
                    setLatexDockOpen(false);
                    setLiveDockOpen(false);
                    setTutorDockOpen(false);
                    setFileMenuOpen(false);
                    if (isCompact) calculatorStore.setVisible(false);
                  }
                  return next;
                });
              }
            : undefined
        }
        latexDockOpen={latexDockOpen}
        onToggleLatexDock={
          role === 'teacher'
            ? () => {
                if (!requirePro('Trình soạn công thức LaTeX', 'LaTeX Equation Editor')) return;
                setLatexDockOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setFrontPanel('latex');
                    setGeometryDockOpen(false);
                    setSolid3dDockOpen(false);
                    setAlgebraDockOpen(false);
                    setLiveDockOpen(false);
                    setTutorDockOpen(false);
                    setFileMenuOpen(false);
                    if (isCompact) calculatorStore.setVisible(false);
                  } else {
                    setEditingLatexId(null);
                  }
                  return next;
                });
              }
            : undefined
        }
        casioOpen={casioSnap.visible}
        onToggleCasio={
          role === 'teacher'
            ? () => {
                if (!requirePro('Máy tính GAUSS fx-580VN X / fx-880BTG', 'GAUSS fx-580VN X / fx-880BTG Calculator')) return;
                const willOpen = !casioSnap.visible;
                if (willOpen && isCompact) {
                  setGeometryDockOpen(false);
                  setSolid3dDockOpen(false);
                  setAlgebraDockOpen(false);
                  setLatexDockOpen(false);
                  setLiveDockOpen(false);
                  setTutorDockOpen(false);
                  setFileMenuOpen(false);
                }
                calculatorStore.toggleVisible();
                setFrontPanel('casio');
              }
            : undefined
        }
        liveDockOpen={liveDockOpen}
        liveIsActive={liveSnap.status === 'live'}
        liveOnlineCount={liveSnap.participants.filter((p) => p.role === 'student' && p.online).length}
        onToggleLiveDock={
          role === 'teacher'
            ? () => {
                if (!requirePro('Phòng dạy Online Gauss Live', 'Gauss Live Online Classroom')) return;
                setLiveDockOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setGeometryDockOpen(false);
                    setSolid3dDockOpen(false);
                    setAlgebraDockOpen(false);
                    setLatexDockOpen(false);
                    setTutorDockOpen(false);
                    setFileMenuOpen(false);
                    if (isCompact) calculatorStore.setVisible(false);
                  }
                  return next;
                });
              }
            : undefined
        }
        tutorDockOpen={tutorDockOpen}
        onToggleTutorDock={
          role === 'teacher'
            ? () => {
                if (!requirePro('Trợ giảng AI Tự động Hóa Bài Giảng', 'AI Math Lesson Tutor')) return;
                setTutorDockOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    setGeometryDockOpen(false);
                    setSolid3dDockOpen(false);
                    setAlgebraDockOpen(false);
                    setLatexDockOpen(false);
                    setLiveDockOpen(false);
                    setFileMenuOpen(false);
                    if (isCompact) calculatorStore.setVisible(false);
                  }
                  return next;
                });
              }
            : undefined
        }
        fileMenuOpen={fileMenuOpen}
        onToggleFileMenu={
          role === 'teacher'
            ? () => {
                setFileMenuOpen((prev) => {
                  const next = !prev;
                  if (next && isCompact) {
                    setGeometryDockOpen(false);
                    setSolid3dDockOpen(false);
                    setAlgebraDockOpen(false);
                    setLatexDockOpen(false);
                    setLiveDockOpen(false);
                    setTutorDockOpen(false);
                    calculatorStore.setVisible(false);
                  }
                  return next;
                });
              }
            : undefined
        }
        onExportPdf={
          role === 'teacher'
            ? () => {
                if (!requirePro('Xuất bài giảng PDF', 'PDF Export')) return;
                void handleExportPdf();
              }
            : undefined
        }
        onOpenAccountModal={
          role === 'teacher'
            ? () => {
                setFileMenuOpen(false);
                setAccountModalOpen(true);
              }
            : undefined
        }
        onOpenLicenseModal={
          role === 'teacher'
            ? (feat) => {
                setLockedFeatureLabel(feat ?? null);
                setLicenseModalOpen(true);
              }
            : undefined
        }
      />

      {role === 'teacher' && !(snapshot.tvState.isOpen && snapshot.tvState.mode === 'interactive') && (
        <>
          <SelectionStyleBar snapshot={snapshot} />

          <CasioPanel
            zIndex={frontPanel === 'casio' ? 66 : 58}
            onFocus={() => setFrontPanel('casio')}
            onPasteLatex={(tex) => {
              const bg = boardStore.getPage().background;
              handleInsertLatex({
                tex,
                fontSize: 44,
                color: isDarkBackground(bg) ? '#f8fafc' : '#0f172a',
                bgMode: 'none',
              });
              showToast(t('Đã dán công thức từ máy tính lên bảng.', 'Pasted calculator formula onto board.'));
            }}
          />

          <LiveClassroomDock
            open={liveDockOpen}
            onClose={() => setLiveDockOpen(false)}
            onPasteQuizLatex={(tex) => {
              const bg = boardStore.getPage().background;
              handleInsertLatex({
                tex,
                fontSize: 34,
                color: isDarkBackground(bg) ? '#f8fafc' : '#0f172a',
                bgMode: 'soft',
              });
              showToast(t('Đã dán thống kê Trắc nghiệm lên bảng.', 'Pasted quiz statistics onto board.'));
            }}
            onToast={showToast}
          />

          <LessonTutorDock
            open={tutorDockOpen}
            onClose={() => setTutorDockOpen(false)}
            onExportPdf={() => {
              void handleExportPdf();
            }}
          />

          <GeometryDock
            open={geometryDockOpen}
            onClose={() => setGeometryDockOpen(false)}
            snapshot={snapshot}
            onOpenGeoGebra={() => setGeogebraOpen(true)}
            onAddAxesGraph={handleAddAxesGraph}
          />

          <Solid3DDock
            open={solid3dDockOpen}
            onClose={() => setSolid3dDockOpen(false)}
            snapshot={snapshot}
            selectedSolidId={selectedSolidId}
            onSelectSolid={setSelectedSolidId}
            onInsertSolid={handleInsertSolid}
          />

          <AlgebraDock
            open={algebraDockOpen}
            onClose={() => setAlgebraDockOpen(false)}
            snapshot={snapshot}
          />

          <LatexDock
            open={latexDockOpen}
            zIndex={frontPanel === 'latex' ? 66 : 60}
            onFocus={() => setFrontPanel('latex')}
            onClose={() => {
              setLatexDockOpen(false);
              setEditingLatexId(null);
            }}
            editingNode={editingLatexNode}
            pageBackground={activePage.background}
            onInsert={handleInsertLatex}
            onUpdate={handleUpdateLatex}
            onClearEditing={() => setEditingLatexId(null)}
          />

          <FileMenuPopover
            open={fileMenuOpen}
            onClose={() => setFileMenuOpen(false)}
            currentFileName={getBaseFileName(snapshot.currentFilePath)}
            isDirty={snapshot.isDirty}
            busyLabel={fileBusyLabel}
            onNewLesson={handleNewLesson}
            onOpenGboard={() => {
              void handleOpenGboard();
            }}
            onSaveGboard={() => {
              void handleSaveGboard(false);
            }}
            onSaveAsGboard={() => {
              void handleSaveGboard(true);
            }}
            onImportPdf={() => {
              if (!requirePro('Nhập đề bài PDF', 'PDF Import')) return;
              void handleStartImportPdf();
            }}
            onExportPdf={() => {
              if (!requirePro('Xuất bài giảng PDF', 'PDF Export')) return;
              void handleExportPdf();
            }}
          />

          <PdfImportModal
            open={pdfImportState !== null}
            fileName={pdfImportState?.fileName ?? ''}
            numPages={pdfImportState?.numPages ?? 0}
            recommendedPlacement={pdfImportState?.recommendedPlacement ?? 'full-width'}
            busy={pdfImportState?.busy ?? false}
            progress={pdfImportState?.progress ?? null}
            error={pdfImportState?.error ?? null}
            onConfirm={(opts) => {
              void handleConfirmImportPdf(opts);
            }}
            onCancel={handleCancelImportPdf}
          />

          {(statusToast || fileBusyLabel) && (
            <div
              className={`phase3-toast ${statusToast?.isError ? 'is-error' : ''}`}
              role="status"
            >
              <span>{fileBusyLabel ?? statusToast?.text}</span>
              {!fileBusyLabel && (
                <button
                  type="button"
                  onClick={() => setStatusToast(null)}
                >
                  {t('Đóng', 'Close')}
                </button>
              )}
            </div>
          )}

          {renameTarget && (
            <div
              className="rename-modal-backdrop"
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 95,
                display: 'grid',
                placeItems: 'center',
                background: 'rgba(15, 23, 42, 0.45)',
              }}
              onClick={() => setRenameTarget(null)}
            >
              <form
                onClick={(e) => e.stopPropagation()}
                onSubmit={(e) => {
                  e.preventDefault();
                  commitRename();
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  width: 300,
                  padding: 16,
                  borderRadius: 12,
                  background: '#0f172a',
                  border: '1px solid rgba(148, 163, 184, 0.35)',
                  boxShadow: '0 16px 40px rgba(0, 0, 0, 0.45)',
                  color: '#f8fafc',
                }}
              >
                <strong style={{ fontSize: 14 }}>
                  {t(
                    `Đổi tên điểm (${renameTarget.currentLabel})`,
                    `Rename point (${renameTarget.currentLabel})`,
                  )}
                </strong>
                <input
                  type="text"
                  autoFocus
                  maxLength={12}
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setRenameTarget(null);
                  }}
                  placeholder={t("Nhập tên mới (vd: M, G, H, A')...", "Enter new name (e.g. M, G, H, A')...")}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid #60a5fa',
                    background: '#1e293b',
                    color: '#ffffff',
                    fontSize: 15,
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setRenameTarget(null)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 8,
                      border: '1px solid rgba(148,163,184,0.3)',
                      background: 'transparent',
                      color: '#cbd5e1',
                    }}
                  >
                    {t('Hủy', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    style={{
                      padding: '6px 14px',
                      borderRadius: 8,
                      border: 0,
                      background: '#2563eb',
                      color: '#ffffff',
                      fontWeight: 600,
                    }}
                  >
                    {t('Lưu tên', 'Save')}
                  </button>
                </div>
              </form>
            </div>
          )}

          <GeoGebraPanel
            open={geogebraOpen}
            onClose={() => setGeogebraOpen(false)}
          />
          <LicenseModal
            open={licenseModalOpen}
            lockedFeatureLabel={lockedFeatureLabel}
            onClose={() => {
              setLicenseModalOpen(false);
              setLockedFeatureLabel(null);
            }}
          />
          <AccountModal
            open={accountModalOpen}
            locale={locale}
            variant="dark"
            isDesktopPro={license.isPro}
            onOpenLicenseModal={() => setLicenseModalOpen(true)}
            onClose={() => setAccountModalOpen(false)}
          />
          <WebcamPipOverlay />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={handleFileChange}
          />

          {imageError && (
            <div className="error-toast" role="alert">
              <span>{imageError}</span>

              <button
                type="button"
                onClick={() => setImageError(null)}
              >
                {t('Đóng', 'Close')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}