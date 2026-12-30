import {
  OneEuroFilter2D,
  PressureSmoother,
  polishCompletedStroke,
  tryRecognizeHoldShape,
} from '../core/inkEngine';
import { snapPointToInstruments } from './mathInstruments';
import { tr } from '../core/i18n';
import type {
  BoardPluginContext,
  BoardPointerEvent,
  BoardToolPlugin,
  InkPoint,
  PenStyle,
  StrokeItem,
  WindowRole,
} from '../core/types';

const HOLD_DURATION_MS = 450;
const HOLD_DISTANCE_PX = 10;

interface InkSession {
  pageId: string;
  stroke: StrokeItem;
  /** True zero-lag hardware points (with smoothed pressure) for zero-phase post-stroke polishing on pointerup */
  rawPoints: InkPoint[];
  penStyle: PenStyle;
  filter: OneEuroFilter2D;
  pressureSmoother: PressureSmoother;
  context: BoardPluginContext;
  holdEnabled: boolean;
  holdAnchor: InkPoint;
  lastPointer: BoardPointerEvent;
  holdTimer: ReturnType<typeof setTimeout> | null;
  snappedStart: { x: number; y: number } | null;
}

const sessions = new Map<WindowRole, InkSession>();

function clearHoldTimer(session: InkSession): void {
  if (session.holdTimer !== null) {
    clearTimeout(session.holdTimer);
    session.holdTimer = null;
  }
}

function appendSamples(
  session: InkSession,
  samples: readonly BoardPointerEvent[],
): void {
  if (samples.length === 0) {
    return;
  }

  const nextPoints = session.stroke.points.slice();
  const nextRawPoints = session.rawPoints;

  for (const sample of samples) {
    const filtered = session.filter.filter(sample.x, sample.y, sample.t);
    const smoothedPressure = session.pressureSmoother.filter(
      sample.pressure,
      sample.t,
    );

    nextPoints.push({
      x: filtered.x,
      y: filtered.y,
      pressure: smoothedPressure,
      t: sample.t,
    });

    nextRawPoints.push({
      x: sample.x,
      y: sample.y,
      pressure: smoothedPressure,
      t: sample.t,
    });
  }

  session.stroke = {
    ...session.stroke,
    points: nextPoints,
  };

  session.lastPointer = samples[samples.length - 1];
}

function scheduleHoldRecognition(session: InkSession): void {
  clearHoldTimer(session);

  if (!session.holdEnabled || session.stroke.shape) {
    return;
  }

  session.holdTimer = setTimeout(() => {
    session.holdTimer = null;

    const ctx = session.context;

    if (
      sessions.get(ctx.role) !== session ||
      ctx.getPage().id !== session.pageId
    ) {
      return;
    }

    const shape = tryRecognizeHoldShape(session.stroke.points);

    if (!shape) {
      return;
    }

    session.stroke = {
      ...session.stroke,
      kind: shape.type === 'line' ? 'shape-line' : 'shape-circle',
      shape,
    };

    ctx.setLiveStroke(session.stroke);
    ctx.requestRender();
  }, HOLD_DURATION_MS);
}

function cancelSession(ctx: BoardPluginContext): void {
  const session = sessions.get(ctx.role);

  if (!session) {
    return;
  }

  clearHoldTimer(session);
  sessions.delete(ctx.role);
  ctx.setLiveStroke(null);
}

