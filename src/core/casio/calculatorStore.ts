import type {
  CalculatorModel,
  CalculatorState,
  CasioMirrorState,
  LcdFrame,
} from './types';
import {
  clearKeyTrail,
  createInitialCalculatorState,
  getActiveScreenLatex,
  pressCalculatorKey,
  switchCalculatorModel,
} from './calculatorEngine';
import { packLcdBase64, renderCalculatorLcd } from './lcdRenderer';

// =============================================================================
// Reactive Casio Store (Teacher authoritative + 60fps TV & 1080p Recorder Sync)
// =============================================================================

export interface CasioStoreSnapshot {
  visible: boolean;
  showOnTv: boolean;
  showTrail: boolean;
  pinned: boolean;
  x: number;
  y: number;
  scale: number;
  state: CalculatorState;
  lcdFrame: LcdFrame;
  mirror: CasioMirrorState;
}

type Listener = () => void;
type MirrorSyncCallback = (mirror: CasioMirrorState) => void;

function buildMirror(
  visible: boolean,
  showOnTv: boolean,
  showTrail: boolean,
  x: number,
  y: number,
  scale: number,
  state: CalculatorState,
  lcdFrame: LcdFrame,
): CasioMirrorState {
  return {
    visible,
    showOnTv,
    model: state.model,
    revision: state.revision,
    lcdBase64: packLcdBase64(lcdFrame),
    bitsPerPixel: lcdFrame.bitsPerPixel,
    pressedKeyId: state.lastPressedKeyId,
    pressedAt: state.lastPressedAt,
    showTrail,
    trail: state.keyTrail.slice(-10),
    x,
    y,
    scale,
  };
}

class CalculatorStore {
  private listeners = new Set<Listener>();
  private syncListeners = new Set<MirrorSyncCallback>();
  private snapshot: CasioStoreSnapshot;

  constructor() {
    const initial = createInitialCalculatorState('fx580vnx');
    const lcdFrame = renderCalculatorLcd(initial, true);
    const visible = false;
    const showOnTv = true;
    const showTrail = true;
    const x = 1520;
    const y = 110;
    const scale = 1;
    this.snapshot = {
      visible,
      showOnTv,
      showTrail,
      pinned: true,
      x,
      y,
      scale,
      state: initial,
      lcdFrame,
      mirror: buildMirror(visible, showOnTv, showTrail, x, y, scale, initial, lcdFrame),
    };
  }

  public subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public subscribeMirror = (cb: MirrorSyncCallback): (() => void) => {
    this.syncListeners.add(cb);
    return () => {
      this.syncListeners.delete(cb);
    };
  };

  public getSnapshot = (): CasioStoreSnapshot => this.snapshot;

  public getMirror = (): CasioMirrorState => this.snapshot.mirror;

  private commit(patch: Partial<CasioStoreSnapshot>, nextCalcState?: CalculatorState): void {
    const state = nextCalcState ?? this.snapshot.state;
    const visible = patch.visible ?? this.snapshot.visible;
    const showOnTv = patch.showOnTv ?? this.snapshot.showOnTv;
    const showTrail = patch.showTrail ?? this.snapshot.showTrail;
    const pinned = patch.pinned ?? this.snapshot.pinned;
    const x = patch.x ?? this.snapshot.x;
    const y = patch.y ?? this.snapshot.y;
    const scale = patch.scale ?? this.snapshot.scale;
    const lcdFrame = nextCalcState ? renderCalculatorLcd(state, true) : this.snapshot.lcdFrame;
    const mirror = buildMirror(visible, showOnTv, showTrail, x, y, scale, state, lcdFrame);

    this.snapshot = {
      visible,
      showOnTv,
      showTrail,
      pinned,
      x,
      y,
      scale,
      state,
      lcdFrame,
      mirror,
    };

    for (const l of this.listeners) l();
    for (const cb of this.syncListeners) cb(mirror);
  }

  public setVisible = (visible: boolean): void => {
    if (visible === this.snapshot.visible) return;
    this.commit({ visible });
  };

  public toggleVisible = (): void => {
    this.commit({ visible: !this.snapshot.visible });
  };

  public setShowOnTv = (showOnTv: boolean): void => {
    this.commit({ showOnTv });
  };

  public setShowTrail = (showTrail: boolean): void => {
    this.commit({ showTrail });
  };

  public setPinned = (pinned: boolean): void => {
    this.commit({ pinned });
  };

  public setPlacement = (x: number, y: number): void => {
    this.commit({ x: Math.round(x), y: Math.round(y) });
  };

  public setScale = (scale: number): void => {
    const clamped = Math.max(0.75, Math.min(1.45, Math.round(scale * 20) / 20));
    this.commit({ scale: clamped });
  };

  public setModel = (model: CalculatorModel): void => {
    const next = switchCalculatorModel(this.snapshot.state, model);
    this.commit({}, next);
  };

  public pressKey = (keyId: string): void => {
    const next = pressCalculatorKey(this.snapshot.state, keyId);
    this.commit({}, next);
  };

  public clearTrail = (): void => {
    const next = clearKeyTrail(this.snapshot.state);
    this.commit({}, next);
  };

  public getActiveLatex = (): string | null => {
    return getActiveScreenLatex(this.snapshot.state);
  };

  /** Applies mirror state received over Electron IPC on the Student TV window. */
  public applyRemoteMirror = (mirror: CasioMirrorState): void => {
    this.snapshot = {
      ...this.snapshot,
      visible: mirror.visible,
      showOnTv: mirror.showOnTv,
      showTrail: mirror.showTrail,
      x: mirror.x,
      y: mirror.y,
      scale: mirror.scale,
      mirror,
    };
    for (const l of this.listeners) l();
  };
}

export const calculatorStore = new CalculatorStore();
