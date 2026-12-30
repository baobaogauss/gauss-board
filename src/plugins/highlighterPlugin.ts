import { OneEuroFilter2D } from '../core/inkEngine';
import { tr } from '../core/i18n';
import type {
  BoardPluginContext,
  BoardPointerEvent,
  BoardToolPlugin,
  StrokeItem,
  WindowRole,
} from '../core/types';

interface HighlighterSession {
  pageId: string;
  stroke: StrokeItem;
  filter: OneEuroFilter2D;
  lastPointer: BoardPointerEvent;
}

const sessions = new Map<WindowRole, HighlighterSession>();

function appendSamples(
  session: HighlighterSession,
  samples: readonly BoardPointerEvent[],
): void {
  if (samples.length === 0) return;
  const nextPoints = session.stroke.points.slice();
  for (const sample of samples) {
    const filtered = session.filter.filter(sample.x, sample.y, sample.t);
    nextPoints.push({
      x: filtered.x,
      y: filtered.y,
      pressure: sample.pressure,
      t: sample.t,
    });
  }
  session.stroke = {
    ...session.stroke,
    points: nextPoints,
  };
  session.lastPointer = samples[samples.length - 1];
}

function cancelSession(ctx: BoardPluginContext): void {
  if (sessions.delete(ctx.role)) {
    ctx.setLiveStroke(null);
  }
}

export const highlighterPlugin: BoardToolPlugin = {
  id: 'highlighter',
  get label(): string {
    return tr('Dạ quang', 'Highlighter');
  },
  group: 'draw',
  shortcut: 'M',
  availableOnStudentTV: true,
  cursorStyle: 'default',

  onPointerDown(event, ctx): void {
    cancelSession(ctx);

    const settings = ctx.getToolSettings();
    const filter = new OneEuroFilter2D(settings.smoothing);
    const filtered = filter.filter(event.x, event.y, event.t);

    const stroke: StrokeItem = {
      id: crypto.randomUUID(),
      kind: 'highlighter',
      color: settings.highlighterColor,
      size: settings.highlighterSize,
      opacity: 0.36,
      smoothing: settings.smoothing,
      points: [
        {
          x: filtered.x,
          y: filtered.y,
          pressure: event.pressure,
          t: event.t,
        },
      ],
    };

    sessions.set(ctx.role, {
      pageId: ctx.getPage().id,
      stroke,
      filter,
      lastPointer: event,
    });

    ctx.setLiveStroke(stroke);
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

    const samples =
      event.coalesced && event.coalesced.length > 0
        ? event.coalesced
        : [event];
    appendSamples(session, samples);
    ctx.setLiveStroke(session.stroke);
  },

  onPointerUp(event, ctx): void {
    const session = sessions.get(ctx.role);

    if (!session) {
      return;
    }

    sessions.delete(ctx.role);

    if (ctx.getPage().id !== session.pageId) {
      ctx.setLiveStroke(null);
      return;
    }

    if (
      event.x !== session.lastPointer.x ||
      event.y !== session.lastPointer.y
    ) {
      appendSamples(session, [event]);
    }

    try {
      ctx.addStroke(session.stroke);
    } finally {
      ctx.setLiveStroke(null);
    }
  },

  onCancel(ctx): void {
    cancelSession(ctx);
  },
};