export const inkPlugin: BoardToolPlugin = {
  id: 'pen',
  get label(): string {
    return tr('Bút viết', 'Pen');
  },
  group: 'draw',
  shortcut: 'P',
  availableOnStudentTV: true,
  cursorStyle: 'default',

  onPointerDown(event, ctx): void {
    cancelSession(ctx);

    const settings = ctx.getToolSettings();
    const penStyle: PenStyle = settings.penStyle ?? 'ballpoint';
    const filter = new OneEuroFilter2D(settings.smoothing);
    const pressureSmoother = new PressureSmoother(event.pressure);
    const snap = settings.snapToInstruments
      ? snapPointToInstruments(event.x, event.y, ctx.getInstruments())
      : { x: event.x, y: event.y, snapped: false };
    const filtered = snap.snapped
      ? { x: snap.x, y: snap.y }
      : filter.filter(event.x, event.y, event.t);
    const initialPressure = pressureSmoother.filter(event.pressure, event.t);

    const firstPoint: InkPoint = {
      x: filtered.x,
      y: filtered.y,
      pressure: initialPressure,
      t: event.t,
    };

    const stroke: StrokeItem = {
      id: crypto.randomUUID(),
      kind: snap.snapped ? 'shape-line' : 'calligraphy',
      penStyle,
      color: settings.penColor,
      size: settings.penSize,
      opacity: 1,
      smoothing: settings.smoothing,
      ...(settings.penDashed ? { dashed: true } : {}),
      points: [firstPoint],
      ...(snap.snapped
        ? {
            shape: {
              type: 'line',
              x1: filtered.x,
              y1: filtered.y,
              x2: filtered.x,
              y2: filtered.y,
            },
          }
        : {}),
    };

    const firstRawPoint: InkPoint = {
      x: snap.snapped ? filtered.x : event.x,
      y: snap.snapped ? filtered.y : event.y,
      pressure: initialPressure,
      t: event.t,
    };

    const session: InkSession = {
      pageId: ctx.getPage().id,
      stroke,
      rawPoints: [firstRawPoint],
      penStyle,
      filter,
      pressureSmoother,
      context: ctx,
      holdEnabled: !snap.snapped && settings.holdToShape,
      holdAnchor: {
        x: event.x,
        y: event.y,
        pressure: initialPressure,
        t: event.t,
      },
      lastPointer: event,
      holdTimer: null,
      snappedStart: snap.snapped ? { x: filtered.x, y: filtered.y } : null,
    };

    sessions.set(ctx.role, session);

    ctx.setLiveStroke(stroke);
    scheduleHoldRecognition(session);
  },

  onPointerMove(event, ctx): void {
    const session = sessions.get(ctx.role);

    if (!session) {
      return;
    }

    if (ctx.getPage().id !== session.pageId) {
      cancelSession(ctx);
      return;
    }

    session.context = ctx;

    if (session.snappedStart) {
      const snap = snapPointToInstruments(
        event.x,
        event.y,
        ctx.getInstruments(),
        120,
      );
      const endX = snap.snapped ? snap.x : event.x;
      const endY = snap.snapped ? snap.y : event.y;
      session.stroke = {
        ...session.stroke,
        kind: 'shape-line',
        points: [
          session.stroke.points[0],
          { x: endX, y: endY, pressure: event.pressure, t: event.t },
        ],
        shape: {
          type: 'line',
          x1: session.snappedStart.x,
          y1: session.snappedStart.y,
          x2: endX,
          y2: endY,
        },
      };
      ctx.setLiveStroke(session.stroke);
      return;
    }

    // Preserve the fitted shape until the pen is lifted.
    if (session.stroke.shape) {
      return;
    }

    const samples =
      event.coalesced && event.coalesced.length > 0
        ? event.coalesced
        : [event];

    appendSamples(session, samples);

    if (session.holdEnabled) {
      const latest = samples[samples.length - 1];
      const distance = Math.hypot(
        latest.x - session.holdAnchor.x,
        latest.y - session.holdAnchor.y,
      );

      if (distance >= HOLD_DISTANCE_PX) {
        session.holdAnchor = {
          x: latest.x,
          y: latest.y,
          pressure: latest.pressure,
          t: latest.t,
        };

        scheduleHoldRecognition(session);
      } else if (session.holdTimer === null) {
        scheduleHoldRecognition(session);
      }
    }

    ctx.setLiveStroke(session.stroke);
  },

  onPointerUp(event, ctx): void {
    const session = sessions.get(ctx.role);

    if (!session) {
      return;
    }

    clearHoldTimer(session);
    sessions.delete(ctx.role);

    if (ctx.getPage().id !== session.pageId) {
      ctx.setLiveStroke(null);
      return;
    }

    if (
      !session.stroke.shape &&
      (event.x !== session.lastPointer.x || event.y !== session.lastPointer.y)
    ) {
      appendSamples(session, [event]);
    }

    const finalStroke: StrokeItem =
      !session.stroke.shape && session.rawPoints.length >= 3
        ? {
            ...session.stroke,
            points: polishCompletedStroke(
              session.rawPoints,
              session.stroke.smoothing,
              session.stroke.size,
            ),
          }
        : session.stroke;

    try {
      ctx.addStroke(finalStroke);
    } finally {
      ctx.setLiveStroke(null);
    }
  },

  onCancel(ctx): void {
    cancelSession(ctx);
  },
};
