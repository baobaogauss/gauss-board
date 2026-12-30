import {
  explodeSolid3DTo2D,
  solid3DEdgeKey,
} from './solid3dEngine';
import {
  DEFAULT_AUTO_GAP_HEIGHT,
  DEFAULT_GAP_LINE_SPACING,
  DEFAULT_GAP_PATTERN,
  computePdfImageLayout,
  shiftPageAnnotationsForPdfGap,
  withUpdatedPdfGaps,
} from './pdfGapEngine';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  DEFAULT_VIEWPORT,
  EMPTY_MULTI_SELECTION,
  MAX_ZOOM,
  MIN_ZOOM,
  isDarkBackground,
  type BoardDocument,
  type BoardEditPatch,
  type BoardImageItem,
  type BoardPage,
  type BoardPluginContext,
  type BoardSnapshotPayload,
  type GaussBoardElectronAPI,
  type GeometryObjectItem,
  type LatexItem,
  type LiveCursorState,
  type MathInstrumentsState,
  type MultiSelection,
  type PageBackground,
  type PdfAnswerGap,
  type PdfGapPattern,
  type StrokeItem,
  type StudentToolbarRect,
  type SyncMessage,
  type ToolSettings,
  type TvDisplayState,
  type TvMode,
  type ViewportState,
  type WindowRole,
} from './types';
import { calculatorStore } from './casio/calculatorStore';
import { tutorStore } from './tutor/tutorStore';
import { graphPlaybackStore } from './graphPlaybackStore';

const HISTORY_LIMIT = 60;

const DEFAULT_TOOL_SETTINGS: ToolSettings = {
  activeToolId: 'pen',
  penColor: '#0f172a',
  penSize: 5,
  penStyle: 'ballpoint',
  penDashed: false,
  selectMode: 'rect',
  smoothing: 0.6,
  holdToShape: true,
  highlighterColor: '#fde047',
  highlighterSize: 28,
  eraserRadius: 22,
  showTeacherLaserOnCleanTv: true,
  geoMode: 'point',
  geoColor: '#f8fafc',
  regularPolygonSides: 3,
  geoFixedAngleDeg: 60,
  geoFixedAngleClockwise: false,
  geoFixedLengthCm: 4,
  geoFixedRadiusCm: 3,
  showHiddenGeometry: false,
  graphExpr: 'x^2 - 2*x - 3',
  snapToInstruments: true,
  solid3dMode: 'orbit',
  solid3dRatio: 0.5,
  solid3dSectionColor: '#ef4444',
  locusClearEpoch: 0,
  locusAnimating: false,
};

const DEFAULT_INSTRUMENTS: MathInstrumentsState = {
  ruler: { visible: false, x: 520, y: 520, angle: 0, length: 640 },
  setSquare: { visible: false, x: 640, y: 660, angle: 0, legA: 420, legB: 242 },
  protractor: { visible: false, x: 960, y: 620, angle: 0, radius: 220 },
  compass: { visible: false, cx: 960, cy: 540, radius: 180, angle: -Math.PI / 6 },
};

const DEFAULT_TV_STATE: TvDisplayState = {
  isOpen: false,
  mode: 'clean',
  frozen: false,
  studentMathEnabled: false,
  monitorCount: 1,
  targetDisplayLabel: 'Primary display (Preview)',
};

type StoreListener = () => void;

type BoardAction = Extract<
  SyncMessage,
  { type: `ACTION_${string}` }
>;

type LiveStroke = {
  pageId: string;
  stroke: StrokeItem;
};

type LiveStrokes = Record<WindowRole, LiveStroke | null>;

interface PageHistory {
  undo: BoardPage[];
  redo: BoardPage[];
}

export interface BoardStoreSnapshot extends BoardSnapshotPayload {
  viewport: ViewportState;
  selectedImageId: string | null;
  selectedLatexId: string | null;
  selectedGeoId: string | null;
  selection: MultiSelection;
  currentFilePath: string | null;
  isDirty: boolean;
  liveStrokes: LiveStrokes;
  remoteCursor: LiveCursorState | null;
  renderVersion: number;
}

function createPage(
  id: string,
  background: PageBackground = 'white'
): BoardPage {
  return {
    id,
    background,
    strokes: [],
    images: [],
    geometryObjects: [],
    latexNodes: [],
  };
}

function createDocument(): BoardDocument {
  return {
    version: 1,
    activePageIndex: 0,
    pages: [createPage('page-1')],
  };
}

function createLiveStrokes(): LiveStrokes {
  return {
    teacher: null,
    student: null,
  };
}

function activePage(document: BoardDocument): BoardPage {
  const page = document.pages[document.activePageIndex];

  if (!page) {
    throw new Error('Board document has no valid active page');
  }

  return page;
}

function pushHistory(
  stack: BoardPage[],
  page: BoardPage
): void {
  stack.push(page);

  if (stack.length > HISTORY_LIMIT) {
    stack.splice(0, stack.length - HISTORY_LIMIT);
  }
}

function sameTvState(
  first: TvDisplayState,
  second: TvDisplayState
): boolean {
  return (
    first.isOpen === second.isOpen &&
    first.mode === second.mode &&
    first.frozen === second.frozen &&
    Boolean(first.studentMathEnabled) === Boolean(second.studentMathEnabled) &&
    first.monitorCount === second.monitorCount &&
    first.targetDisplayLabel === second.targetDisplayLabel
  );
}

function samePage(
  first: BoardPage,
  second: BoardPage
): boolean {
  if (first === second) {
    return true;
  }

  try {
    return JSON.stringify(first) === JSON.stringify(second);
  } catch {
    return false;
  }
}

function getElectronAPI(): GaussBoardElectronAPI | undefined {
  return typeof window !== 'undefined'
    ? window.gaussBoard
    : undefined;
}

export class BoardStore {
  public readonly role: WindowRole;

  private readonly api: GaussBoardElectronAPI | undefined;

  private readonly listeners = new Set<StoreListener>();
  private readonly liveStrokeListeners = new Set<StoreListener>();
  private liveStrokesState: LiveStrokes = createLiveStrokes();

  /**
   * Authoritative history belongs to the teacher.
   * The student retains provisional history for optimistic local edits.
   */
  private readonly histories = new Map<string, PageHistory>();

  private readonly ipcUnsubscribers: Array<() => void> = [];

  /**
   * Latest working document, including updates received while TV is frozen.
   */
  private latestDocument: BoardDocument;

  /**
   * Stable observable snapshot consumed by useSyncExternalStore.
   * On a frozen TV, its document remains the displayed document.
   */
  private snapshot: BoardStoreSnapshot;

  private hasReceivedFullSync = false;
  private tvStateRevision = 0;
  private disposed = false;
  private lastLiveStrokeIpcAt = 0;
  private liveStrokeIpcTimer: number | null = null;
  private pendingLiveStrokeMsg: { pageId: string; stroke: StrokeItem | null } | null = null;
  private latexDragUndoSnapshot: { pageId: string; page: BoardPage } | null = null;
  private readonly pageViewports = new Map<string, ViewportState>();
  private viewportIpcTimer: number | null = null;
  private pendingViewportSync: ViewportState | null = null;
  private studentUiRects: StudentToolbarRect[] = [];

  public getStudentToolbarRect = (): StudentToolbarRect | null =>
    this.studentUiRects[0] ?? null;

  public getStudentUiRects = (): readonly StudentToolbarRect[] =>
    this.studentUiRects;

  public reportStudentToolbarRect = (rect: StudentToolbarRect | null): void => {
    this.reportStudentUiRects(rect ? [rect] : []);
  };

  public reportStudentUiRects = (rects: StudentToolbarRect[]): void => {
    this.studentUiRects = rects;
    if (this.role === 'student' && this.api) {
      this.api.sendSync({ type: 'SYNC_STUDENT_UI_RECTS', rects });
    }
  };

  /** Relays a Student TV Casio keypad press to Teacher's authoritative Casio engine. */
  public sendStudentCasioKey = (
    keyId: string,
    model?: 'fx580vnx' | 'fx880btg',
  ): void => {
    if (this.role === 'teacher') {
      if (model && calculatorStore.getSnapshot().state.model !== model) {
        calculatorStore.setModel(model);
      }
      calculatorStore.pressKey(keyId);
      return;
    }
    if (
      this.snapshot.tvState.mode === 'interactive' &&
      this.snapshot.tvState.studentMathEnabled &&
      !this.snapshot.tvState.frozen &&
      this.api
    ) {
      this.api.sendSync({ type: 'ACTION_CASIO_KEY', keyId, model });
    }
  };
  private activeEditTx: {
    editId: string;
    pageId: string;
    originPage: BoardPage;
    dirty: boolean;
  } | null = null;
  private editSyncTimer: number | null = null;
  private editSyncPending = false;
  private lastPointerWorld: { x: number; y: number; inside: boolean } = {
    x: BOARD_WIDTH / 2,
    y: BOARD_HEIGHT / 2,
    inside: false,
  };
  private teacherAspectRatio: number | undefined = undefined;

  constructor(
    role?: WindowRole,
    api: GaussBoardElectronAPI | undefined = getElectronAPI()
  ) {
    this.api = api;
    this.role = role ?? api?.getRole() ?? 'teacher';

    this.latestDocument = createDocument();

    this.snapshot = {
      document: this.latestDocument,
      toolSettings: { ...DEFAULT_TOOL_SETTINGS },
      tvState: { ...DEFAULT_TV_STATE },
      instruments: structuredClone(DEFAULT_INSTRUMENTS),
      viewport: { ...DEFAULT_VIEWPORT },
      selectedImageId: null,
      selectedLatexId: null,
      selectedGeoId: null,
      selection: { ...EMPTY_MULTI_SELECTION },
      currentFilePath: null,
      isDirty: false,
      liveStrokes: createLiveStrokes(),
      remoteCursor: null,
      renderVersion: 0,
    };

    this.connectIpc();
  }

  // ---------------------------------------------------------------------------
  // Observable store
  // ---------------------------------------------------------------------------

  public subscribe = (listener: StoreListener): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Direct high-frequency subscription for active live strokes.
   * Fires imperatively without triggering full React reconciliation on pointermove.
   */
  public subscribeLiveStrokes = (listener: StoreListener): (() => void) => {
    this.liveStrokeListeners.add(listener);

    return () => {
      this.liveStrokeListeners.delete(listener);
    };
  };

  public getLiveStrokes = (): LiveStrokes => {
    return this.liveStrokesState;
  };

  private emitLiveStrokes(): void {
    if (this.disposed) {
      return;
    }
    this.snapshot = {
      ...this.snapshot,
      liveStrokes: this.liveStrokesState,
    };
    for (const listener of Array.from(this.liveStrokeListeners)) {
      listener();
    }
  }

  public getSnapshot = (): BoardStoreSnapshot => {
    return this.snapshot;
  };

  public getPage = (): BoardPage => {
    return activePage(this.snapshot.document);
  };

  public getToolSettings = (): ToolSettings => {
    return this.snapshot.toolSettings;
  };

  public getInstruments = (): MathInstrumentsState => {
    return this.snapshot.instruments;
  };

  public updateInstruments = (
    patch: Partial<MathInstrumentsState>
  ): void => {
    if (this.disposed || this.isStudentFrozen()) {
      return;
    }

    const next: MathInstrumentsState = {
      ruler: patch.ruler ? { ...patch.ruler } : this.snapshot.instruments.ruler,
      setSquare: patch.setSquare
        ? { ...patch.setSquare }
        : this.snapshot.instruments.setSquare,
      protractor: patch.protractor
        ? { ...patch.protractor }
        : this.snapshot.instruments.protractor,
      compass: patch.compass
        ? { ...patch.compass }
        : this.snapshot.instruments.compass,
    };

    this.publish({ instruments: next });

    this.api?.sendSync({
      type: 'INSTRUMENTS_SYNC',
      instruments: next,
      source: this.role,
    });
  };

  public addGeometryObjects = (
    items: GeometryObjectItem[],
    pageId: string = this.getPage().id
  ): void => {
    if (items.length === 0) {
      return;
    }

    this.dispatchAction({
      type: 'ACTION_ADD_GEOMETRY',
      pageId,
      items: structuredClone(items),
    });
  };

