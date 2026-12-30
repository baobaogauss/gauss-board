import { tr } from '../i18n';
import { createDefaultSolid3D } from '../solid3dEngine';
import type { GeometryObjectItem } from '../types';
import type { ConstructionStep, GeometryBuildAction } from './types';

// =============================================================================
// Compiles declarative LessonScript GeometryBuildAction[] / ConstructionStep[]
// into real interactive Gauss Board 2D / 3D / Graph / Variation-Table objects!
// =============================================================================

function pickVisibleColor(requested: string | undefined, isDarkBg: boolean): string {
  if (!requested) return isDarkBg ? '#f8fafc' : '#1e293b';
  const low = requested.toLowerCase();
  if (!isDarkBg && (low === '#f8fafc' || low === '#ffffff' || low === '#e2e8f0')) {
    return '#1e293b';
  }
  if (isDarkBg && (low === '#0f172a' || low === '#1e293b' || low === '#000000')) {
    return '#f8fafc';
  }
  return requested;
}

/**
 * Compiles one ConstructionStep (or full list) using a shared point-label map
 * so step 2, 3, 4 can cleanly attach segments/circles to points created in step 1!
 */
export function compileConstructionActions(
  actions: readonly GeometryBuildAction[],
  labelToPointId: Map<string, string>,
  isDarkBg: boolean,
): GeometryObjectItem[] {
  const out: GeometryObjectItem[] = [];

  for (const act of actions) {
    switch (act.kind) {
      case 'point': {
        if (labelToPointId.has(act.label)) break;
        const id = crypto.randomUUID();
        labelToPointId.set(act.label, id);
        out.push({
          id,
          kind: 'point-free',
          label: act.label,
          color: pickVisibleColor(act.color, isDarkBg),
          x: act.x,
          y: act.y,
        });
        break;
      }

      case 'segment': {
        const aId = labelToPointId.get(act.a);
        const bId = labelToPointId.get(act.b);
        if (!aId || !bId) break;
        out.push({
          id: crypto.randomUUID(),
          kind: 'segment',
          color: pickVisibleColor(act.color, isDarkBg),
          aId,
          bId,
          dashed: Boolean(act.dashed),
        });
        break;
      }

      case 'line': {
        const aId = labelToPointId.get(act.a);
        const bId = labelToPointId.get(act.b);
        if (!aId || !bId) break;
        out.push({
          id: crypto.randomUUID(),
          kind: 'line',
          color: pickVisibleColor(act.color, isDarkBg),
          aId,
          bId,
          dashed: Boolean(act.dashed),
        });
        break;
      }

      case 'circle': {
        const centerId = labelToPointId.get(act.center);
        const throughId = labelToPointId.get(act.through);
        if (!centerId || !throughId) break;
        out.push({
          id: crypto.randomUUID(),
          kind: 'circle',
          color: pickVisibleColor(act.color, isDarkBg),
          centerId,
          throughId,
          dashed: Boolean(act.dashed),
        });
        break;
      }

      case 'variation-table': {
        out.push({
          id: crypto.randomUUID(),
          kind: 'variation-table',
          color: isDarkBg ? '#f8fafc' : '#0f172a',
          expr: act.expr,
          x: act.x ?? 56,
          y: act.y ?? 255,
          width: act.width ?? 760,
          height: act.height ?? 260,
        });
        break;
      }

      case 'axes-graph': {
        out.push({
          id: crypto.randomUUID(),
          kind: 'axes-graph',
          color: isDarkBg ? '#e2e8f0' : '#1e293b',
          originX: act.originX ?? 440,
          originY: act.originY ?? 760,
          unitPx: 50,
          xMin: -5,
          xMax: 5,
          yMin: -4,
          yMax: 4,
          functions: [
            {
              id: crypto.randomUUID(),
              expr: act.expr,
              color: act.color ?? (isDarkBg ? '#38bdf8' : '#2563eb'),
            },
          ],
        });
        break;
      }

      case 'solid-3d': {
        const data = createDefaultSolid3D(
          act.preset,
          act.cx ?? 440,
          act.cy ?? 640,
        );
        if (act.scale !== undefined) data.scale = act.scale;
        if (act.showAltitude !== undefined) data.showAltitude = act.showAltitude;
        if (act.showOxyz !== undefined) data.showOxyz = act.showOxyz;
        if (act.vertexLabels) data.vertexLabels = { ...act.vertexLabels };
        out.push({
          id: crypto.randomUUID(),
          kind: 'solid-3d',
          color: isDarkBg ? '#f8fafc' : '#1e3a8a',
          data,
        });
        break;
      }
    }
  }

  return out;
}

export function compileGeometryActions(
  actions: readonly GeometryBuildAction[],
  isDarkBg: boolean,
): GeometryObjectItem[] {
  return compileConstructionActions(actions, new Map<string, string>(), isDarkBg);
}

/**
 * Automatically decomposes a flat GeometryBuildAction[] into intuitive ordered
 * ConstructionStep[] whenever a script does not explicitly specify them!
 */
