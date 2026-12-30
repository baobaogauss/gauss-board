import { useSyncExternalStore } from 'react';
import type { GraphPlaybackState } from './types';

// =============================================================================
// Ephemeral 60fps Pedagogical Graph Playback Store
// Completely decoupled from BoardDocument -> ZERO Undo entries, ZERO FULL_SYNC,
// ZERO static canvas rebuilds during smooth 60fps animations & scrubbing!
// =============================================================================

type Listener = () => void;

class GraphPlaybackStore {
  private map = new Map<string, GraphPlaybackState>();
  private snapshotVersion = 0;
  private cachedSnapshot: ReadonlyMap<string, GraphPlaybackState> = new Map();
  private listeners = new Set<Listener>();
  private seq = 1;
  private lastBroadcastMs = 0;
  private pendingBroadcastTimer: number | null = null;
  private pendingBroadcastState: GraphPlaybackState | null | undefined = undefined;

  public subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  public getVersion = (): number => this.snapshotVersion;

  public getSnapshot = (): ReadonlyMap<string, GraphPlaybackState> => this.cachedSnapshot;

  public get(graphId: string): GraphPlaybackState | null {
    return this.map.get(graphId) ?? null;
  }

  public hasAnyPlaying(): boolean {
    for (const pb of this.map.values()) {
      if (pb.playing && pb.rate !== 0) return true;
    }
    return false;
  }

  /** Compute exact interpolated value at `nowMs` without mutating state */
  public evaluateValue(pb: GraphPlaybackState, nowMs = Date.now()): number {
    const lo = Math.min(pb.minVal, pb.maxVal);
    const hi = Math.max(pb.minVal, pb.maxVal);
    const span = hi - lo;
    if (!pb.playing || pb.rate === 0 || span <= 1e-9) {
      return Math.max(lo, Math.min(hi, pb.value));
    }
    const elapsedSec = Math.max(0, (nowMs - pb.anchorMs) / 1000);
    const raw = pb.value + pb.rate * elapsedSec;

    if (pb.loop === 'none') {
      return Math.max(lo, Math.min(hi, raw));
    }
    if (pb.loop === 'wrap') {
      const mod = (((raw - lo) % span) + span) % span;
      return lo + mod;
    }
    // bounce (triangle wave)
    const period = span * 2;
    const m = (((raw - lo) % period) + period) % period;
    return m <= span ? lo + m : hi - (m - span);
  }

  private emit(): void {
    this.snapshotVersion += 1;
    this.cachedSnapshot = new Map(this.map);
    for (const fn of this.listeners) fn();
  }

  private sendToTv(state: GraphPlaybackState | null, immediate: boolean): void {
    const api = typeof window !== 'undefined' ? window.gaussBoard : undefined;
    if (!api || api.getRole() !== 'teacher') return;

    const now = Date.now();
    if (immediate || now - this.lastBroadcastMs >= 65) {
      if (this.pendingBroadcastTimer !== null) {
        window.clearTimeout(this.pendingBroadcastTimer);
        this.pendingBroadcastTimer = null;
      }
      this.pendingBroadcastState = undefined;
      this.lastBroadcastMs = now;
      api.sendSync({ type: 'SYNC_GRAPH_PLAYBACK', state });
      return;
    }

    // Coalesce high-frequency scrub updates to ~15Hz
    this.pendingBroadcastState = state;
    if (this.pendingBroadcastTimer === null) {
      this.pendingBroadcastTimer = window.setTimeout(() => {
        this.pendingBroadcastTimer = null;
        if (this.pendingBroadcastState !== undefined) {
          const payload = this.pendingBroadcastState;
          this.pendingBroadcastState = undefined;
          this.lastBroadcastMs = Date.now();
          api.sendSync({ type: 'SYNC_GRAPH_PLAYBACK', state: payload });
        }
      }, 65);
    }
  }

  public setState(
    next: Omit<GraphPlaybackState, 'sequence' | 'anchorMs'> & { anchorMs?: number },
    options?: { immediateSync?: boolean },
  ): GraphPlaybackState {
    const committed: GraphPlaybackState = {
      ...next,
      sequence: ++this.seq,
      anchorMs: next.anchorMs ?? Date.now(),
    };
    this.map.set(committed.graphId, committed);
    this.emit();
    this.sendToTv(committed, Boolean(options?.immediateSync));
    return committed;
  }

  public pause(graphId: string, nowMs = Date.now()): void {
    const cur = this.map.get(graphId);
    if (!cur) return;
    const exactVal = this.evaluateValue(cur, nowMs);
    this.setState(
      {
        ...cur,
        value: exactVal,
        playing: false,
      },
      { immediateSync: true },
    );
  }

  public togglePlay(graphId: string, defaultRate: number, nowMs = Date.now()): void {
    const cur = this.map.get(graphId);
    if (!cur) return;
    if (cur.playing) {
      this.pause(graphId, nowMs);
      return;
    }
    const exactVal = this.evaluateValue(cur, nowMs);
    // If already at the end of a non-looping animation, restart cleanly from minVal
    const restart =
      cur.loop === 'none' && exactVal >= cur.maxVal - 1e-4;
    this.setState(
      {
        ...cur,
        value: restart ? cur.minVal : exactVal,
        rate: cur.rate !== 0 ? cur.rate : defaultRate,
        playing: true,
        anchorMs: nowMs,
      },
      { immediateSync: true },
    );
  }

  public clear(graphId: string): void {
    if (!this.map.has(graphId)) return;
    const prev = this.map.get(graphId)!;
    this.map.delete(graphId);
    this.emit();
    // Notify TV with paused empty state or null
    this.sendToTv(
      {
        ...prev,
        playing: false,
        rate: 0,
        sequence: ++this.seq,
        anchorMs: Date.now(),
      },
      true,
    );
  }

  public applyRemotePlayback(state: GraphPlaybackState | null): void {
    if (!state) {
      if (this.map.size > 0) {
        this.map.clear();
        this.emit();
      }
      return;
    }
    const cur = this.map.get(state.graphId);
    if (cur && state.sequence < cur.sequence) {
      return; // Reject stale out-of-order IPC packets
    }
    this.map.set(state.graphId, state);
    this.emit();
  }

  public rebroadcastAllToTv(): void {
    for (const pb of this.map.values()) {
      this.sendToTv(pb, true);
    }
  }
}

export const graphPlaybackStore = new GraphPlaybackStore();

export function useGraphPlayback(graphId: string | null): GraphPlaybackState | null {
  const map = useSyncExternalStore(
    graphPlaybackStore.subscribe,
    graphPlaybackStore.getSnapshot,
    graphPlaybackStore.getSnapshot,
  );
  return graphId ? map.get(graphId) ?? null : null;
}