  public updateGeometryObject = (
    id: string,
    updater: (item: GeometryObjectItem) => GeometryObjectItem,
    pageId: string = this.getPage().id
  ): void => {
    const page = this.latestDocument.pages.find((p) => p.id === pageId);
    if (!page) {
      return;
    }
    let changed = false;
    const nextItems = page.geometryObjects.map((obj) => {
      if (obj.id !== id) {
        return obj;
      }
      changed = true;
      return updater(obj);
    });
    if (!changed) {
      return;
    }
    this.dispatchAction({
      type: 'ACTION_SET_GEOMETRY',
      pageId,
      items: structuredClone(nextItems),
    });
  };

  /** Toggle hidden state on one or more geometry objects WITHOUT deleting dependent points! */
  public setGeometryHidden = (
    ids: string[],
    hidden: boolean,
    pageId: string = this.getPage().id,
  ): void => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const page = this.latestDocument.pages.find((p) => p.id === pageId);
    if (!page) return;
    let changed = false;
    const nextItems = page.geometryObjects.map((obj) => {
      if (!idSet.has(obj.id)) return obj;
      if (Boolean(obj.hidden) === hidden) return obj;
      changed = true;
      return { ...obj, hidden };
    });
    if (!changed) return;
    this.dispatchAction({
      type: 'ACTION_SET_GEOMETRY',
      pageId,
      items: structuredClone(nextItems),
    });
  };

  /** Unhide every hidden geometry object on the active page in one atomic Undo step. */
  public unhideAllGeometry = (pageId: string = this.getPage().id): void => {
    const page = this.latestDocument.pages.find((p) => p.id === pageId);
    if (!page) return;
    let changed = false;
    const nextItems = page.geometryObjects.map((obj) => {
      if (!obj.hidden) return obj;
      changed = true;
      return { ...obj, hidden: false };
    });
    if (!changed) return;
    this.dispatchAction({
      type: 'ACTION_SET_GEOMETRY',
      pageId,
      items: structuredClone(nextItems),
    });
  };

  public removeGeometryObjects = (
    ids: string[],
    pageId: string = this.getPage().id
  ): void => {
    if (ids.length === 0) {
      return;
    }
    const idSet = new Set(ids);
    const page = this.latestDocument.pages.find((p) => p.id === pageId);
    if (!page) {
      return;
    }
    const nextItems = page.geometryObjects.filter((obj) => !idSet.has(obj.id));
    if (nextItems.length === page.geometryObjects.length) {
      return;
    }
    this.dispatchAction({
      type: 'ACTION_SET_GEOMETRY',
      pageId,
      items: structuredClone(nextItems),
    });
  };

  public getSelectedImageId = (): string | null => {
    return this.snapshot.selectedImageId;
  };

  public getSelectedLatexId = (): string | null => {
    return this.snapshot.selectedLatexId;
  };

  public requestRender = (): void => {
    this.publish({ renderVersion: this.snapshot.renderVersion + 1 });
  };

  private publish(patch: Partial<BoardStoreSnapshot>): void {
    if (this.disposed) {
      return;
    }

    this.snapshot = {
      ...this.snapshot,
      ...patch,
    };

    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }

  // ---------------------------------------------------------------------------
  // Document and TV freeze state
  // ---------------------------------------------------------------------------

  private isStudentFrozen(): boolean {
    return (
      this.role === 'student' &&
      this.snapshot.tvState.frozen
    );
  }

  private updateBoard(
    document: BoardDocument,
    toolSettings: ToolSettings = this.snapshot.toolSettings,
    tvState: TvDisplayState = this.snapshot.tvState,
    initializeDisplay = false
  ): void {
    const previous = this.snapshot;

    this.latestDocument = document;

    const studentFrozen =
      this.role === 'student' && tvState.frozen;

    const visibleDocument =
      studentFrozen && !initializeDisplay
        ? previous.document
        : document;

    const previousPage = activePage(previous.document);
    const visiblePage = activePage(visibleDocument);

    const pageChanged = previousPage.id !== visiblePage.id;

    let selectedImageId = previous.selectedImageId;
    let selectedLatexId = previous.selectedLatexId;
    let selectedGeoId = previous.selectedGeoId;
    let liveStrokes = this.liveStrokesState;
    let remoteCursor = previous.remoteCursor;

    if (
      pageChanged ||
      !visiblePage.images.some(
        (image) => image.id === selectedImageId
      )
    ) {
      selectedImageId = null;
    }

    if (
      pageChanged ||
      !visiblePage.latexNodes.some(
        (node) => node.id === selectedLatexId
      )
    ) {
      selectedLatexId = null;
    }

    if (
      pageChanged ||
      !visiblePage.geometryObjects.some(
        (obj) => obj.id === selectedGeoId
      )
    ) {
      selectedGeoId = null;
    }

    if (pageChanged || studentFrozen) {
      liveStrokes = createLiveStrokes();
      remoteCursor = null;
    } else {
      // Remove live overlays once their strokes have been committed.
      for (const role of ['teacher', 'student'] as const) {
        const live = liveStrokes[role];

        if (!live) {
          continue;
        }

        const page = visibleDocument.pages.find(
          (item) => item.id === live.pageId
        );

        const committed = page?.strokes.some(
          (stroke) => stroke.id === live.stroke.id
        );

        if (!page || committed) {
          liveStrokes = {
            ...liveStrokes,
            [role]: null,
          };
        }
      }
    }

    if (
      this.role === 'teacher' &&
      (tvState.frozen || !tvState.isOpen)
    ) {
      liveStrokes = {
        ...liveStrokes,
        student: null,
      };

      remoteCursor = null;
    }

    const selection: MultiSelection = pageChanged
      ? { ...EMPTY_MULTI_SELECTION }
      : {
          strokeIds: previous.selection.strokeIds.filter((id) =>
            visiblePage.strokes.some((s) => s.id === id),
          ),
          imageIds: previous.selection.imageIds.filter((id) =>
            visiblePage.images.some((i) => i.id === id),
          ),
          latexIds: previous.selection.latexIds.filter((id) =>
            visiblePage.latexNodes.some((n) => n.id === id),
          ),
          geoIds: previous.selection.geoIds.filter((id) =>
            visiblePage.geometryObjects.some((g) => g.id === id),
          ),
        };

    let nextViewport = previous.viewport;
    if (pageChanged && this.role === 'teacher') {
      const saved = this.pageViewports.get(visiblePage.id) ?? {
        ...DEFAULT_VIEWPORT,
      };
      nextViewport = { ...saved, teacherAspect: this.teacherAspectRatio };
    }

    this.liveStrokesState = liveStrokes;

    this.publish({
      document: visibleDocument,
      toolSettings,
      tvState,
      viewport: nextViewport,
      selectedImageId,
      selectedLatexId,
      selectedGeoId,
      selection,
      liveStrokes,
      remoteCursor,
    });
  }

  private commitDocument(
    patch: Partial<Omit<BoardDocument, 'version'>>,
    markDirty = true
  ): void {
    this.updateBoard({
      ...this.latestDocument,
      ...patch,
      version: this.latestDocument.version + 1,
    });
    if (markDirty && this.role === 'teacher' && !this.snapshot.isDirty) {
      this.publish({ isDirty: true });
    }
  }

  private commitPage(
    pageId: string,
    updater: (page: BoardPage) => BoardPage
  ): boolean {
    const index = this.latestDocument.pages.findIndex(
      (page) => page.id === pageId
    );

    const previous = this.latestDocument.pages[index];

    if (!previous) {
      return false;
    }

    const next = updater(previous);

    if (previous === next) {
      return false;
    }

    const history = this.getHistory(pageId);

    pushHistory(history.undo, previous);
    history.redo.length = 0;

    this.replacePage(index, next);

    return true;
  }

  private replacePage(index: number, page: BoardPage): void {
    const pages = [...this.latestDocument.pages];
    pages[index] = page;

    this.commitDocument({ pages });
  }

  private nextPageId(): string {
    let sequence = this.latestDocument.version + 1;
    let id = `page-${sequence}`;

    while (this.latestDocument.pages.some((page) => page.id === id)) {
      sequence += 1;
      id = `page-${sequence}`;
    }

    return id;
  }

  // ---------------------------------------------------------------------------
  // Undo and redo
  // ---------------------------------------------------------------------------

  private getHistory(pageId: string): PageHistory {
    let history = this.histories.get(pageId);

    if (!history) {
      history = {
        undo: [],
        redo: [],
      };

      this.histories.set(pageId, history);
    }

    return history;
  }

  public canUndo = (): boolean => {
    if (this.isStudentFrozen()) {
      return false;
    }

    const history = this.histories.get(this.getPage().id);

    return (
      (history?.undo.length ?? 0) > 0 ||
      (this.role === 'student' && this.api !== undefined)
    );
  };

  public canRedo = (): boolean => {
    if (this.isStudentFrozen()) {
      return false;
    }

    const history = this.histories.get(this.getPage().id);

    return (
      (history?.redo.length ?? 0) > 0 ||
      (this.role === 'student' && this.api !== undefined)
    );
  };

  private applyUndo(): void {
    const page = activePage(this.latestDocument);
    const history = this.getHistory(page.id);
    const previous = history.undo.pop();

    if (!previous) {
      return;
    }

    pushHistory(history.redo, page);

    this.replacePage(
      this.latestDocument.activePageIndex,
      previous
    );
  }

  private applyRedo(): void {
    const page = activePage(this.latestDocument);
    const history = this.getHistory(page.id);
    const next = history.redo.pop();

    if (!next) {
      return;
    }

    pushHistory(history.undo, page);

    this.replacePage(
      this.latestDocument.activePageIndex,
      next
    );
  }

  public undo = (): void => {
    this.dispatchAction({ type: 'ACTION_UNDO' });
  };

  public redo = (): void => {
    this.dispatchAction({ type: 'ACTION_REDO' });
  };

  // ---------------------------------------------------------------------------
  // Page management
  // ---------------------------------------------------------------------------

  public setPage = (index: number): void => {
    this.dispatchAction({
      type: 'ACTION_SET_PAGE',
      index,
    });
  };

  public addPage = (): void => {
    this.dispatchAction({
      type: 'ACTION_ADD_PAGE',
    });
  };

  public clearPage = (
    pageId: string = this.getPage().id
  ): void => {
    this.dispatchAction({
      type: 'ACTION_CLEAR_PAGE',
      pageId,
    });
  };

  public deletePage = (
    index: number = this.latestDocument.activePageIndex
  ): void => {
    // Page deletion is a teacher-only operation in the current sync contract.
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }

    const document = this.latestDocument;
    const deleted = document.pages[index];

    if (
      !Number.isInteger(index) ||
      !deleted ||
      document.pages.length <= 1
    ) {
      return;
    }

    const pages = document.pages.filter(
      (_, pageIndex) => pageIndex !== index
    );

    let nextActiveIndex = document.activePageIndex;

    if (index < nextActiveIndex) {
      nextActiveIndex -= 1;
    }

    nextActiveIndex = Math.min(
      nextActiveIndex,
      pages.length - 1
    );

    this.histories.delete(deleted.id);

    this.commitDocument({
      pages,
      activePageIndex: nextActiveIndex,
    });

    this.sendFullSync();
  };

  public setPageBackground = (
    background: PageBackground,
    pageId: string = this.getPage().id
  ): void => {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }

    const currentPage = this.latestDocument.pages.find((p) => p.id === pageId);
    const prevBg = currentPage?.background ?? 'white';

    const changed = this.commitPage(pageId, (page) => {
      if (page.background === background) {
        return page;
      }

      return {
        ...page,
        background,
      };
    });

    if (changed) {
      // Auto-contrast pen color when toggling between light and dark boards
      const wasDark = isDarkBackground(prevBg);
      const nowDark = isDarkBackground(background);
      const currentPen = this.snapshot.toolSettings.penColor.toLowerCase();
      if (!wasDark && nowDark && (currentPen === '#0f172a' || currentPen === '#000000')) {
        this.publish({
          toolSettings: {
            ...this.snapshot.toolSettings,
            penColor: '#ffffff',
          },
        });
      } else if (wasDark && !nowDark && currentPen === '#ffffff') {
        this.publish({
          toolSettings: {
            ...this.snapshot.toolSettings,
            penColor: '#0f172a',
          },
        });
      }

      this.sendFullSync();
    }
  };

  // ---------------------------------------------------------------------------
  // Viewport (Pan & Zoom Camera)
  // ---------------------------------------------------------------------------

  public getViewport = (): ViewportState => {
    return this.snapshot.viewport;
  };

  public setLastPointerWorld = (
    x: number,
    y: number,
    inside: boolean,
  ): void => {
    this.lastPointerWorld = { x, y, inside };
  };

  public getLastPointerWorld = (): {
    x: number;
    y: number;
    inside: boolean;
  } => {
    return this.lastPointerWorld;
  };

  public getViewportCenterWorld = (): { x: number; y: number } => {
    const vp = this.snapshot.viewport;
    const z = Math.max(MIN_ZOOM, vp.zoom || 1);
    return {
      x: BOARD_WIDTH / 2 - vp.panX / z,
      y: BOARD_HEIGHT / 2 - vp.panY / z,
    };
  };

  public setTeacherAspect = (aspect: number): void => {
    if (this.role !== 'teacher' || !Number.isFinite(aspect) || aspect <= 0.2) {
      return;
    }
    if (
      this.teacherAspectRatio !== undefined &&
      Math.abs(this.teacherAspectRatio - aspect) < 0.002
    ) {
      return;
    }
    this.teacherAspectRatio = aspect;
    const cur = this.snapshot.viewport;
    const next: ViewportState = { ...cur, teacherAspect: aspect };
    this.publish({ viewport: next });
    this.sendViewportSync(next);
  };

  private sendViewportSync(viewport: ViewportState): void {
    if (this.disposed || !this.api) {
      return;
    }
    this.pendingViewportSync = viewport;
    if (this.viewportIpcTimer !== null) {
      return;
    }
    this.api.sendSync({ type: 'SYNC_VIEWPORT', viewport });
    this.pendingViewportSync = null;
    this.viewportIpcTimer = window.setTimeout(() => {
      this.viewportIpcTimer = null;
      if (this.pendingViewportSync && !this.disposed) {
        const latest = this.pendingViewportSync;
        this.pendingViewportSync = null;
        this.api?.sendSync({ type: 'SYNC_VIEWPORT', viewport: latest });
      }
    }, 16);
  }

  public setViewport = (next: ViewportState, syncToTv = true): void => {
    if (this.disposed) {
      return;
    }
    const zoom = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, Number.isFinite(next.zoom) ? next.zoom : 1),
    );
    const panX = Number.isFinite(next.panX)
      ? Math.max(-12000, Math.min(12000, next.panX))
      : 0;
    const panY = Number.isFinite(next.panY)
      ? Math.max(-12000, Math.min(12000, next.panY))
      : 0;

    const prev = this.snapshot.viewport;
    if (
      Math.abs(prev.zoom - zoom) < 1e-4 &&
      Math.abs(prev.panX - panX) < 1e-3 &&
      Math.abs(prev.panY - panY) < 1e-3
    ) {
      return;
    }

    const clamped: ViewportState = {
      panX,
      panY,
      zoom,
      teacherAspect:
        next.teacherAspect ?? this.teacherAspectRatio ?? prev.teacherAspect,
    };
    const pageId = this.getPage().id;
    this.pageViewports.set(pageId, clamped);
    this.publish({ viewport: clamped });

    if (
      syncToTv &&
      (this.role === 'teacher' ||
        (this.role === 'student' &&
          this.snapshot.tvState.mode === 'interactive' &&
          !this.snapshot.tvState.frozen))
    ) {
      this.sendViewportSync(clamped);
    }
  };

  public resetViewport = (): void => {
    this.setViewport({ ...DEFAULT_VIEWPORT });
  };

  public zoomBy = (factor: number): void => {
    const cur = this.snapshot.viewport;
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cur.zoom * factor));
    if (Math.abs(nextZoom - cur.zoom) < 1e-4) return;
    // Keep board center (BOARD_WIDTH/2, BOARD_HEIGHT/2) visually anchored
    const cx = BOARD_WIDTH / 2;
    const cy = BOARD_HEIGHT / 2;
    const worldCenterX = cx - cur.panX / cur.zoom;
    const worldCenterY = cy - cur.panY / cur.zoom;
    const nextPanX = (cx - worldCenterX) * nextZoom;
    const nextPanY = (cy - worldCenterY) * nextZoom;
    this.setViewport({ panX: nextPanX, panY: nextPanY, zoom: nextZoom });
  };

  public fitContentViewport = (): void => {
    const page = this.getPage();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    const expand = (x: number, y: number): void => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    };

    for (const stroke of page.strokes) {
      if (stroke.shape?.type === 'line') {
        expand(stroke.shape.x1, stroke.shape.y1);
        expand(stroke.shape.x2, stroke.shape.y2);
      } else if (stroke.shape?.type === 'circle') {
        expand(stroke.shape.cx - stroke.shape.r, stroke.shape.cy - stroke.shape.r);
        expand(stroke.shape.cx + stroke.shape.r, stroke.shape.cy + stroke.shape.r);
      } else {
        for (const pt of stroke.points) {
          expand(pt.x, pt.y);
        }
      }
    }
    for (const img of page.images) {
      expand(img.x, img.y);
      expand(img.x + img.width, img.y + img.height);
    }
    for (const node of page.latexNodes) {
      expand(node.x, node.y);
      expand(node.x + (node.width ?? 220), node.y + (node.height ?? 90));
    }
    for (const geo of page.geometryObjects) {
      if (geo.kind === 'point-free') {
        expand(geo.x, geo.y);
      } else if (geo.kind === 'solid-3d') {
        expand(geo.data.cx - geo.data.scale * 1.4, geo.data.cy - geo.data.scale * 1.4);
        expand(geo.data.cx + geo.data.scale * 1.4, geo.data.cy + geo.data.scale * 1.4);
      }
    }

    if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) {
      this.resetViewport();
      return;
    }

    const pad = 90;
    const contentW = Math.max(240, maxX - minX + pad * 2);
    const contentH = Math.max(160, maxY - minY + pad * 2);
    const fitZoom = Math.min(
      1.6,
      Math.max(
        MIN_ZOOM,
        Math.min(BOARD_WIDTH / contentW, BOARD_HEIGHT / contentH),
      ),
    );
    const contentCx = (minX + maxX) / 2;
    const contentCy = (minY + maxY) / 2;
    const panX = (BOARD_WIDTH / 2 - contentCx) * fitZoom;
    const panY = (BOARD_HEIGHT / 2 - contentCy) * fitZoom;
    this.setViewport({ panX, panY, zoom: fitZoom });
  };

  // ---------------------------------------------------------------------------
  // Strokes
  // ---------------------------------------------------------------------------

  public addStroke = (
    stroke: StrokeItem,
    pageId: string = this.getPage().id
  ): void => {
    this.dispatchAction({
      type: 'ACTION_ADD_STROKE',
      pageId,
      stroke: structuredClone(stroke),
    });
  };

  public removeStrokes = (
    ids: string[],
    pageId: string = this.getPage().id
  ): void => {
    if (ids.length === 0) {
      return;
    }

    this.dispatchAction({
      type: 'ACTION_REMOVE_STROKES',
      pageId,
      strokeIds: [...ids],
    });
  };

  // ---------------------------------------------------------------------------
  // Tool settings
  // ---------------------------------------------------------------------------

  public updateToolSettings = (
    patch: Partial<ToolSettings>
  ): void => {
    this.dispatchAction({
      type: 'ACTION_UPDATE_TOOL',
      patch: { ...patch },
    });
  };

  public setActiveTool = (toolId: string): void => {
    this.updateToolSettings({
      activeToolId: toolId,
    });
  };

  // ---------------------------------------------------------------------------
  // Images
  // ---------------------------------------------------------------------------

  /**
   * Image mutations are teacher-only until image action messages
   * are introduced into the shared SyncMessage contract.
   */

  public addImage = (
    image: BoardImageItem,
    pageId: string = this.getPage().id
  ): void => {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }

    const changed = this.commitPage(pageId, (page) => {
      if (page.images.some((item) => item.id === image.id)) {
        return page;
      }

      return {
        ...page,
        images: [
          ...page.images,
          { ...image },
        ],
      };
    });

    if (changed) {
      this.sendFullSync();
    }
  };

  public updateImage = (
    id: string,
    patch: Partial<BoardImageItem>,
    pageId: string = this.getPage().id
  ): void => {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }

    const changed = this.commitPage(pageId, (page) => {
      const existing = page.images.find(
        (image) => image.id === id
      );

      if (!existing) {
        return page;
      }

      const updated: BoardImageItem = {
        ...existing,
        ...patch,
        id: existing.id,
      };

      if (
        existing.src === updated.src &&
        existing.x === updated.x &&
        existing.y === updated.y &&
        existing.width === updated.width &&
        existing.height === updated.height &&
        existing.gaps === updated.gaps &&
        existing.pdfMeta === updated.pdfMeta
      ) {
        return page;
      }

      return {
        ...page,
        images: page.images.map((image) =>
          image.id === id ? updated : image
        ),
      };
    });

    if (changed) {
      this.sendFullSync();
    }
  };

  public removeImage = (
    id: string,
    pageId: string = this.getPage().id
  ): void => {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }

    const changed = this.commitPage(pageId, (page) => {
      const images = page.images.filter(
        (image) => image.id !== id
      );

      if (images.length === page.images.length) {
        return page;
      }

      return {
        ...page,
        images,
      };
    });

    if (changed) {
      this.sendFullSync();
    }
  };

  // ---------------------------------------------------------------------------
  // PDF Question Answer-Space Gaps (Non-destructive 60fps stretch + lightweight sync)
  // ---------------------------------------------------------------------------

  private studentPdfGapOrigins = new Map<string, BoardPage>();

  public previewPdfGapDrag = (opts: {
    pageId?: string;
    imageId: string;
    originPage: BoardPage;
    nextGaps: PdfAnswerGap[];
    shiftCutY: number;
    shiftDeltaY: number;
    colMinX: number;
    colMaxX: number;
  }): void => {
    if (this.role !== 'teacher' || this.disposed) return;
    const pageId = opts.pageId ?? opts.originPage.id;
    const index = this.latestDocument.pages.findIndex((p) => p.id === pageId);
    if (index < 0) return;

    const originImg = opts.originPage.images.find((i) => i.id === opts.imageId);
    if (!originImg) return;

    const updatedImg = withUpdatedPdfGaps(originImg, opts.nextGaps);
    const shifted = shiftPageAnnotationsForPdfGap(
      opts.originPage,
      opts.colMinX,
      opts.colMaxX,
      opts.shiftCutY,
      opts.shiftDeltaY,
    );

    const nextPage: BoardPage = {
      ...opts.originPage,
      images: opts.originPage.images.map((img) =>
        img.id === opts.imageId ? updatedImg : img,
      ),
      strokes: shifted.strokes,
      latexNodes: shifted.latexNodes,
      geometryObjects: shifted.geometryObjects,
    };

    this.replacePage(index, nextPage);

    this.api?.sendSync({
      type: 'SYNC_PDF_GAP',
      pageId,
      imageId: opts.imageId,
      gaps: updatedImg.gaps ?? [],
      totalHeight: updatedImg.height,
      shiftCutY: opts.shiftCutY,
      shiftDeltaY: opts.shiftDeltaY,
      columnMinX: opts.colMinX,
      columnMaxX: opts.colMaxX,
      phase: 'preview',
    });
  };

  public commitPdfGapDrag = (opts: {
    pageId?: string;
    imageId: string;
    originPage: BoardPage;
    nextGaps: PdfAnswerGap[];
    shiftCutY: number;
    shiftDeltaY: number;
    colMinX: number;
    colMaxX: number;
  }): void => {
    if (this.role !== 'teacher' || this.disposed) return;
    const pageId = opts.pageId ?? opts.originPage.id;
    const index = this.latestDocument.pages.findIndex((p) => p.id === pageId);
    if (index < 0) return;

    const originImg = opts.originPage.images.find((i) => i.id === opts.imageId);
    if (!originImg) return;

    const updatedImg = withUpdatedPdfGaps(originImg, opts.nextGaps);
    const shifted = shiftPageAnnotationsForPdfGap(
      opts.originPage,
      opts.colMinX,
      opts.colMaxX,
      opts.shiftCutY,
      opts.shiftDeltaY,
    );

    const nextPage: BoardPage = {
      ...opts.originPage,
      images: opts.originPage.images.map((img) =>
        img.id === opts.imageId ? updatedImg : img,
      ),
      strokes: shifted.strokes,
      latexNodes: shifted.latexNodes,
      geometryObjects: shifted.geometryObjects,
    };

    const history = this.getHistory(pageId);
    pushHistory(history.undo, opts.originPage);
    history.redo.length = 0;

    this.replacePage(index, nextPage);

    this.api?.sendSync({
      type: 'SYNC_PDF_GAP',
      pageId,
      imageId: opts.imageId,
      gaps: updatedImg.gaps ?? [],
      totalHeight: updatedImg.height,
      shiftCutY: opts.shiftCutY,
      shiftDeltaY: opts.shiftDeltaY,
      columnMinX: opts.colMinX,
      columnMaxX: opts.colMaxX,
      phase: 'commit',
    });
  };

  public cancelPdfGapDrag = (
    pageId: string,
    imageId: string,
    originPage: BoardPage,
  ): void => {
    if (this.role !== 'teacher' || this.disposed) return;
    const index = this.latestDocument.pages.findIndex((p) => p.id === pageId);
    if (index < 0) return;
    const originImg = originPage.images.find((i) => i.id === imageId);
    this.replacePage(index, originPage);
    if (originImg) {
      this.api?.sendSync({
        type: 'SYNC_PDF_GAP',
        pageId,
        imageId,
        gaps: originImg.gaps ?? [],
        totalHeight: originImg.height,
        phase: 'cancel',
      });
    }
  };

  public autoExpandPdfQuestions = (
    imageId: string,
    gapHeight: number = DEFAULT_AUTO_GAP_HEIGHT,
    pattern?: PdfGapPattern,
    pageId: string = this.getPage().id,
  ): number => {
    if (this.role !== 'teacher' || this.disposed) return 0;
    let addedCount = 0;

    const changed = this.commitPage(pageId, (page) => {
      const img = page.images.find((i) => i.id === imageId);
      if (!img) return page;
      const detected = img.pdfMeta?.detectedCuts ?? [];
      if (detected.length === 0) return page;

      const chosenPattern: PdfGapPattern =
        pattern ?? img.pdfMeta?.defaultGapPattern ?? DEFAULT_GAP_PATTERN;
      const existing = img.gaps ?? [];
      const merged: PdfAnswerGap[] = [...existing];

      for (const cut of detected) {
        const collides = merged.some(
          (g) => Math.abs(g.cutRatio - cut.cutRatio) < 0.025,
        );
        if (collides) continue;
        merged.push({
          id: `pdf-gap-${crypto.randomUUID()}`,
          cutRatio: cut.cutRatio,
          height: gapHeight,
          pattern: chosenPattern,
          lineSpacing: DEFAULT_GAP_LINE_SPACING,
          label: cut.label,
        });
        addedCount++;
      }

      if (addedCount === 0) return page;

      // Apply sequential shifts bottom-to-top so existing annotations stay aligned
      const newCutsOnly = merged
        .filter((g) => !existing.some((e) => e.id === g.id))
        .sort((a, b) => b.cutRatio - a.cutRatio);

      let workingPage: BoardPage = page;
      const colMinX = img.x - 24;
      const colMaxX = img.x + img.width + 24;
      for (const cutGap of newCutsOnly) {
        const currentImg = workingPage.images.find((i) => i.id === imageId) ?? img;
        const layout = computePdfImageLayout(currentImg);
        let extraAbove = 0;
        for (const g of layout.gaps) {
          if (g.cutRatio < cutGap.cutRatio) extraAbove += g.height;
        }
        const cutWorldY = currentImg.y + cutGap.cutRatio * layout.baseHeight + extraAbove;
        const shifted = shiftPageAnnotationsForPdfGap(
          workingPage,
          colMinX,
          colMaxX,
          cutWorldY,
          cutGap.height,
        );
        workingPage = {
          ...workingPage,
          strokes: shifted.strokes,
          latexNodes: shifted.latexNodes,
          geometryObjects: shifted.geometryObjects,
        };
      }

      const updatedImg = withUpdatedPdfGaps(img, merged);
      return {
        ...workingPage,
        images: workingPage.images.map((i) => (i.id === imageId ? updatedImg : i)),
      };
    });

    if (changed) {
      this.sendFullSync();
    }
    return addedCount;
  };

  public setPdfGapsPattern = (
    imageId: string,
    pattern: PdfGapPattern,
    gapId?: string,
    pageId: string = this.getPage().id,
  ): void => {
    if (this.role !== 'teacher' || this.disposed) return;
    let updatedRef: BoardImageItem | null = null;

    const changed = this.commitPage(pageId, (page) => {
      const img = page.images.find((i) => i.id === imageId);
      if (!img) return page;
      const nextGaps = (img.gaps ?? []).map((g) =>
        !gapId || g.id === gapId ? { ...g, pattern } : g,
      );
      const updatedImg: BoardImageItem = {
        ...withUpdatedPdfGaps(img, nextGaps),
        pdfMeta: {
          isPdfPage: true,
          ...(img.pdfMeta ?? { baseHeight: img.height }),
          defaultGapPattern: pattern,
        },
      };
      updatedRef = updatedImg;
      return {
        ...page,
        images: page.images.map((i) => (i.id === imageId ? updatedImg : i)),
      };
    });

    if (changed && updatedRef) {
      const ref: BoardImageItem = updatedRef;
      this.api?.sendSync({
        type: 'SYNC_PDF_GAP',
        pageId,
        imageId,
        gaps: ref.gaps ?? [],
        totalHeight: ref.height,
        phase: 'commit',
      });
    }
  };

  public removePdfGap = (
    imageId: string,
    gapId: string,
    pageId: string = this.getPage().id,
  ): void => {
    if (this.role !== 'teacher' || this.disposed) return;
    let syncPayload: {
      gaps: PdfAnswerGap[];
      totalHeight: number;
      shiftCutY: number;
      shiftDeltaY: number;
      colMinX: number;
      colMaxX: number;
    } | null = null;

    const changed = this.commitPage(pageId, (page) => {
      const img = page.images.find((i) => i.id === imageId);
      if (!img || !img.gaps) return page;
      const layout = computePdfImageLayout(img);
      const targetRect = layout.gapRects.find((r) => r.gap.id === gapId);
      if (!targetRect) return page;

      const nextGaps = img.gaps.filter((g) => g.id !== gapId);
      const updatedImg = withUpdatedPdfGaps(img, nextGaps);
      const deltaY = -targetRect.worldHeight;
      const colMinX = img.x - 24;
      const colMaxX = img.x + img.width + 24;
      const shifted = shiftPageAnnotationsForPdfGap(
        page,
        colMinX,
        colMaxX,
        targetRect.worldBottom,
        deltaY,
      );

      syncPayload = {
        gaps: updatedImg.gaps ?? [],
        totalHeight: updatedImg.height,
        shiftCutY: targetRect.worldBottom,
        shiftDeltaY: deltaY,
        colMinX,
        colMaxX,
      };

      return {
        ...page,
        images: page.images.map((i) => (i.id === imageId ? updatedImg : i)),
        strokes: shifted.strokes,
        latexNodes: shifted.latexNodes,
        geometryObjects: shifted.geometryObjects,
      };
    });

    if (changed && syncPayload) {
      const sp = syncPayload as {
        gaps: PdfAnswerGap[];
        totalHeight: number;
        shiftCutY: number;
        shiftDeltaY: number;
        colMinX: number;
        colMaxX: number;
      };
      this.api?.sendSync({
        type: 'SYNC_PDF_GAP',
        pageId,
        imageId,
        gaps: sp.gaps,
        totalHeight: sp.totalHeight,
        shiftCutY: sp.shiftCutY,
        shiftDeltaY: sp.shiftDeltaY,
        columnMinX: sp.colMinX,
        columnMaxX: sp.colMaxX,
        phase: 'commit',
      });
    }
  };

  public adjustPdfGapHeight = (
    imageId: string,
    gapId: string,
    deltaHeight: number,
    pageId: string = this.getPage().id,
  ): void => {
    if (this.role !== 'teacher' || this.disposed) return;
    const page = this.latestDocument.pages.find((p) => p.id === pageId);
    const img = page?.images.find((i) => i.id === imageId);
    if (!page || !img || !img.gaps) return;

    const layout = computePdfImageLayout(img);
    const targetRect = layout.gapRects.find((r) => r.gap.id === gapId);
    if (!targetRect) return;

    const nextHeight = Math.max(0, Math.min(3600, targetRect.gap.height + deltaHeight));
    const actualDelta = nextHeight - targetRect.gap.height;
    if (Math.abs(actualDelta) < 0.5) return;

    const nextGaps = img.gaps.map((g) =>
      g.id === gapId ? { ...g, height: nextHeight } : g,
    );

    this.commitPdfGapDrag({
      pageId,
      imageId,
      originPage: page,
      nextGaps,
      shiftCutY: targetRect.worldBottom,
      shiftDeltaY: actualDelta,
      colMinX: img.x - 24,
      colMaxX: img.x + img.width + 24,
    });
  };

  public collapseAllPdfGaps = (
    imageId: string,
    pageId: string = this.getPage().id,
  ): void => {
    if (this.role !== 'teacher' || this.disposed) return;
    const changed = this.commitPage(pageId, (page) => {
      const img = page.images.find((i) => i.id === imageId);
      if (!img || !img.gaps || img.gaps.length === 0) return page;
      const layout = computePdfImageLayout(img);
      let workingPage: BoardPage = page;
      const colMinX = img.x - 24;
      const colMaxX = img.x + img.width + 24;
      // Collapse from bottom to top
      for (let i = layout.gapRects.length - 1; i >= 0; i--) {
        const rect = layout.gapRects[i];
        const shifted = shiftPageAnnotationsForPdfGap(
          workingPage,
          colMinX,
          colMaxX,
          rect.worldBottom,
          -rect.worldHeight,
        );
        workingPage = {
          ...workingPage,
          strokes: shifted.strokes,
          latexNodes: shifted.latexNodes,
          geometryObjects: shifted.geometryObjects,
        };
      }
      const updatedImg = withUpdatedPdfGaps(img, []);
      return {
        ...workingPage,
        images: workingPage.images.map((i) => (i.id === imageId ? updatedImg : i)),
      };
    });

    if (changed) {
      this.sendFullSync();
    }
  };

  public setSelectedImageId = (id: string | null): void => {
    if (this.isStudentFrozen() || this.disposed) {
      return;
    }

    const selectedImageId =
      id !== null &&
      this.getPage().images.some((image) => image.id === id)
        ? id
        : null;

    if (selectedImageId !== this.snapshot.selectedImageId) {
      this.publish({ selectedImageId });
    }
  };

  // ---------------------------------------------------------------------------
  // LaTeX nodes (Phase 3 — lightweight delta sync)
  // ---------------------------------------------------------------------------

  private sendLatexDelta(pageId: string): void {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }
    const page = this.latestDocument.pages.find((p) => p.id === pageId);
    if (!page) {
      return;
    }
    this.api?.sendSync({
      type: 'SYNC_SET_LATEX',
      pageId,
      latexNodes: structuredClone(page.latexNodes),
    });
  }

  public addLatexNode = (
    node: LatexItem,
    pageId: string = this.getPage().id
  ): void => {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }

    this.latexDragUndoSnapshot = null;

    const changed = this.commitPage(pageId, (page) => {
      if (page.latexNodes.some((item) => item.id === node.id)) {
        return page;
      }
      return {
        ...page,
        latexNodes: [...page.latexNodes, { ...node }],
      };
    });

    if (changed) {
      this.sendLatexDelta(pageId);
    }
  };

  public updateLatexNode = (
    id: string,
    patch: Partial<LatexItem>,
    recordHistory = true,
    pageId: string = this.getPage().id
  ): void => {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }

    const index = this.latestDocument.pages.findIndex((p) => p.id === pageId);
    const currentPage = this.latestDocument.pages[index];
    if (!currentPage) {
      return;
    }

    const existing = currentPage.latexNodes.find((item) => item.id === id);
    if (!existing) {
      return;
    }

    const updated: LatexItem = {
      ...existing,
      ...patch,
      id: existing.id,
    };

    const same =
      existing.tex === updated.tex &&
      existing.x === updated.x &&
      existing.y === updated.y &&
      existing.fontSize === updated.fontSize &&
      existing.color === updated.color &&
      existing.width === updated.width &&
      existing.height === updated.height &&
      existing.bgMode === updated.bgMode;

    if (!recordHistory) {
      if (same) {
        return;
      }
      if (!this.latexDragUndoSnapshot || this.latexDragUndoSnapshot.pageId !== pageId) {
        this.latexDragUndoSnapshot = { pageId, page: currentPage };
      }
      const nextPage: BoardPage = {
        ...currentPage,
        latexNodes: currentPage.latexNodes.map((item) =>
          item.id === id ? updated : item
        ),
      };
      this.replacePage(index, nextPage);
      this.sendLatexDelta(pageId);
      return;
    }

    const dragOrigin =
      this.latexDragUndoSnapshot?.pageId === pageId
        ? this.latexDragUndoSnapshot.page
        : null;
    this.latexDragUndoSnapshot = null;

    if (dragOrigin) {
      const nextPage: BoardPage = same
        ? currentPage
        : {
            ...currentPage,
            latexNodes: currentPage.latexNodes.map((item) =>
              item.id === id ? updated : item
            ),
          };
      const history = this.getHistory(pageId);
      pushHistory(history.undo, dragOrigin);
      history.redo.length = 0;
      this.replacePage(index, nextPage);
      this.sendLatexDelta(pageId);
      return;
    }

    if (same) {
      return;
    }

    const changed = this.commitPage(pageId, (page) => ({
      ...page,
      latexNodes: page.latexNodes.map((item) =>
        item.id === id ? updated : item
      ),
    }));

    if (changed) {
      this.sendLatexDelta(pageId);
    }
  };

  public removeLatexNode = (
    id: string,
    pageId: string = this.getPage().id
  ): void => {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }

    this.latexDragUndoSnapshot = null;

    const changed = this.commitPage(pageId, (page) => {
      const latexNodes = page.latexNodes.filter((item) => item.id !== id);
      if (latexNodes.length === page.latexNodes.length) {
        return page;
      }
      return {
        ...page,
        latexNodes,
      };
    });

    if (changed) {
      this.sendLatexDelta(pageId);
    }
  };

  public setLatexNodes = (nodes: LatexItem[], targetPageId?: string): void => {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }

    const pageId = targetPageId ?? this.getPage().id;
    const changed = this.commitPage(pageId, (page) => ({
      ...page,
      latexNodes: nodes.map((n) => ({ ...n })),
    }));

    if (changed) {
      this.sendLatexDelta(pageId);
    }
  };

  public setSelectedLatexId = (id: string | null): void => {
    if (this.isStudentFrozen() || this.disposed) {
      return;
    }

    const selectedLatexId =
      id !== null &&
      this.getPage().latexNodes.some((node) => node.id === id)
        ? id
        : null;

    if (selectedLatexId !== this.snapshot.selectedLatexId) {
      this.publish({ selectedLatexId });
    }
  };

  public getSelectedGeoId = (): string | null => {
    return this.snapshot.selectedGeoId;
  };

  public setSelectedGeoId = (id: string | null): void => {
    if (this.isStudentFrozen() || this.disposed) {
      return;
    }

    const selectedGeoId =
      id !== null &&
      this.getPage().geometryObjects.some((obj) => obj.id === id)
        ? id
        : null;

    const nextSelection: MultiSelection = selectedGeoId
      ? { strokeIds: [], imageIds: [], latexIds: [], geoIds: [selectedGeoId] }
      : { ...EMPTY_MULTI_SELECTION };

    this.publish({
      selectedGeoId,
      selectedImageId: selectedGeoId ? null : this.snapshot.selectedImageId,
      selectedLatexId: selectedGeoId ? null : this.snapshot.selectedLatexId,
      selection:
        selectedGeoId !== null
          ? nextSelection
          : { ...this.snapshot.selection, geoIds: [] },
    });
  };

  public getSelection = (): MultiSelection => {
    return this.snapshot.selection;
  };

  public setSelection = (sel: MultiSelection): void => {
    if (this.isStudentFrozen() || this.disposed) {
      return;
    }
    const page = this.getPage();
    const strokeIds = Array.from(new Set(sel.strokeIds)).filter((id) =>
      page.strokes.some((s) => s.id === id),
    );
    const imageIds = Array.from(new Set(sel.imageIds)).filter((id) =>
      page.images.some((i) => i.id === id),
    );
    const latexIds = Array.from(new Set(sel.latexIds)).filter((id) =>
      page.latexNodes.some((n) => n.id === id),
    );
    const geoIds = Array.from(new Set(sel.geoIds)).filter((id) =>
      page.geometryObjects.some((g) => g.id === id),
    );

    const total =
      strokeIds.length + imageIds.length + latexIds.length + geoIds.length;
    const singleImage = total === 1 && imageIds.length === 1 ? imageIds[0]! : null;
    const singleLatex = total === 1 && latexIds.length === 1 ? latexIds[0]! : null;
    const singleGeo = total === 1 && geoIds.length === 1 ? geoIds[0]! : null;

    const solidSubTarget =
      sel.solidSubTarget && geoIds.includes(sel.solidSubTarget.solidId)
        ? sel.solidSubTarget
        : null;

    this.publish({
      selection: { strokeIds, imageIds, latexIds, geoIds, solidSubTarget },
      selectedImageId: singleImage,
      selectedLatexId: singleLatex,
      selectedGeoId: singleGeo,
    });
  };

  public clearSelection = (): void => {
    this.setSelection({ ...EMPTY_MULTI_SELECTION });
  };

  public applySelectionStyle = (style: {
    color?: string;
    opacity?: number;
    size?: number;
    dashed?: boolean;
    solidLineStyle?: 'auto' | 'solid' | 'dashed';
    solidFillOpacity?: number;
    solidShowAltitude?: boolean;
    solidShowOxyz?: boolean;
    resetSolidRotation?: boolean;
  }): void => {
    if (this.role !== 'teacher' || this.disposed) return;
    const sel = this.snapshot.selection;
    const total =
      sel.strokeIds.length +
      sel.imageIds.length +
      sel.latexIds.length +
      sel.geoIds.length;
    if (total === 0) return;

    const strokeSet = new Set(sel.strokeIds);
    const imageSet = new Set(sel.imageIds);
    const latexSet = new Set(sel.latexIds);
    const geoSet = new Set(sel.geoIds);

    const changed = this.commitPage(this.getPage().id, (page) => {
      const nextStrokes =
        strokeSet.size > 0
          ? page.strokes.map((s) => {
              if (!strokeSet.has(s.id)) return s;
              return {
                ...s,
                ...(style.color !== undefined ? { color: style.color } : {}),
                ...(style.opacity !== undefined ? { opacity: style.opacity } : {}),
                ...(style.size !== undefined ? { size: style.size } : {}),
                ...(style.dashed !== undefined ? { dashed: style.dashed } : {}),
              };
            })
          : page.strokes;

      const nextImages =
        imageSet.size > 0 && style.opacity !== undefined
          ? page.images.map((img) =>
              imageSet.has(img.id) ? { ...img, opacity: style.opacity } : img,
            )
          : page.images;

      const nextLatex =
        latexSet.size > 0 && style.color !== undefined
          ? page.latexNodes.map((node) =>
              latexSet.has(node.id) ? { ...node, color: style.color! } : node,
            )
          : page.latexNodes;

      const nextGeo =
        geoSet.size > 0
          ? page.geometryObjects.map((g) => {
              if (!geoSet.has(g.id)) return g;
              if (g.kind === 'solid-3d') {
                const sub = sel.solidSubTarget;
                if (sub && sub.solidId === g.id) {
                  if (sub.kind === 'edge') {
                    const key = solid3DEdgeKey(sub.edgeA, sub.edgeB);
                    const prevOv = g.data.edgeOverrides?.[key] ?? {};
                    const nextStyle =
                      style.solidLineStyle ??
                      (style.dashed !== undefined
                        ? style.dashed
                          ? ('dashed' as const)
                          : ('solid' as const)
                        : prevOv.style);
                    return {
                      ...g,
                      data: {
                        ...g.data,
                        edgeOverrides: {
                          ...(g.data.edgeOverrides ?? {}),
                          [key]: {
                            ...prevOv,
                            ...(style.color !== undefined ? { color: style.color } : {}),
                            ...(style.size !== undefined ? { lineWidth: style.size } : {}),
                            ...(nextStyle !== undefined ? { style: nextStyle } : {}),
                            hidden: false,
                          },
                        },
                      },
                    };
                  }
                  if (sub.kind === 'segment') {
                    return {
                      ...g,
                      data: {
                        ...g.data,
                        extraSegments: g.data.extraSegments.map((seg) => {
                          if (seg.id !== sub.segmentId) return seg;
                          const nextStyle =
                            style.solidLineStyle ??
                            (style.dashed !== undefined
                              ? style.dashed
                                ? ('dashed' as const)
                                : ('solid' as const)
                              : seg.style);
                          return {
                            ...seg,
                            ...(style.color !== undefined ? { color: style.color } : {}),
                            ...(style.size !== undefined ? { lineWidth: style.size } : {}),
                            style: nextStyle,
                          };
                        }),
                      },
                    };
                  }
                  if (sub.kind === 'edge-point' && style.color !== undefined) {
                    return {
                      ...g,
                      data: {
                        ...g.data,
                        edgePoints: g.data.edgePoints.map((ep) =>
                          ep.id === sub.pointId
                            ? { ...ep, color: style.color! }
                            : ep,
                        ),
                      },
                    };
                  }
                }

                return {
                  ...g,
                  ...(style.color !== undefined ? { color: style.color } : {}),
                  data: {
                    ...g.data,
                    ...(style.opacity !== undefined
                      ? { opacity: style.opacity }
                      : {}),
                    ...(style.solidFillOpacity !== undefined
                      ? { fillOpacity: style.solidFillOpacity }
                      : {}),
                    ...(style.size !== undefined ? { lineWidth: style.size } : {}),
                    ...(style.solidLineStyle !== undefined
                      ? { lineStyle: style.solidLineStyle }
                      : {}),
                    ...(style.dashed !== undefined && style.solidLineStyle === undefined
                      ? {
                          lineStyle: style.dashed
                            ? ('dashed' as const)
                            : ('auto' as const),
                        }
                      : {}),
                    ...(style.solidShowAltitude !== undefined
                      ? { showAltitude: style.solidShowAltitude }
                      : {}),
                    ...(style.solidShowOxyz !== undefined
                      ? { showOxyz: style.solidShowOxyz }
                      : {}),
                    ...(style.resetSolidRotation
                      ? { yaw: 0.52, pitch: 0.38, orientation: undefined }
                      : {}),
                  },
                };
              }
              const updated = { ...g } as Record<string, unknown>;
              if (style.color !== undefined) updated.color = style.color;
              if (style.opacity !== undefined) updated.opacity = style.opacity;
              if (style.size !== undefined) updated.lineWidth = style.size;
              if (
                style.dashed !== undefined &&
                (g.kind === 'segment' ||
                  g.kind === 'line' ||
                  g.kind === 'perpendicular' ||
                  g.kind === 'parallel' ||
                  g.kind === 'perp-bisector' ||
                  g.kind === 'angle-bisector' ||
                  g.kind === 'circle' ||
                  g.kind === 'circumcircle' ||
                  g.kind === 'regular-polygon')
              ) {
                updated.dashed = style.dashed;
              }
              return updated as GeometryObjectItem;
            })
          : page.geometryObjects;

      return {
        ...page,
        strokes: nextStrokes,
        images: nextImages,
        latexNodes: nextLatex,
        geometryObjects: nextGeo,
      };
    });

    if (changed) {
      this.sendFullSync();
    }
  };

  public duplicateSelection = (): void => {
    if (this.role !== 'teacher' || this.disposed) return;
    const sel = this.snapshot.selection;
    const total =
      sel.strokeIds.length +
      sel.imageIds.length +
      sel.latexIds.length +
      sel.geoIds.length;
    if (total === 0) return;

    const OFFSET = 32;
    const newStrokeIds: string[] = [];
    const newImageIds: string[] = [];
    const newLatexIds: string[] = [];
    const newGeoIds: string[] = [];

    const changed = this.commitPage(this.getPage().id, (page) => {
      const strokeSet = new Set(sel.strokeIds);
      const imageSet = new Set(sel.imageIds);
      const latexSet = new Set(sel.latexIds);
      const geoSet = new Set(sel.geoIds);

      const addedStrokes: StrokeItem[] = [];
      for (const s of page.strokes) {
        if (!strokeSet.has(s.id)) continue;
        const copyId = crypto.randomUUID();
        newStrokeIds.push(copyId);
        addedStrokes.push({
          ...structuredClone(s),
          id: copyId,
          points: s.points.map((pt) => ({
            ...pt,
            x: pt.x + OFFSET,
            y: pt.y + OFFSET,
          })),
          ...(s.shape?.type === 'line'
            ? {
                shape: {
                  type: 'line' as const,
                  x1: s.shape.x1 + OFFSET,
                  y1: s.shape.y1 + OFFSET,
                  x2: s.shape.x2 + OFFSET,
                  y2: s.shape.y2 + OFFSET,
                },
              }
            : s.shape?.type === 'circle'
              ? {
                  shape: {
                    type: 'circle' as const,
                    cx: s.shape.cx + OFFSET,
                    cy: s.shape.cy + OFFSET,
                    r: s.shape.r,
                  },
                }
              : {}),
        });
      }

      const addedImages: BoardImageItem[] = [];
      for (const img of page.images) {
        if (!imageSet.has(img.id)) continue;
        const copyId = crypto.randomUUID();
        newImageIds.push(copyId);
        addedImages.push({
          ...img,
          id: copyId,
          x: img.x + OFFSET,
          y: img.y + OFFSET,
          pdfMeta: img.pdfMeta ? { ...img.pdfMeta } : undefined,
          gaps: img.gaps
            ? img.gaps.map((g) => ({ ...g, id: `pdf-gap-${crypto.randomUUID()}` }))
            : undefined,
        });
      }

      const addedLatex: LatexItem[] = [];
      for (const node of page.latexNodes) {
        if (!latexSet.has(node.id)) continue;
        const copyId = `latex-${crypto.randomUUID()}`;
        newLatexIds.push(copyId);
        addedLatex.push({
          ...node,
          id: copyId,
          x: node.x + OFFSET,
          y: node.y + OFFSET,
        });
      }

      const addedGeo: GeometryObjectItem[] = [];
      const geoIdMap = new Map<string, string>();
      const selectedGeos = page.geometryObjects.filter((g) => geoSet.has(g.id));
      for (const g of selectedGeos) {
        geoIdMap.set(g.id, crypto.randomUUID());
      }
      const refKeys = [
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
        'obj1Id',
        'obj2Id',
      ];
      for (const g of selectedGeos) {
        const copy = structuredClone(g);
        const newId = geoIdMap.get(g.id)!;
        copy.id = newId;
        newGeoIds.push(newId);
        if (copy.kind === 'solid-3d') {
          copy.data.cx += OFFSET;
          copy.data.cy += OFFSET;
        } else if (
          copy.kind === 'axes-graph' ||
          copy.kind === 'inequality-system'
        ) {
          copy.originX += OFFSET;
          copy.originY += OFFSET;
        } else if (
          copy.kind === 'number-line' ||
          copy.kind === 'variation-table'
        ) {
          copy.x += OFFSET;
          copy.y += OFFSET;
        } else if (copy.kind === 'point-free') {
          copy.x += OFFSET;
          copy.y += OFFSET;
        } else {
          const rec = copy as Record<string, unknown>;
          for (const rk of refKeys) {
            if (typeof rec[rk] === 'string' && geoIdMap.has(rec[rk] as string)) {
              rec[rk] = geoIdMap.get(rec[rk] as string);
            }
          }
        }
        addedGeo.push(copy);
      }

      return {
        ...page,
        strokes: [...page.strokes, ...addedStrokes],
        images: [...page.images, ...addedImages],
        latexNodes: [...page.latexNodes, ...addedLatex],
        geometryObjects: [...page.geometryObjects, ...addedGeo],
      };
    });

    if (changed) {
      this.setSelection({
        strokeIds: newStrokeIds,
        imageIds: newImageIds,
        latexIds: newLatexIds,
        geoIds: newGeoIds,
      });
      this.sendFullSync();
    }
  };

  public deleteSelection = (extraGeoIds: string[] = []): void => {
    if (this.role !== 'teacher' || this.disposed) return;
    const sel = this.snapshot.selection;

    // Granular 3D Sub-Object deletion (delete ONLY the selected edgePoint / extraSegment / hide edge!)
    if (sel.solidSubTarget) {
      const sub = sel.solidSubTarget;
      const changed = this.commitPage(this.getPage().id, (page) => ({
        ...page,
        geometryObjects: page.geometryObjects.map((g) => {
          if (g.id !== sub.solidId || g.kind !== 'solid-3d') return g;
          if (sub.kind === 'edge-point') {
            return {
              ...g,
              data: {
                ...g.data,
                edgePoints: g.data.edgePoints.filter((ep) => ep.id !== sub.pointId),
                extraSegments: g.data.extraSegments.filter(
                  (seg) => seg.fromId !== sub.pointId && seg.toId !== sub.pointId,
                ),
                sections: g.data.sections.filter(
                  (sec) => !sec.pointIds.includes(sub.pointId),
                ),
              },
            };
          }
          if (sub.kind === 'segment') {
            return {
              ...g,
              data: {
                ...g.data,
                extraSegments: g.data.extraSegments.filter(
                  (seg) => seg.id !== sub.segmentId,
                ),
              },
            };
          }
          if (sub.kind === 'edge') {
            const key = solid3DEdgeKey(sub.edgeA, sub.edgeB);
            return {
              ...g,
              data: {
                ...g.data,
                edgeOverrides: {
                  ...(g.data.edgeOverrides ?? {}),
                  [key]: {
                    ...(g.data.edgeOverrides?.[key] ?? {}),
                    hidden: true,
                  },
                },
              },
            };
          }
          return g;
        }),
      }));
      this.clearSelection();
      if (changed) this.sendFullSync();
      return;
    }

    const strokeSet = new Set(sel.strokeIds);
    const imageSet = new Set(sel.imageIds);
    const latexSet = new Set(sel.latexIds);
    const geoSet = new Set([...sel.geoIds, ...extraGeoIds]);

    if (
      strokeSet.size === 0 &&
      imageSet.size === 0 &&
      latexSet.size === 0 &&
      geoSet.size === 0
    ) {
      return;
    }

    const changed = this.commitPage(this.getPage().id, (page) => ({
      ...page,
      strokes:
        strokeSet.size > 0
          ? page.strokes.filter((s) => !strokeSet.has(s.id))
          : page.strokes,
      images:
        imageSet.size > 0
          ? page.images.filter((i) => !imageSet.has(i.id))
          : page.images,
      latexNodes:
        latexSet.size > 0
          ? page.latexNodes.filter((n) => !latexSet.has(n.id))
          : page.latexNodes,
      geometryObjects:
        geoSet.size > 0
          ? page.geometryObjects.filter((g) => !geoSet.has(g.id))
          : page.geometryObjects,
    }));

    this.clearSelection();
    if (changed) {
      this.sendFullSync();
    }
  };

  public explodeSolid3D = (solidId: string): boolean => {
    if (this.role !== 'teacher' || this.disposed) return false;
    const page = this.getPage();
    const target = page.geometryObjects.find(
      (g): g is Extract<GeometryObjectItem, { kind: 'solid-3d' }> =>
        g.id === solidId && g.kind === 'solid-3d',
    );
    if (!target) return false;
    const exploded = explodeSolid3DTo2D(target);
    if (exploded.length === 0) return false;

    const changed = this.commitPage(page.id, (p) => ({
      ...p,
      geometryObjects: [
        ...p.geometryObjects.filter((g) => g.id !== solidId),
        ...exploded,
      ],
    }));
    this.clearSelection();
    if (changed) this.sendFullSync();
    return changed;
  };

  // ---------------------------------------------------------------------------
  // Atomic Gesture-Level Edit Transactions (1 drag = 1 Undo entry + 60fps TV sync)
  // ---------------------------------------------------------------------------

  private scheduleEditSync(): void {
    if (this.role !== 'teacher' || this.disposed) return;
    if (this.editSyncTimer !== null) {
      this.editSyncPending = true;
      return;
    }
    this.sendFullSync();
    this.editSyncPending = false;
    this.editSyncTimer = window.setTimeout(() => {
      this.editSyncTimer = null;
      if (this.editSyncPending && !this.disposed) {
        this.editSyncPending = false;
        this.sendFullSync();
      }
    }, 16);
  }

  public beginEdit = (pageId: string = this.getPage().id): string => {
    const editId = crypto.randomUUID();
    const page = this.latestDocument.pages.find((p) => p.id === pageId) ?? this.getPage();
    this.activeEditTx = {
      editId,
      pageId: page.id,
      originPage: structuredClone(page),
      dirty: false,
    };
    return editId;
  };

  public previewEdit = (editId: string, patch: BoardEditPatch): void => {
    const tx = this.activeEditTx;
    if (!tx || tx.editId !== editId || this.disposed) {
      return;
    }
    const idx = this.latestDocument.pages.findIndex((p) => p.id === tx.pageId);
    if (idx < 0) return;
    const current = this.latestDocument.pages[idx]!;
    const nextPage: BoardPage = {
      ...current,
      strokes: patch.strokes ? structuredClone(patch.strokes) : current.strokes,
      images: patch.images ? structuredClone(patch.images) : current.images,
      geometryObjects: patch.geometryObjects
        ? structuredClone(patch.geometryObjects)
        : current.geometryObjects,
      latexNodes: patch.latexNodes
        ? structuredClone(patch.latexNodes)
        : current.latexNodes,
    };
    tx.dirty = true;
    this.replacePage(idx, nextPage);
    this.scheduleEditSync();
  };

  public commitEdit = (editId: string, finalPatch?: BoardEditPatch): void => {
    const tx = this.activeEditTx;
    if (!tx || tx.editId !== editId) {
      return;
    }
    this.activeEditTx = null;
    if (this.editSyncTimer !== null) {
      window.clearTimeout(this.editSyncTimer);
      this.editSyncTimer = null;
      this.editSyncPending = false;
    }
    if (this.disposed) return;

    const idx = this.latestDocument.pages.findIndex((p) => p.id === tx.pageId);
    if (idx < 0) return;

    if (finalPatch) {
      const current = this.latestDocument.pages[idx]!;
      const nextPage: BoardPage = {
        ...current,
        strokes: finalPatch.strokes
          ? structuredClone(finalPatch.strokes)
          : current.strokes,
        images: finalPatch.images
          ? structuredClone(finalPatch.images)
          : current.images,
        geometryObjects: finalPatch.geometryObjects
          ? structuredClone(finalPatch.geometryObjects)
          : current.geometryObjects,
        latexNodes: finalPatch.latexNodes
          ? structuredClone(finalPatch.latexNodes)
          : current.latexNodes,
      };
      tx.dirty = true;
      this.replacePage(idx, nextPage);
    }

    if (tx.dirty) {
      const history = this.getHistory(tx.pageId);
      pushHistory(history.undo, tx.originPage);
      history.redo.length = 0;
      if (!this.snapshot.isDirty) {
        this.publish({ isDirty: true });
      }
      this.sendFullSync();
    }
  };

  public cancelEdit = (editId: string): void => {
    const tx = this.activeEditTx;
    if (!tx || tx.editId !== editId) {
      return;
    }
    this.activeEditTx = null;
    if (this.editSyncTimer !== null) {
      window.clearTimeout(this.editSyncTimer);
      this.editSyncTimer = null;
      this.editSyncPending = false;
    }
    if (this.disposed || !tx.dirty) return;

    const idx = this.latestDocument.pages.findIndex((p) => p.id === tx.pageId);
    if (idx < 0) return;
    this.replacePage(idx, tx.originPage);
    this.sendFullSync();
  };

  // ---------------------------------------------------------------------------
  // Document File & PDF Page Operations (Phase 3)
  // ---------------------------------------------------------------------------

  public appendPages = (
    newPages: BoardPage[],
    replaceIfBlank = true
  ): void => {
    if (this.role !== 'teacher' || this.disposed || newPages.length === 0) {
      return;
    }

    const current = this.latestDocument;
    const onlyPage = current.pages.length === 1 ? current.pages[0] : null;
    const isBlankSinglePage =
      onlyPage !== null &&
      onlyPage.strokes.length === 0 &&
      onlyPage.images.length === 0 &&
      onlyPage.geometryObjects.length === 0 &&
      onlyPage.latexNodes.length === 0;

    const cloned = structuredClone(newPages);
    if (replaceIfBlank && isBlankSinglePage) {
      this.histories.clear();
      this.commitDocument({
        pages: cloned,
        activePageIndex: 0,
      });
    } else {
      const nextActiveIndex = current.pages.length;
      this.commitDocument({
        pages: [...current.pages, ...cloned],
        activePageIndex: nextActiveIndex,
      });
    }

    this.sendFullSync();
  };

  public loadDocument = (
    document: BoardDocument,
    filePath: string | null,
    instruments?: MathInstrumentsState
  ): void => {
    if (this.role !== 'teacher' || this.disposed || document.pages.length === 0) {
      return;
    }

    this.histories.clear();
    this.pageViewports.clear();
    this.latexDragUndoSnapshot = null;

    const nextDoc: BoardDocument = {
      ...structuredClone(document),
      activePageIndex: Math.max(
        0,
        Math.min(document.pages.length - 1, document.activePageIndex)
      ),
      version: this.latestDocument.version + 1,
    };

    const nextToolSettings: ToolSettings = {
      ...this.snapshot.toolSettings,
      locusAnimating: false,
      locusClearEpoch: this.snapshot.toolSettings.locusClearEpoch + 1,
    };

    const nextInstruments = instruments
      ? structuredClone(instruments)
      : structuredClone(DEFAULT_INSTRUMENTS);

    this.latestDocument = nextDoc;
    this.publish({
      document: nextDoc,
      toolSettings: nextToolSettings,
      instruments: nextInstruments,
      selectedImageId: null,
      selectedLatexId: null,
      currentFilePath: filePath,
      isDirty: false,
      liveStrokes: createLiveStrokes(),
    });

    this.sendFullSync();
  };

  public resetDocument = (): void => {
    this.loadDocument(createDocument(), null, structuredClone(DEFAULT_INSTRUMENTS));
  };

  public markSaved = (filePath: string): void => {
    if (this.disposed) {
      return;
    }
    this.publish({
      currentFilePath: filePath,
      isDirty: false,
    });
  };

  // ---------------------------------------------------------------------------
  // Live telemetry
  // ---------------------------------------------------------------------------

  public setLiveStroke = (
    stroke: StrokeItem | null
  ): void => {
    if (this.isStudentFrozen() || this.disposed) {
      return;
    }

    const previous = this.liveStrokesState[this.role];

    const pageId =
      stroke === null && previous
        ? previous.pageId
        : this.getPage().id;

    const copiedStroke = stroke
      ? {
          ...stroke,
          points: stroke.points.slice(),
        }
      : null;

    this.liveStrokesState = {
      ...this.liveStrokesState,
      [this.role]: copiedStroke
        ? {
            pageId,
            stroke: copiedStroke,
          }
        : null,
    };
    this.emitLiveStrokes();

    if (!this.api) {
      return;
    }

    const sendNow = (msg: { pageId: string; stroke: StrokeItem | null }): void => {
      this.lastLiveStrokeIpcAt = performance.now();
      this.api?.sendSync({
        type: 'LIVE_STROKE',
        source: this.role,
        pageId: msg.pageId,
        stroke: msg.stroke,
      });
    };

    if (copiedStroke === null) {
      if (this.liveStrokeIpcTimer !== null) {
        window.clearTimeout(this.liveStrokeIpcTimer);
        this.liveStrokeIpcTimer = null;
      }
      this.pendingLiveStrokeMsg = null;
      sendNow({ pageId, stroke: null });
      return;
    }

    const elapsed = performance.now() - this.lastLiveStrokeIpcAt;
    if (elapsed >= 20) {
      if (this.liveStrokeIpcTimer !== null) {
        window.clearTimeout(this.liveStrokeIpcTimer);
        this.liveStrokeIpcTimer = null;
      }
      this.pendingLiveStrokeMsg = null;
      sendNow({ pageId, stroke: copiedStroke });
    } else {
      this.pendingLiveStrokeMsg = { pageId, stroke: copiedStroke };
      if (this.liveStrokeIpcTimer === null) {
        this.liveStrokeIpcTimer = window.setTimeout(() => {
          this.liveStrokeIpcTimer = null;
          const pending = this.pendingLiveStrokeMsg;
          this.pendingLiveStrokeMsg = null;
          if (pending && !this.disposed) {
            sendNow(pending);
          }
        }, 20 - elapsed);
      }
    }
  };

  public broadcastCursor = (
    cursor: LiveCursorState
  ): void => {
    if (this.isStudentFrozen() || this.disposed) {
      return;
    }

    this.api?.sendSync({
      type: 'CURSOR',
      cursor: {
        ...cursor,
        source: this.role,
      },
    });
  };

  // ---------------------------------------------------------------------------
  // Canonical and optimistic actions
  // ---------------------------------------------------------------------------

  private sendActionDelta(action: BoardAction): void {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }
    switch (action.type) {
      case 'ACTION_ADD_STROKE':
        this.api?.sendSync({
          type: 'SYNC_ADD_STROKE',
          pageId: action.pageId,
          stroke: action.stroke,
        });
        return;
      case 'ACTION_REMOVE_STROKES':
        this.api?.sendSync({
          type: 'SYNC_REMOVE_STROKES',
          pageId: action.pageId,
          strokeIds: action.strokeIds,
        });
        return;
      case 'ACTION_UPDATE_TOOL':
        this.api?.sendSync({
          type: 'SYNC_TOOL_SETTINGS',
          toolSettings: this.snapshot.toolSettings,
        });
        return;
      case 'ACTION_CLEAR_PAGE':
        this.api?.sendSync({
          type: 'SYNC_CLEAR_PAGE',
          pageId: action.pageId,
        });
        return;
      default:
        this.sendFullSync();
    }
  }

  private dispatchAction(action: BoardAction): void {
    if (this.isStudentFrozen() || this.disposed) {
      return;
    }

    this.applyAction(action);

    if (this.role === 'teacher') {
      this.sendActionDelta(action);
    } else {
      this.api?.sendSync(action);
    }
  }

  private applyAction(action: BoardAction): void {
    switch (action.type) {
      case 'ACTION_ADD_GEOMETRY': {
        this.commitPage(action.pageId, (page) => ({
          ...page,
          geometryObjects: [
            ...page.geometryObjects,
            ...structuredClone(action.items),
          ],
        }));

        return;
      }

      case 'ACTION_SET_GEOMETRY': {
        this.commitPage(action.pageId, (page) => ({
          ...page,
          geometryObjects: structuredClone(action.items),
        }));

        return;
      }

      case 'ACTION_ADD_STROKE': {
        this.commitPage(action.pageId, (page) => {
          if (
            page.strokes.some(
              (stroke) => stroke.id === action.stroke.id
            )
          ) {
            return page;
          }

          return {
            ...page,
            strokes: [
              ...page.strokes,
              structuredClone(action.stroke),
            ],
          };
        });

        return;
      }

      case 'ACTION_REMOVE_STROKES': {
        const ids = new Set(action.strokeIds);

        this.commitPage(action.pageId, (page) => {
          const strokes = page.strokes.filter(
            (stroke) => !ids.has(stroke.id)
          );

          if (strokes.length === page.strokes.length) {
            return page;
          }

          return {
            ...page,
            strokes,
          };
        });

        return;
      }

      case 'ACTION_UPDATE_TOOL': {
        this.publish({
          toolSettings: {
            ...this.snapshot.toolSettings,
            ...action.patch,
          },
        });

        return;
      }

      case 'ACTION_UNDO': {
        this.applyUndo();
        return;
      }

      case 'ACTION_REDO': {
        this.applyRedo();
        return;
      }

      case 'ACTION_CLEAR_PAGE': {
        this.commitPage(action.pageId, (page) => {
          const isEmpty =
            page.strokes.length === 0 &&
            page.images.length === 0 &&
            page.geometryObjects.length === 0 &&
            page.latexNodes.length === 0;

          if (isEmpty) {
            return page;
          }

          return {
            ...page,
            strokes: [],
            images: [],
            geometryObjects: [],
            latexNodes: [],
          };
        });

        return;
      }

      case 'ACTION_SET_PAGE': {
        const { index } = action;

        if (
          !Number.isInteger(index) ||
          index < 0 ||
          index >= this.latestDocument.pages.length ||
          index === this.latestDocument.activePageIndex
        ) {
          return;
        }

        this.commitDocument({
          activePageIndex: index,
        });

        return;
      }

      case 'ACTION_ADD_PAGE': {
        const page = createPage(this.nextPageId());

        const pages = [
          ...this.latestDocument.pages,
          page,
        ];

        this.commitDocument({
          pages,
          activePageIndex: pages.length - 1,
        });

        return;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // IPC synchronization
  // ---------------------------------------------------------------------------

  private connectIpc(): void {
    if (!this.api) {
      return;
    }

    this.ipcUnsubscribers.push(
      this.api.onSync(this.handleSyncMessage),
      this.api.onTvStateChange(this.handleTvStateChange)
    );

    if (this.role === 'teacher') {
      this.ipcUnsubscribers.push(
        calculatorStore.subscribeMirror((mirror) => {
          if (!this.disposed) {
            this.api?.sendSync({ type: 'SYNC_CASIO_MIRROR', mirror });
          }
        }),
      );
    }

    const revision = this.tvStateRevision;

    void this.api.getTvState()
      .then((state) => {
        if (
          !this.disposed &&
          revision === this.tvStateRevision
        ) {
          this.applyTvState(state);
        }
      })
      .catch((error: unknown) => {
        console.error('Failed to retrieve TV state:', error);
      });

    if (this.role === 'student') {
      this.api.sendSync({
        type: 'REQUEST_FULL_SYNC',
      });
    }
  }

  public requestFullSync = (): void => {
    if (this.disposed) {
      return;
    }

    if (this.role === 'teacher') {
      this.sendFullSync();
    } else {
      this.api?.sendSync({
        type: 'REQUEST_FULL_SYNC',
      });
    }
  };

  private sendFullSync(): void {
    if (this.role !== 'teacher' || this.disposed) {
      return;
    }

    this.api?.sendSync({
      type: 'FULL_SYNC',
      payload: {
        document: this.latestDocument,
        toolSettings: this.snapshot.toolSettings,
        tvState: this.snapshot.tvState,
        instruments: this.snapshot.instruments,
        viewport: this.snapshot.viewport,
        casioMirror: calculatorStore.getMirror(),
      },
    });
  }

  /**
   * Discard provisional student history when an authoritative update
   * disagrees with the student's predicted page state.
   */
  private reconcileStudentHistory(
    document: BoardDocument
  ): void {
    for (const pageId of this.histories.keys()) {
      const optimistic = this.latestDocument.pages.find(
        (page) => page.id === pageId
      );

      const authoritative = document.pages.find(
        (page) => page.id === pageId
      );

      if (
        !optimistic ||
        !authoritative ||
        !samePage(optimistic, authoritative)
      ) {
        this.histories.delete(pageId);
      }
    }
  }

  private receiveFullSync(
    payload: BoardSnapshotPayload
  ): void {
    if (this.role !== 'student') {
      return;
    }

    const document = payload.document;

    if (
      document.pages.length === 0 ||
      !Number.isInteger(document.activePageIndex) ||
      document.activePageIndex < 0 ||
      document.activePageIndex >= document.pages.length
    ) {
      return;
    }

    this.reconcileStudentHistory(document);

    // A newly opened TV needs an initial document even if already frozen.
    const initializeDisplay = !this.hasReceivedFullSync;

    this.hasReceivedFullSync = true;
    this.tvStateRevision += 1;

    this.updateBoard(
      document,
      { ...payload.toolSettings },
      { ...payload.tvState },
      initializeDisplay
    );

    if (payload.instruments && !this.snapshot.tvState.frozen) {
      this.publish({ instruments: structuredClone(payload.instruments) });
    }

    if (payload.viewport && (!this.snapshot.tvState.frozen || initializeDisplay)) {
      this.publish({ viewport: { ...payload.viewport } });
    }

    if (payload.casioMirror && (!this.snapshot.tvState.frozen || initializeDisplay)) {
      calculatorStore.applyRemoteMirror(payload.casioMirror);
    }
  }

  private handleSyncMessage = (
    message: SyncMessage
  ): void => {
    if (this.disposed) {
      return;
    }

    switch (message.type) {
      case 'FULL_SYNC': {
        this.receiveFullSync(message.payload);
        return;
      }

      case 'SYNC_ADD_STROKE': {
        if (this.role !== 'student') {
          return;
        }
        this.applyAction({
          type: 'ACTION_ADD_STROKE',
          pageId: message.pageId,
          stroke: message.stroke,
        });
        return;
      }

      case 'SYNC_REMOVE_STROKES': {
        if (this.role !== 'student') {
          return;
        }
        this.applyAction({
          type: 'ACTION_REMOVE_STROKES',
          pageId: message.pageId,
          strokeIds: message.strokeIds,
        });
        return;
      }

      case 'SYNC_TOOL_SETTINGS': {
        if (
          this.role !== 'student' &&
          !(this.snapshot.tvState.mode === 'interactive' && !this.snapshot.tvState.frozen)
        ) {
          return;
        }
        this.publish({
          toolSettings: { ...message.toolSettings },
        });
        return;
      }

      case 'SYNC_CLEAR_PAGE': {
        if (this.role !== 'student') {
          return;
        }
        this.applyAction({
          type: 'ACTION_CLEAR_PAGE',
          pageId: message.pageId,
        });
        return;
      }

      case 'SYNC_SET_LATEX': {
        if (this.role !== 'student') {
          return;
        }
        const index = this.latestDocument.pages.findIndex(
          (p) => p.id === message.pageId
        );
        if (index < 0) {
          return;
        }
        const page = this.latestDocument.pages[index];
        this.replacePage(index, {
          ...page,
          latexNodes: structuredClone(message.latexNodes),
        });
        return;
      }

      case 'SYNC_PDF_GAP': {
        if (this.role !== 'student') {
          return;
        }
        const index = this.latestDocument.pages.findIndex(
          (p) => p.id === message.pageId
        );
        if (index < 0) {
          return;
        }
        const key = `${message.pageId}:${message.imageId}`;
        if (message.phase === 'cancel') {
          const savedOrigin = this.studentPdfGapOrigins.get(key);
          this.studentPdfGapOrigins.delete(key);
          if (savedOrigin) {
            this.replacePage(index, savedOrigin);
          }
          return;
        }

        const currentPage = this.latestDocument.pages[index];
        const basePage =
          this.studentPdfGapOrigins.get(key) ?? currentPage;
        if (message.phase === 'preview' && !this.studentPdfGapOrigins.has(key)) {
          this.studentPdfGapOrigins.set(key, currentPage);
        }
        if (message.phase === 'commit') {
          this.studentPdfGapOrigins.delete(key);
        }

        const targetImg = basePage.images.find((i) => i.id === message.imageId);
        if (!targetImg) {
          return;
        }
        const updatedImg = withUpdatedPdfGaps(targetImg, message.gaps);
        const hasShift =
          typeof message.shiftCutY === 'number' &&
          typeof message.shiftDeltaY === 'number' &&
          typeof message.columnMinX === 'number' &&
          typeof message.columnMaxX === 'number';
        const shifted = hasShift
          ? shiftPageAnnotationsForPdfGap(
              basePage,
              message.columnMinX!,
              message.columnMaxX!,
              message.shiftCutY!,
              message.shiftDeltaY!,
            )
          : {
              strokes: basePage.strokes,
              latexNodes: basePage.latexNodes,
              geometryObjects: basePage.geometryObjects,
            };

        this.replacePage(index, {
          ...basePage,
          images: basePage.images.map((i) =>
            i.id === message.imageId ? updatedImg : i,
          ),
          strokes: shifted.strokes,
          latexNodes: shifted.latexNodes,
          geometryObjects: shifted.geometryObjects,
        });
        return;
      }

      case 'SYNC_VIEWPORT': {
        if (this.snapshot.tvState.frozen) {
          return;
        }
        if (
          this.role !== 'student' &&
          this.snapshot.tvState.mode !== 'interactive'
        ) {
          return;
        }
        const pageId = this.getPage().id;
        this.pageViewports.set(pageId, { ...message.viewport });
        this.publish({ viewport: { ...message.viewport } });
        return;
      }

      case 'SYNC_STUDENT_TOOLBAR_RECT': {
        if (this.role === 'teacher') {
          this.studentUiRects = message.rect ? [message.rect] : [];
        }
        return;
      }

      case 'SYNC_STUDENT_UI_RECTS': {
        if (this.role === 'teacher') {
          this.studentUiRects = message.rects;
        }
        return;
      }

      case 'ACTION_CASIO_KEY': {
        if (
          this.role !== 'teacher' ||
          this.snapshot.tvState.mode !== 'interactive' ||
          !this.snapshot.tvState.studentMathEnabled ||
          this.snapshot.tvState.frozen
        ) {
          return;
        }
        if (
          message.model &&
          calculatorStore.getSnapshot().state.model !== message.model
        ) {
          calculatorStore.setModel(message.model);
        }
        calculatorStore.pressKey(message.keyId);
        // Ensure latest Casio mirror is always broadcast even if Teacher CasioPanel is unmounted!
        this.api?.sendSync({
          type: 'SYNC_CASIO_MIRROR',
          mirror: calculatorStore.getSnapshot().mirror,
        });
        return;
      }

      case 'SYNC_CASIO_MIRROR': {
        if (this.role !== 'student' || this.snapshot.tvState.frozen) {
          return;
        }
        calculatorStore.applyRemoteMirror(message.mirror);
        return;
      }

      case 'SYNC_TUTOR_VISUAL': {
        if (this.role !== 'student' || this.snapshot.tvState.frozen) {
          return;
        }
        tutorStore.applyRemoteVisualState(message.state);
        return;
      }

      case 'SYNC_GRAPH_PLAYBACK': {
        if (this.role !== 'student' || this.snapshot.tvState.frozen) {
          return;
        }
        graphPlaybackStore.applyRemotePlayback(message.state);
        return;
      }

      case 'REQUEST_FULL_SYNC': {
        this.sendFullSync();
        return;
      }

      case 'LIVE_STROKE': {
        if (
          message.source === this.role ||
          this.snapshot.tvState.frozen
        ) {
          return;
        }

        this.liveStrokesState = {
          ...this.liveStrokesState,
          [message.source]: message.stroke
            ? {
                pageId: message.pageId,
                stroke: message.stroke,
              }
            : null,
        };
        this.emitLiveStrokes();

        return;
      }

      case 'CURSOR': {
        if (
          message.cursor.source === this.role ||
          this.snapshot.tvState.frozen
        ) {
          return;
        }

        this.publish({
          remoteCursor: message.cursor.visible
            ? message.cursor
            : null,
        });

        return;
      }

      case 'INSTRUMENTS_SYNC': {
        if (
          message.source === this.role ||
          this.snapshot.tvState.frozen
        ) {
          return;
        }

        this.publish({
          instruments: structuredClone(message.instruments),
        });

        return;
      }

      case 'ACTION_ADD_STROKE':
      case 'ACTION_REMOVE_STROKES':
      case 'ACTION_ADD_GEOMETRY':
      case 'ACTION_SET_GEOMETRY':
      case 'ACTION_UPDATE_TOOL':
      case 'ACTION_UNDO':
      case 'ACTION_REDO':
      case 'ACTION_CLEAR_PAGE':
      case 'ACTION_SET_PAGE':
      case 'ACTION_ADD_PAGE': {
        if (this.role !== 'teacher') {
          return;
        }

        if (!this.snapshot.tvState.frozen) {
          this.applyAction(message);
          this.sendActionDelta(message);
        } else {
          this.sendFullSync();
        }

        return;
      }
    }
  };

  // ---------------------------------------------------------------------------
  // TV controls
  // ---------------------------------------------------------------------------

  private handleTvStateChange = (
    state: TvDisplayState
  ): void => {
    this.tvStateRevision += 1;
    this.applyTvState(state);
  };

  private applyTvState(state: TvDisplayState): void {
    if (
      this.disposed ||
      sameTvState(this.snapshot.tvState, state)
    ) {
      return;
    }

    // When Teacher revokes Student Math Tools (or freezes/exits F9), immediately reset
    // any active 2D/3D tool back to 'pen' so no stale geometry/3D session remains active!
    const nextToolSettings =
      !state.studentMathEnabled &&
      (this.snapshot.toolSettings.activeToolId === 'geometry' ||
        this.snapshot.toolSettings.activeToolId === 'solid3d')
        ? { ...this.snapshot.toolSettings, activeToolId: 'pen' }
        : this.snapshot.toolSettings;

    // Unfreezing immediately reveals the latest working document.
    this.updateBoard(
      this.latestDocument,
      nextToolSettings,
      { ...state }
    );

    if (this.role === 'teacher') {
      this.sendFullSync();
    }
  }

  private async runTvCommand(
    command: (
      api: GaussBoardElectronAPI
    ) => Promise<TvDisplayState>,
    localPatch?: Partial<TvDisplayState>
  ): Promise<TvDisplayState> {
    if (this.disposed) {
      return this.snapshot.tvState;
    }

    if (!this.api) {
      if (localPatch) {
        this.applyTvState({
          ...this.snapshot.tvState,
          ...localPatch,
        });
      }

      return this.snapshot.tvState;
    }

    const revision = this.tvStateRevision;
    const state = await command(this.api);

    // A newer IPC event may already have delivered the updated state.
    if (
      !this.disposed &&
      revision === this.tvStateRevision
    ) {
      this.applyTvState(state);
    }

    return this.snapshot.tvState;
  }

  public openTvWindow = (): Promise<TvDisplayState> => {
    return this.runTvCommand(
      (api) => api.openTvWindow()
    );
  };

  public closeTvWindow = (): Promise<TvDisplayState> => {
    return this.runTvCommand(
      (api) => api.closeTvWindow()
    );
  };

  public setTvMode = (
    mode: TvMode
  ): Promise<TvDisplayState> => {
    return this.runTvCommand(
      (api) => api.setTvMode(mode),
      { mode }
    );
  };

  public toggleTvMode = (): Promise<TvDisplayState> => {
    const mode: TvMode =
      this.snapshot.tvState.mode === 'clean'
        ? 'interactive'
        : 'clean';

    return this.runTvCommand(
      (api) => api.toggleTvMode(),
      { mode }
    );
  };

  public toggleTvFreeze = (): Promise<TvDisplayState> => {
    return this.runTvCommand(
      (api) => api.toggleTvFreeze(),
      { frozen: !this.snapshot.tvState.frozen }
    );
  };

  // ---------------------------------------------------------------------------
  // Plugin contract
  // ---------------------------------------------------------------------------

  public getPluginContext = (): BoardPluginContext => {
    return {
      role: this.role,

      getPage: this.getPage,
      getToolSettings: this.getToolSettings,
      getInstruments: this.getInstruments,
      updateToolSettings: this.updateToolSettings,
      updateInstruments: this.updateInstruments,

      addStroke: this.addStroke,
      removeStrokes: this.removeStrokes,

      addImage: this.addImage,
      updateImage: this.updateImage,
      removeImage: this.removeImage,

      addGeometryObjects: this.addGeometryObjects,
      updateGeometryObject: this.updateGeometryObject,
      removeGeometryObjects: this.removeGeometryObjects,

      addLatexNode: this.addLatexNode,
      updateLatexNode: this.updateLatexNode,
      removeLatexNode: this.removeLatexNode,

      getSelectedImageId: this.getSelectedImageId,
      setSelectedImageId: this.setSelectedImageId,
      getSelectedLatexId: this.getSelectedLatexId,
      setSelectedLatexId: this.setSelectedLatexId,
      getSelectedGeoId: this.getSelectedGeoId,
      setSelectedGeoId: this.setSelectedGeoId,
      getSelection: this.getSelection,
      setSelection: this.setSelection,

      beginEdit: this.beginEdit,
      previewEdit: this.previewEdit,
      commitEdit: this.commitEdit,
      cancelEdit: this.cancelEdit,
      getViewport: this.getViewport,

      setLiveStroke: this.setLiveStroke,
      broadcastCursor: this.broadcastCursor,
      requestRender: this.requestRender,
    };
  };

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  public dispose = (): void => {
    if (this.disposed) {
      return;
    }

    this.disposed = true;

    for (const unsubscribe of this.ipcUnsubscribers) {
      unsubscribe();
    }

    this.ipcUnsubscribers.length = 0;
    this.listeners.clear();
    this.histories.clear();
  };
}

export const boardStore = new BoardStore();