export function deriveConstructionSteps(
  actions: readonly GeometryBuildAction[],
): ConstructionStep[] {
  if (actions.length === 0) return [];

  const points = actions.filter((a): a is Extract<GeometryBuildAction, { kind: 'point' }> => a.kind === 'point');
  const edges = actions.filter((a) => a.kind === 'segment' || a.kind === 'line');
  const circles = actions.filter((a) => a.kind === 'circle');
  const specials = actions.filter(
    (a) => a.kind === 'variation-table' || a.kind === 'axes-graph' || a.kind === 'solid-3d',
  );

  const steps: ConstructionStep[] = [];

  if (points.length >= 3) {
    // Step 1: Base polygon (first 3 points + segments connecting only those 3 points)
    const basePts = points.slice(0, 3);
    const baseSet = new Set(basePts.map((p) => p.label));
    const baseEdges = edges.filter(
      (e) =>
        (e.kind === 'segment' || e.kind === 'line') &&
        baseSet.has(e.a) &&
        baseSet.has(e.b),
    );
    const baseNames = basePts.map((p) => p.label).join('');
    steps.push({
      id: 'auto-c-1',
      title: tr(`Dựng hình cơ bản ${baseNames}`, `Construct base figure ${baseNames}`),
      narration: tr(
        `Bước vẽ hình thứ nhất: ta dựng hình cơ bản ${basePts.map((p) => p.label).join(' ')}.`,
        `Step one: construct the base figure ${basePts.map((p) => p.label).join(' ')}.`,
      ),
      actions: [...basePts, ...baseEdges],
    });

    const placed = new Set(baseSet);
    const usedEdges = new Set<GeometryBuildAction>(baseEdges);

    // Subsequent steps: introduce each additional point + its newly enabled edges
    const extraPts = points.slice(3);
    extraPts.forEach((pt, idx) => {
      placed.add(pt.label);
      const newEdges = edges.filter(
        (e) =>
          !usedEdges.has(e) &&
          (e.kind === 'segment' || e.kind === 'line') &&
          placed.has(e.a) &&
          placed.has(e.b),
      );
      newEdges.forEach((e) => usedEdges.add(e));
      steps.push({
        id: `auto-c-pt-${idx + 2}`,
        title: tr(
          `Lấy điểm ${pt.label}${newEdges.length > 0 ? ' và nối nét dựng' : ''}`,
          `Plot point ${pt.label}${newEdges.length > 0 ? ' and connect segments' : ''}`,
        ),
        narration: tr(
          `Tiếp theo, ta lấy điểm ${pt.label}${newEdges.length > 0 ? ' rồi kẻ các đoạn thẳng nối tương ứng' : ''}.`,
          `Next, plot point ${pt.label}${newEdges.length > 0 ? ' and draw the connecting segments' : ''}.`,
        ),
        actions: [pt, ...newEdges],
      });
    });

    // Any remaining edges not yet drawn
    const leftoverEdges = edges.filter((e) => !usedEdges.has(e));
    if (leftoverEdges.length > 0) {
      steps.push({
        id: 'auto-c-edges-rem',
        title: tr('Kẻ các đường phụ hoàn thiện hình', 'Draw remaining auxiliary segments'),
        narration: tr(
          'Ta kẻ thêm các đoạn thẳng còn lại để hoàn thiện hình vẽ.',
          'Draw the remaining segments to complete the figure.',
        ),
        actions: leftoverEdges,
      });
    }

    // Circles
    circles.forEach((c, idx) => {
      const center = c.kind === 'circle' ? c.center : 'O';
      steps.push({
        id: `auto-c-circ-${idx + 1}`,
        title: tr(`Vẽ đường tròn tâm ${center}`, `Draw circle centered at ${center}`),
        narration: tr(
          `Ta dựng đường tròn tâm ${center}.`,
          `Draw the circle centered at ${center}.`,
        ),
        actions: [c],
      });
    });
  } else if (points.length > 0 || edges.length > 0 || circles.length > 0) {
    steps.push({
      id: 'auto-c-2d',
      title: tr('Dựng hình phẳng', 'Construct 2D figure'),
      narration: tr(
        'Ta dựng hình vẽ minh họa theo giả thiết đề bài.',
        'Construct the geometric figure from the given conditions.',
      ),
      actions: [...points, ...edges, ...circles],
    });
  }

  // Variation tables, graphs, 3D solids each get their own clear step
  specials.forEach((sp, idx) => {
    if (sp.kind === 'variation-table') {
      steps.push({
        id: `auto-c-bbt-${idx + 1}`,
        title: tr('Lập Bảng biến thiên chuẩn SGK', 'Build Variation Table'),
        narration: tr(
          'Ta lập bảng biến thiên của hàm số bên góc trái bảng.',
          'Build the variation table of the function on the left side of the board.',
        ),
        actions: [sp],
      });
    } else if (sp.kind === 'axes-graph') {
      steps.push({
        id: `auto-c-graph-${idx + 1}`,
        title: tr('Vẽ đồ thị hàm số trên hệ trục Oxy', 'Plot Function Graph on Oxy Axes'),
        narration: tr(
          'Tiếp theo, ta vẽ đồ thị hàm số trên hệ trục tọa độ O x y.',
          'Next, plot the function graph on the coordinate axes.',
        ),
        actions: [sp],
      });
    } else if (sp.kind === 'solid-3d') {
      steps.push({
        id: `auto-c-3d-${idx + 1}`,
        title: tr('Dựng hình không gian 3D', 'Construct 3D Solid'),
        narration: tr(
          'Ta dựng hình không gian ba chiều theo giả thiết đề bài.',
          'Construct the 3D solid from the given conditions.',
        ),
        actions: [sp],
      });
    }
  });

  return steps;
}
