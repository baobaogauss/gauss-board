import type {
  BaseNRadix,
  CalcMode,
  CalculatorModel,
  CalculatorState,
  CoeffGridState,
  DisplayFormat,
  EditorState,
  KeyTrailEntry,
  MathValue,
  MenuEntry,
  ModifierState,
  ResultListEntry,
  Scalar,
  StatEditorState,
  TableSetupState,
  VariableName,
} from './types';
import {
  CalcError,
  createDefaultContext,
  createDefaultMemory,
  decToScalar,
  isScalar,
  makeRational,
  requireScalar,
  scalarFromNumber,
  scalarToDec,
  scalarZero,
  valAdd,
  valNeg,
  valSub,
} from './mathKernel';
import { formatMathValue, slotToLatex } from './resultFormatter';
import {
  evaluateSimpleScalarExpr,
  evaluateSlot,
  extractVariables,
} from './expressionCompiler';
import {
  createEditorFromText,
  createEmptyEditor,
  deleteBackward,
  insertTemplate,
  insertToken,
  isEditorEmpty,
  moveDown,
  moveLeft,
  moveRight,
  moveUp,
  slotToPlainText,
} from './boxEditor';
import { FX580_MAIN_MENU, FX580_KEYS } from './models/fx580vnx.keymap';
import { tr } from '../i18n';
import { FX880_HOME_APPS, FX880_KEYS } from './models/fx880btg.keymap';
import { solvePolynomial } from './solvers/polynomial';
import { solveLinearSystem } from './solvers/linearSystem';
import { solvePolynomialInequality } from './solvers/inequality';
import {
  buildFunctionTable,
  casioCalculusHooks,
  solveEquationNumerical,
} from './solvers/calculus';
import {
  computeStat1Var,
  computeStat2Var,
  solveRatio,
} from './solvers/statistics';

// =============================================================================
// Authentic Dual-Model Behavioral State Machine (GAUSS fx-580VN X & fx-880BTG)
// =============================================================================

let trailSeq = 1;

export function createInitialCalculatorState(
  model: CalculatorModel = 'fx580vnx',
): CalculatorState {
  return {
    model,
    mode: 'calculate',
    revision: 1,
    modifier: 'none',
    context: createDefaultContext(model),
    memory: createDefaultMemory(),
    screen: {
      kind: 'expression',
      editor: createEmptyEditor(),
      resultFormat: 'exact',
      engShift: 0,
    },
    history: [],
    historyCursor: -1,
    keyTrail: [],
    lastPressedKeyId: null,
    lastPressedAt: 0,
  };
}

function keyDisplayLabel(
  model: CalculatorModel,
  keyId: string,
  modifier: ModifierState,
): string {
  const keys = model === 'fx880btg' ? FX880_KEYS : FX580_KEYS;
  const def = keys.find((k) => k.id === keyId);
  if (!def) return keyId;
  if (modifier === 'shift' && def.shift) return def.shift;
  if (modifier === 'alpha' && def.alpha) return def.alpha;
  return def.primary;
}

function appendTrail(
  state: CalculatorState,
  keyId: string,
  usedModifier: ModifierState,
  now: number,
): KeyTrailEntry[] {
  const label = keyDisplayLabel(state.model, keyId, usedModifier);
  const entry: KeyTrailEntry = {
    id: `kt-${trailSeq++}`,
    keyId,
    label,
    modifier: usedModifier,
    timestamp: now,
  };
  return [...state.keyTrail.slice(-24), entry];
}

function digitCharFromKey(keyId: string): string | null {
  switch (keyId) {
    case 'N0': return '0';
    case 'N1': return '1';
    case 'N2': return '2';
    case 'N3': return '3';
    case 'N4': return '4';
    case 'N5': return '5';
    case 'N6': return '6';
    case 'N7': return '7';
    case 'N8': return '8';
    case 'N9': return '9';
    case 'DOT': return '.';
    case 'NEG':
    case 'SUB': return '-';
    case 'DIV':
    case 'FRAC': return '/';
    default: return null;
  }
}

function makeCoeffGrid(
  subMode: CoeffGridState['subMode'],
  ineqOp?: '>' | '<' | '>=' | '<=',
): CoeffGridState {
  if (subMode === 'simul-2') {
    return {
      title: 'Simul 2: aX+bY=c',
      subMode,
      rows: 2,
      cols: 3,
      labels: ['x', 'y', 'c'],
      cells: ['1', '1', '3', '2', '-1', '0'],
      activeIndex: 0,
      editingText: '',
      isEditingCell: false,
    };
  }
  if (subMode === 'simul-3') {
    return {
      title: 'Simul 3: aX+bY+cZ=d',
      subMode,
      rows: 3,
      cols: 4,
      labels: ['x', 'y', 'z', 'd'],
      cells: new Array(12).fill('0'),
      activeIndex: 0,
      editingText: '',
      isEditingCell: false,
    };
  }
  if (subMode === 'simul-4') {
    return {
      title: 'Simul 4: aX+bY+cZ+dT=e',
      subMode,
      rows: 4,
      cols: 5,
      labels: ['x', 'y', 'z', 't', 'e'],
      cells: new Array(20).fill('0'),
      activeIndex: 0,
      editingText: '',
      isEditingCell: false,
    };
  }
  if (subMode === 'poly-2') {
    return {
      title: 'aX² + bX + c = 0',
      subMode,
      rows: 1,
      cols: 3,
      labels: ['a', 'b', 'c'],
      cells: ['1', '-3', '2'],
      activeIndex: 0,
      editingText: '',
      isEditingCell: false,
    };
  }
  if (subMode === 'poly-3') {
    return {
      title: 'aX³+bX²+cX+d = 0',
      subMode,
      rows: 1,
      cols: 4,
      labels: ['a', 'b', 'c', 'd'],
      cells: ['1', '0', '-3', '2'],
      activeIndex: 0,
      editingText: '',
      isEditingCell: false,
    };
  }
  if (subMode === 'poly-4') {
    return {
      title: 'aX⁴+bX³+cX²+dX+e=0',
      subMode,
      rows: 1,
      cols: 5,
      labels: ['a', 'b', 'c', 'd', 'e'],
      cells: ['1', '0', '-5', '0', '4'],
      activeIndex: 0,
      editingText: '',
      isEditingCell: false,
    };
  }
  if (subMode === 'ineq-2') {
    const op = ineqOp ?? '>';
    return {
      title: `aX²+bX+c ${op} 0`,
      subMode,
      ineqOp: op,
      rows: 1,
      cols: 3,
      labels: ['a', 'b', 'c'],
      cells: ['1', '0', '-4'],
      activeIndex: 0,
      editingText: '',
      isEditingCell: false,
    };
  }
  if (subMode === 'ineq-3') {
    const op = ineqOp ?? '>';
    return {
      title: `aX³+bX²+cX+d ${op} 0`,
      subMode,
      ineqOp: op,
      rows: 1,
      cols: 4,
      labels: ['a', 'b', 'c', 'd'],
      cells: ['1', '0', '-1', '0'],
      activeIndex: 0,
      editingText: '',
      isEditingCell: false,
    };
  }
  if (subMode === 'ineq-4') {
    const op = ineqOp ?? '>';
    return {
      title: `aX⁴+..+e ${op} 0`,
      subMode,
      ineqOp: op,
      rows: 1,
      cols: 5,
      labels: ['a', 'b', 'c', 'd', 'e'],
      cells: ['1', '0', '-5', '0', '4'],
      activeIndex: 0,
      editingText: '',
      isEditingCell: false,
    };
  }
  // ratio: A:B = X:D
  return {
    title: 'Ratio  A : B = X : D',
    subMode: 'ratio',
    rows: 1,
    cols: 3,
    labels: ['A', 'B', 'D'],
    cells: ['3', '4', '12'],
    activeIndex: 0,
    editingText: '',
    isEditingCell: false,
  };
}

function enterMode(state: CalculatorState, mode: CalcMode): CalculatorState {
  const nextMemory =
    mode !== state.mode && state.mode === 'calculate'
      ? { ...state.memory, preAns: scalarZero }
      : state.memory;

  const base: CalculatorState = {
    ...state,
    mode,
    modifier: 'none',
    memory: nextMemory,
    context: {
      ...state.context,
      baseRadix: mode === 'base-n' ? 'DEC' : state.context.baseRadix,
    },
  };

  if (mode === 'equation') {
    const entries: MenuEntry[] =
      state.model === 'fx880btg'
        ? [
            { id: 'eqn-simul', shortcut: '1', label: 'Simul Equation' },
            { id: 'eqn-poly', shortcut: '2', label: 'Polynomial' },
            { id: 'eqn-solver', shortcut: '3', label: 'Solver' },
          ]
        : [
            { id: 'eqn-simul', shortcut: '1', label: 'Simul Equation' },
            { id: 'eqn-poly', shortcut: '2', label: 'Polynomial' },
          ];
    return {
      ...base,
      screen: {
        kind: 'submenu',
        menuId: 'equation-root',
        title: 'Equation/Func',
        entries,
        selectedIndex: 0,
      },
    };
  }

  if (mode === 'inequality') {
    return {
      ...base,
      screen: {
        kind: 'submenu',
        menuId: 'ineq-degree',
        title: 'Inequality Degree?',
        entries: [
          { id: 'ineq-deg-2', shortcut: '2', label: 'Degree 2 (aX²+bX+c)' },
          { id: 'ineq-deg-3', shortcut: '3', label: 'Degree 3 (aX³+..+d)' },
          { id: 'ineq-deg-4', shortcut: '4', label: 'Degree 4 (aX⁴+..+e)' },
        ],
        selectedIndex: 0,
      },
    };
  }

  if (mode === 'table') {
    const setup: TableSetupState = {
      step: 'fx',
      fxEditor: createEmptyEditor(),
      gxEditor: createEmptyEditor(),
      start: '-5',
      end: '5',
      stepVal: '1',
      activeRangeField: 0,
      editingText: '',
    };
    return { ...base, screen: { kind: 'table-setup', setup } };
  }

  if (mode === 'statistics') {
    return {
      ...base,
      screen: {
        kind: 'submenu',
        menuId: 'stat-type',
        title: 'Statistics Type',
        entries: [
          { id: 'stat-1var', shortcut: '1', label: '1-Variable' },
          { id: 'stat-lin', shortcut: '2', label: 'y = a + bx' },
          { id: 'stat-quad', shortcut: '3', label: 'y = a + bx + cx²' },
        ],
        selectedIndex: 0,
      },
    };
  }

  if (mode === 'matrix') {
    return {
      ...base,
      screen: {
        kind: 'submenu',
        menuId: 'mat-root',
        title: 'Define Matrix',
        entries: [
          { id: 'mat-def-A', shortcut: '1', label: 'MatA (2×2 / 3×3)' },
          { id: 'mat-def-B', shortcut: '2', label: 'MatB (2×2 / 3×3)' },
          { id: 'mat-def-C', shortcut: '3', label: 'MatC (2×2 / 3×3)' },
          { id: 'mat-calc', shortcut: '4', label: 'Matrix Calc Screen' },
        ],
        selectedIndex: 0,
      },
    };
  }

  if (mode === 'vector') {
    return {
      ...base,
      screen: {
        kind: 'submenu',
        menuId: 'vct-root',
        title: 'Define Vector (Oxyz)',
        entries: [
          { id: 'vct-def-A', shortcut: '1', label: 'VctA (3D Oxyz)' },
          { id: 'vct-def-B', shortcut: '2', label: 'VctB (3D Oxyz)' },
          { id: 'vct-def-C', shortcut: '3', label: 'VctC (3D Oxyz)' },
          { id: 'vct-calc', shortcut: '4', label: 'Vector Calc Screen' },
        ],
        selectedIndex: 0,
      },
    };
  }

  if (mode === 'ratio') {
    return {
      ...base,
      screen: { kind: 'coeff-grid', grid: makeCoeffGrid('ratio') },
    };
  }

  return {
    ...base,
    screen: {
      kind: 'expression',
      editor: createEmptyEditor(),
      resultFormat: 'exact',
      engShift: 0,
    },
  };
}

function solveGrid(state: CalculatorState, grid: CoeffGridState): CalculatorState {
  const parseCell = (s: string): Scalar => {
    const clean = s.trim() || '0';
    return evaluateSimpleScalarExpr(clean, state.context, state.memory);
  };

  try {
    if (grid.subMode.startsWith('poly-')) {
      const coeffs = grid.cells.map(parseCell);
      const sol = solvePolynomial(coeffs, state.context);
      const entries: ResultListEntry[] = sol.roots.map((r) => ({
        label: `${r.label} =`,
        valueText: r.formatted.displayText,
        latex: `${r.label} = ${r.formatted.latex}`,
        rawValue: r.value,
        displayNode: r.formatted.displayNode,
      }));
      for (const ex of sol.extrema) {
        const tag = ex.kind === 'min' ? 'Min' : 'Max';
        entries.push({
          label: `${tag} of y: X =`,
          valueText: ex.xFormatted.displayText,
          latex: `x_{\\text{${tag}}} = ${ex.xFormatted.latex}`,
          rawValue: ex.x,
          displayNode: ex.xFormatted.displayNode,
        });
        entries.push({
          label: `${tag} of y: Y =`,
          valueText: ex.yFormatted.displayText,
          latex: `y_{\\text{${tag}}} = ${ex.yFormatted.latex}`,
          rawValue: ex.y,
          displayNode: ex.yFormatted.displayNode,
        });
      }
      return {
        ...state,
        screen: {
          kind: 'result-list',
          title: grid.title,
          entries,
          selectedIndex: 0,
          returnGrid: grid,
          resultFormat: 'exact',
        },
      };
    }

    if (grid.subMode.startsWith('simul-')) {
      const n = grid.rows;
      const mat: Scalar[][] = [];
      const rhs: Scalar[] = [];
      for (let r = 0; r < n; r += 1) {
        const row: Scalar[] = [];
        for (let c = 0; c < n; c += 1) {
          row.push(parseCell(grid.cells[r * grid.cols + c]));
        }
        mat.push(row);
        rhs.push(parseCell(grid.cells[r * grid.cols + n]));
      }
      const sol = solveLinearSystem(mat, rhs, state.context);
      const entries: ResultListEntry[] =
        sol.kind === 'unique'
          ? sol.values.map((v) => ({
              label: `${v.label} =`,
              valueText: v.formatted.displayText,
              latex: `${v.label} = ${v.formatted.latex}`,
              rawValue: v.value,
              displayNode: v.formatted.displayNode,
            }))
          : [
              {
                label: 'Result:',
                valueText: sol.kind === 'infinite' ? 'Infinite Sol' : 'No Solution',
                latex:
                  sol.kind === 'infinite'
                    ? tr('\\text{Vô số nghiệm}', '\\text{Infinite solutions}')
                    : tr('\\text{Vô nghiệm}', '\\text{No solution}'),
              },
            ];
      return {
        ...state,
        screen: {
          kind: 'result-list',
          title: grid.title,
          entries,
          selectedIndex: 0,
          returnGrid: grid,
          resultFormat: 'exact',
        },
      };
    }

    if (grid.subMode.startsWith('ineq-')) {
      const coeffs = grid.cells.map(parseCell);
      const sol = solvePolynomialInequality(coeffs, grid.ineqOp ?? '>', state.context);
      const entries: ResultListEntry[] = sol.displayLines.map((line, i) => ({
        label: i === 0 ? 'Solution:' : `Part ${i + 1}:`,
        valueText: line,
        latex: sol.latex,
      }));
      return {
        ...state,
        screen: {
          kind: 'result-list',
          title: grid.title,
          entries,
          selectedIndex: 0,
          returnGrid: grid,
          resultFormat: 'exact',
        },
      };
    }

    // Ratio A:B = X:D
    const a = parseCell(grid.cells[0]);
    const b = parseCell(grid.cells[1]);
    const d = parseCell(grid.cells[2]);
    const xVal = solveRatio([a, b, null, d], state.context);
    const fmt = formatMathValue(xVal, state.context, 'exact');
    return {
      ...state,
      screen: {
        kind: 'result-list',
        title: 'Ratio  A:B = X:D',
        entries: [
          {
            label: 'X =',
            valueText: fmt.displayText,
            latex: `X = ${fmt.latex}`,
            rawValue: xVal,
            displayNode: fmt.displayNode,
          },
        ],
        selectedIndex: 0,
        returnGrid: grid,
        resultFormat: 'exact',
      },
    };
  } catch (err) {
    const code = err instanceof CalcError ? err.code : 'Math ERROR';
    return {
      ...state,
      screen: { kind: 'error', code, returnScreen: { kind: 'coeff-grid', grid } },
    };
  }
}

function handleSubmenuSelect(
  state: CalculatorState,
  menuId: string,
  entry: MenuEntry,
): CalculatorState {
  // Equation submenus
  if (menuId === 'equation-root') {
    if (entry.id === 'eqn-simul') {
      return {
        ...state,
        screen: {
          kind: 'submenu',
          menuId: 'eqn-simul-n',
          title: 'Simul Eq: Unknowns?',
          entries: [
            { id: 'simul-2', shortcut: '2', label: '2 Unknowns' },
            { id: 'simul-3', shortcut: '3', label: '3 Unknowns' },
            { id: 'simul-4', shortcut: '4', label: '4 Unknowns' },
          ],
          selectedIndex: 0,
        },
      };
    }
    if (entry.id === 'eqn-poly') {
      return {
        ...state,
        screen: {
          kind: 'submenu',
          menuId: 'eqn-poly-deg',
          title: 'Polynomial Degree?',
          entries: [
            { id: 'poly-2', shortcut: '2', label: 'Degree 2 (aX²+bX+c=0)' },
            { id: 'poly-3', shortcut: '3', label: 'Degree 3 (aX³+..+d=0)' },
            { id: 'poly-4', shortcut: '4', label: 'Degree 4 (aX⁴+..+e=0)' },
          ],
          selectedIndex: 0,
        },
      };
    }
    if (entry.id === 'eqn-solver') {
      return {
        ...state,
        mode: 'calculate',
        screen: {
          kind: 'expression',
          editor: createEmptyEditor(),
          resultFormat: 'exact',
          engShift: 0,
        },
      };
    }
  }

  if (menuId === 'eqn-simul-n' || menuId === 'eqn-poly-deg') {
    const sub = entry.id as CoeffGridState['subMode'];
    return { ...state, screen: { kind: 'coeff-grid', grid: makeCoeffGrid(sub) } };
  }

  if (menuId === 'ineq-degree') {
    const deg = entry.id.slice(-1);
    return {
      ...state,
      screen: {
        kind: 'submenu',
        menuId: `ineq-op-${deg}`,
        title: `Poly Deg ${deg} Sign?`,
        entries: [
          { id: `ineq-${deg}:>`, shortcut: '1', label: `P(X) > 0` },
          { id: `ineq-${deg}:<`, shortcut: '2', label: `P(X) < 0` },
          { id: `ineq-${deg}:>=`, shortcut: '3', label: `P(X) ≥ 0` },
          { id: `ineq-${deg}:<=`, shortcut: '4', label: `P(X) ≤ 0` },
        ],
        selectedIndex: 0,
      },
    };
  }

  if (menuId.startsWith('ineq-op-')) {
    const [sub, op] = entry.id.split(':') as [
      CoeffGridState['subMode'],
      '>' | '<' | '>=' | '<=',
    ];
    return { ...state, screen: { kind: 'coeff-grid', grid: makeCoeffGrid(sub, op) } };
  }

  // Statistics
  if (menuId === 'stat-type') {
    const kind =
      entry.id === 'stat-1var'
        ? '1-var'
        : entry.id === 'stat-lin'
          ? 'linear'
          : 'quad';
    const stat: StatEditorState = {
      kind,
      rows: [
        { x: '1', y: '2', freq: '1' },
        { x: '2', y: '4', freq: '1' },
        { x: '3', y: '6', freq: '1' },
        { x: '', y: '', freq: '1' },
      ],
      activeRow: 0,
      activeCol: 0,
      editingText: '',
      isEditingCell: false,
    };
    return { ...state, screen: { kind: 'stat-editor', stat } };
  }

  // Matrix & Vector setup
  if (menuId === 'mat-root') {
    if (entry.id === 'mat-calc') {
      return {
        ...state,
        screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
      };
    }
    const slotName = (entry.id === 'mat-def-A' ? 'MatA' : entry.id === 'mat-def-B' ? 'MatB' : 'MatC') as 'MatA' | 'MatB' | 'MatC';
    return {
      ...state,
      screen: {
        kind: 'submenu',
        menuId: `mat-dim-${slotName}`,
        title: `${slotName} Dimension`,
        entries: [
          { id: `${slotName}:2x2`, shortcut: '1', label: '2 × 2' },
          { id: `${slotName}:3x3`, shortcut: '2', label: '3 × 3' },
          { id: `${slotName}:4x4`, shortcut: '3', label: '4 × 4' },
        ],
        selectedIndex: 0,
      },
    };
  }

  if (menuId.startsWith('mat-dim-')) {
    const [slotName, dim] = entry.id.split(':') as ['MatA' | 'MatB' | 'MatC', string];
    const n = Number(dim[0]) || 2;
    return {
      ...state,
      screen: {
        kind: 'matrix-vector-editor',
        mv: {
          kind: 'matrix',
          slotName,
          rows: n,
          cols: n,
          cells: new Array(n * n).fill('0'),
          activeIndex: 0,
          editingText: '',
          isEditingCell: false,
        },
      },
    };
  }

  if (menuId === 'vct-root') {
    if (entry.id === 'vct-calc') {
      return {
        ...state,
        screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
      };
    }
    const slotName = (entry.id === 'vct-def-A' ? 'VctA' : entry.id === 'vct-def-B' ? 'VctB' : 'VctC') as 'VctA' | 'VctB' | 'VctC';
    return {
      ...state,
      screen: {
        kind: 'matrix-vector-editor',
        mv: {
          kind: 'vector',
          slotName,
          rows: 1,
          cols: 3,
          cells: ['1', '0', '0'],
          activeIndex: 0,
          editingText: '',
          isEditingCell: false,
        },
      },
    };
  }

  // SETUP / SETTINGS
  if (menuId === 'setup-root') {
    if (entry.id === 'setup-angle') {
      return {
        ...state,
        screen: {
          kind: 'submenu',
          menuId: 'setup-angle-unit',
          title: 'Angle Unit',
          entries: [
            { id: 'DEG', shortcut: '1', label: 'Degree (D)' },
            { id: 'RAD', shortcut: '2', label: 'Radian (R)' },
            { id: 'GRAD', shortcut: '3', label: 'Gradian (G)' },
          ],
          selectedIndex: state.context.angleUnit === 'DEG' ? 0 : state.context.angleUnit === 'RAD' ? 1 : 2,
        },
      };
    }
    if (entry.id === 'setup-io') {
      return {
        ...state,
        screen: {
          kind: 'submenu',
          menuId: 'setup-io-mode',
          title: 'Input / Output',
          entries: [
            { id: 'MathI/MathO', shortcut: '1', label: 'MathI/MathO (Exact)' },
            { id: 'MathI/DecimalO', shortcut: '2', label: 'MathI/DecimalO' },
          ],
          selectedIndex: state.context.inputOutput === 'MathI/MathO' ? 0 : 1,
        },
      };
    }
    if (entry.id === 'setup-numfmt') {
      return {
        ...state,
        screen: {
          kind: 'submenu',
          menuId: 'setup-numfmt-mode',
          title: 'Number Format',
          entries: [
            { id: 'norm1', shortcut: '1', label: 'Norm 1 (Default)' },
            { id: 'norm2', shortcut: '2', label: 'Norm 2' },
            { id: 'fix2', shortcut: '3', label: 'Fix 2 (2 decimals)' },
            { id: 'fix4', shortcut: '4', label: 'Fix 4 (4 decimals)' },
            { id: 'sci3', shortcut: '5', label: 'Sci 3' },
          ],
          selectedIndex: 0,
        },
      };
    }
  }

  if (menuId === 'setup-angle-unit') {
    return {
      ...state,
      context: { ...state.context, angleUnit: entry.id as 'DEG' | 'RAD' | 'GRAD' },
      screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
    };
  }

  if (menuId === 'setup-io-mode') {
    return {
      ...state,
      context: {
        ...state.context,
        inputOutput: entry.id as 'MathI/MathO' | 'MathI/DecimalO',
      },
      screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
    };
  }

  if (menuId === 'setup-numfmt-mode') {
    const numberFormat =
      entry.id === 'norm2'
        ? { kind: 'norm' as const, variant: 2 as const }
        : entry.id === 'fix2'
          ? { kind: 'fix' as const, digits: 2 }
          : entry.id === 'fix4'
            ? { kind: 'fix' as const, digits: 4 }
            : entry.id === 'sci3'
              ? { kind: 'sci' as const, digits: 3 }
              : { kind: 'norm' as const, variant: 1 as const };
    return {
      ...state,
      context: { ...state.context, numberFormat },
      screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
    };
  }

  // OPTN / CATALOG / FORMAT contextual actions
  if (menuId === 'format-menu' && state.history.length > 0) {
    const fmt = entry.id as DisplayFormat;
    const last = state.history[state.history.length - 1];
    const formatted = formatMathValue(last.resultRaw, state.context, fmt, 0);
    return {
      ...state,
      screen: {
        kind: 'expression',
        editor: last.editor,
        result: formatted,
        resultRaw: last.resultRaw,
        resultFormat: fmt,
        engShift: 0,
        exprLatex: last.exprLatex,
      },
    };
  }

  if (menuId === 'optn-menu') {
    if (entry.id === 'optn-def-mat') return enterMode(state, 'matrix');
    if (entry.id === 'optn-def-vct') return enterMode(state, 'vector');
    const tokenInsertMap: Record<string, string> = {
      'optn-arg': 'Arg(',
      'optn-conjg': 'Conjg(',
      'optn-rep': 'ReP(',
      'optn-imp': 'ImP(',
      'optn-mata': 'MatA',
      'optn-matb': 'MatB',
      'optn-matc': 'MatC',
      'optn-det': 'Det(',
      'optn-trn': 'Trn(',
      'optn-vcta': 'VctA',
      'optn-vctb': 'VctB',
      'optn-vctc': 'VctC',
      'optn-dotp': 'DotP(',
      'optn-angle': 'Angle(',
      'optn-unitv': 'UnitV(',
      'optn-gcd': 'GCD(',
      'optn-lcm': 'LCM(',
    };
    const tok = tokenInsertMap[entry.id];
    if (tok) {
      const baseEditor =
        state.history.length > 0 && state.screen.kind !== 'expression'
          ? createEmptyEditor()
          : createEmptyEditor();
      return {
        ...state,
        screen: {
          kind: 'expression',
          editor: insertToken(baseEditor, tok),
          resultFormat: 'exact',
          engShift: 0,
        },
      };
    }
    if (entry.id === 'optn-polar' || entry.id === 'optn-rect') {
      const fmt: DisplayFormat = entry.id === 'optn-polar' ? 'polar' : 'rect';
      const last = state.history[state.history.length - 1];
      if (last) {
        return {
          ...state,
          screen: {
            kind: 'expression',
            editor: last.editor,
            result: formatMathValue(last.resultRaw, state.context, fmt),
            resultRaw: last.resultRaw,
            resultFormat: fmt,
            engShift: 0,
            exprLatex: last.exprLatex,
          },
        };
      }
    }
  }

  if (menuId === 'reset-menu') {
    if (entry.id === 'reset-all') {
      return createInitialCalculatorState(state.model);
    }
    if (entry.id === 'reset-mem') {
      return {
        ...state,
        memory: createDefaultMemory(),
        screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
      };
    }
    return {
      ...state,
      context: createDefaultContext(state.model),
      screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
    };
  }

  return state;
}

function evaluateCurrentExpression(
  state: CalculatorState,
  editor: EditorState,
  forceDecimal: boolean,
): CalculatorState {
  if (isEditorEmpty(editor)) {
    return state;
  }
  try {
    const raw = evaluateSlot(
      editor.root,
      state.context,
      state.memory,
      undefined,
      casioCalculusHooks,
    );
    const defaultFmt: DisplayFormat =
      forceDecimal || state.context.inputOutput.endsWith('DecimalO')
        ? 'decimal'
        : state.mode === 'complex' && state.context.complexFormat === 'polar'
          ? 'polar'
          : 'exact';
    const formatted = formatMathValue(raw, state.context, defaultFmt, 0);
    const exprLatex = slotToLatex(editor.root);

    const nextMemory = {
      ...state.memory,
      preAns: state.memory.ans,
      ans: raw,
      matrices:
        raw.kind === 'matrix'
          ? { ...state.memory.matrices, MatAns: raw.rows }
          : state.memory.matrices,
      vectors:
        raw.kind === 'vector'
          ? { ...state.memory.vectors, VctAns: raw.values }
          : state.memory.vectors,
    };

    const historyEntry = {
      editor,
      result: formatted,
      resultRaw: raw,
      exprLatex,
    };
    const nextHistory = [...state.history.slice(-29), historyEntry];

    return {
      ...state,
      memory: nextMemory,
      history: nextHistory,
      historyCursor: nextHistory.length - 1,
      screen: {
        kind: 'expression',
        editor,
        result: formatted,
        resultRaw: raw,
        resultFormat: defaultFmt,
        engShift: 0,
        exprLatex,
      },
    };
  } catch (err) {
    const code = err instanceof CalcError ? err.code : 'Math ERROR';
    return {
      ...state,
      screen: {
        kind: 'error',
        code,
        detail: err instanceof Error ? err.message : undefined,
        returnScreen: {
          kind: 'expression',
          editor,
          resultFormat: 'exact',
          engShift: 0,
        },
      },
    };
  }
}

function buildOptnMenu(state: CalculatorState): MenuEntry[] {
  if (state.mode === 'complex') {
    return [
      { id: 'optn-arg', shortcut: '1', label: 'Argument (Arg)' },
      { id: 'optn-conjg', shortcut: '2', label: 'Conjugate (Conjg)' },
      { id: 'optn-rep', shortcut: '3', label: 'Real Part (ReP)' },
      { id: 'optn-imp', shortcut: '4', label: 'Imag Part (ImP)' },
      { id: 'optn-polar', shortcut: '5', label: 'Convert → r∠θ' },
      { id: 'optn-rect', shortcut: '6', label: 'Convert → a+bi' },
    ];
  }
  if (state.mode === 'matrix') {
    return [
      { id: 'optn-def-mat', shortcut: '1', label: 'Define Matrix' },
      { id: 'optn-mata', shortcut: '2', label: 'MatA' },
      { id: 'optn-matb', shortcut: '3', label: 'MatB' },
      { id: 'optn-matc', shortcut: '4', label: 'MatC' },
      { id: 'optn-det', shortcut: '5', label: 'Determinant Det(' },
      { id: 'optn-trn', shortcut: '6', label: 'Transpose Trn(' },
    ];
  }
  if (state.mode === 'vector') {
    return [
      { id: 'optn-def-vct', shortcut: '1', label: 'Define Vector' },
      { id: 'optn-vcta', shortcut: '2', label: 'VctA' },
      { id: 'optn-vctb', shortcut: '3', label: 'VctB' },
      { id: 'optn-vctc', shortcut: '4', label: 'VctC' },
      { id: 'optn-dotp', shortcut: '5', label: 'Dot Product DotP(' },
      { id: 'optn-angle', shortcut: '6', label: 'Angle(' },
      { id: 'optn-unitv', shortcut: '7', label: 'Unit Vector UnitV(' },
    ];
  }
  return [
    { id: 'optn-gcd', shortcut: '1', label: 'GCD(a, b)' },
    { id: 'optn-lcm', shortcut: '2', label: 'LCM(a, b)' },
    { id: 'optn-arg', shortcut: '3', label: 'Arg(z)' },
    { id: 'optn-conjg', shortcut: '4', label: 'Conjg(z)' },
    { id: 'optn-dotp', shortcut: '5', label: 'DotP(u, v)' },
    { id: 'optn-det', shortcut: '6', label: 'Det(Mat)' },
  ];
}

function getStoTargetVar(keyId: string): VariableName | null {
  switch (keyId) {
    case 'NEG': return 'A';
    case 'DMS': return 'B';
    case 'INV': return 'C';
    case 'SIN': return 'D';
    case 'COS': return 'E';
    case 'TAN': return 'F';
    case 'LPAREN': return 'x';
    case 'RPAREN': return 'y';
    case 'SD': return 'z';
    case 'MPLUS': return 'M';
    default: return null;
  }
}

export function pressCalculatorKey(
  state: CalculatorState,
  keyId: string,
  now: number = Date.now(),
): CalculatorState {
  const usedModifier = state.modifier;
  const withMeta = (next: CalculatorState): CalculatorState => ({
    ...next,
    revision: state.revision + 1,
    keyTrail: appendTrail(state, keyId, usedModifier, now),
    lastPressedKeyId: keyId,
    lastPressedAt: now,
  });

  // 1) Pure modifier toggles (SHIFT, ALPHA, STO)
  if (keyId === 'SHIFT') {
    return withMeta({
      ...state,
      modifier: state.modifier === 'shift' ? 'none' : 'shift',
    });
  }
  if (keyId === 'ALPHA') {
    return withMeta({
      ...state,
      modifier: state.modifier === 'alpha' ? 'none' : 'alpha',
    });
  }
  if (keyId === 'STO' && state.modifier === 'none') {
    return withMeta({ ...state, modifier: 'sto' });
  }
  if (keyId === 'STO' && state.modifier === 'shift') {
    return withMeta({
      ...state,
      modifier: 'none',
      screen: { kind: 'variable-view', selectedIndex: 0 },
    });
  }

  // Handle pending STO -> Variable (fx-580VN X authentic: STO then A..F/x/y/z/M)
  if (state.modifier === 'sto') {
    const varName = getStoTargetVar(keyId);
    if (varName) {
      let valToStore: Scalar | null = null;
      if (state.screen.kind === 'expression') {
        if (state.screen.resultRaw && isScalar(state.screen.resultRaw)) {
          valToStore = state.screen.resultRaw;
        } else if (!isEditorEmpty(state.screen.editor)) {
          const evaluated = evaluateCurrentExpression(state, state.screen.editor, false);
          if (
            evaluated.screen.kind === 'expression' &&
            evaluated.screen.resultRaw &&
            isScalar(evaluated.screen.resultRaw)
          ) {
            valToStore = evaluated.screen.resultRaw;
          }
        }
      } else if (isScalar(state.memory.ans)) {
        valToStore = state.memory.ans;
      }
      if (valToStore) {
        return withMeta({
          ...state,
          modifier: 'none',
          memory: {
            ...state.memory,
            variables: { ...state.memory.variables, [varName]: valToStore },
          },
        });
      }
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // 2) Global navigation keys: ON, MENU / HOME, SETTINGS / SHIFT+MENU, SHIFT+9 RESET
  if (keyId === 'ON') {
    return withMeta({
      ...state,
      modifier: 'none',
      screen: {
        kind: 'expression',
        editor: createEmptyEditor(),
        resultFormat: 'exact',
        engShift: 0,
      },
    });
  }

  if ((keyId === 'MENU' && state.modifier === 'none') || keyId === 'HOME') {
    const entries = state.model === 'fx880btg' ? FX880_HOME_APPS : FX580_MAIN_MENU;
    const curIdx = Math.max(0, entries.findIndex((e) => e.id === state.mode));
    return withMeta({
      ...state,
      modifier: 'none',
      screen: { kind: 'mode-grid', selectedIndex: curIdx },
    });
  }

  if ((keyId === 'MENU' && state.modifier === 'shift') || keyId === 'SETTINGS') {
    return withMeta({
      ...state,
      modifier: 'none',
      screen: {
        kind: 'submenu',
        menuId: 'setup-root',
        title: state.model === 'fx880btg' ? 'Settings' : 'SETUP',
        entries: [
          { id: 'setup-io', shortcut: '1', label: 'Input/Output' },
          { id: 'setup-angle', shortcut: '2', label: 'Angle Unit (D/R/G)' },
          { id: 'setup-numfmt', shortcut: '3', label: 'Number Format' },
        ],
        selectedIndex: 0,
      },
    });
  }

  if (keyId === 'N9' && state.modifier === 'shift' && state.model === 'fx580vnx') {
    return withMeta({
      ...state,
      modifier: 'none',
      screen: {
        kind: 'submenu',
        menuId: 'reset-menu',
        title: 'Reset',
        entries: [
          { id: 'reset-setup', shortcut: '1', label: 'Setup Data' },
          { id: 'reset-mem', shortcut: '2', label: 'Memory' },
          { id: 'reset-all', shortcut: '3', label: 'Initialize All' },
        ],
        selectedIndex: 0,
      },
    });
  }

  // fx-880BTG VARIABLE key
  if (keyId === 'VARIABLE') {
    const storingValue =
      state.modifier === 'shift' && isScalar(state.memory.ans)
        ? state.memory.ans
        : undefined;
    return withMeta({
      ...state,
      modifier: 'none',
      screen: { kind: 'variable-view', selectedIndex: 0, storingValue },
    });
  }

  // fx-880BTG FORMAT key
  if (keyId === 'FORMAT' && state.modifier === 'none') {
    return withMeta({
      ...state,
      modifier: 'none',
      screen: {
        kind: 'submenu',
        menuId: 'format-menu',
        title: 'FORMAT Result',
        entries: [
          { id: 'exact', shortcut: '1', label: 'Standard (Exact)' },
          { id: 'decimal', shortcut: '2', label: 'Decimal' },
          { id: 'mixed', shortcut: '3', label: 'Mixed Fraction' },
          { id: 'dms', shortcut: '4', label: 'Sexagesimal °′″' },
          { id: 'fact', shortcut: '5', label: 'Prime Factor' },
          { id: 'eng', shortcut: '6', label: 'ENG Notation' },
          { id: 'polar', shortcut: '7', label: 'Complex r∠θ' },
          { id: 'rect', shortcut: '8', label: 'Complex a+bi' },
        ],
        selectedIndex: 0,
      },
    });
  }

  // Screen-specific handlers
  const scr = state.screen;

  // --- ERROR SCREEN ---
  if (scr.kind === 'error') {
    if (keyId === 'AC' || keyId === 'LEFT' || keyId === 'RIGHT' || keyId === 'BACK') {
      return withMeta({ ...state, modifier: 'none', screen: scr.returnScreen });
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // --- MODE GRID (MENU / HOME) ---
  if (scr.kind === 'mode-grid') {
    const entries = state.model === 'fx880btg' ? FX880_HOME_APPS : FX580_MAIN_MENU;
    const total = entries.length;
    if (keyId === 'RIGHT') {
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'mode-grid', selectedIndex: (scr.selectedIndex + 1) % total } });
    }
    if (keyId === 'LEFT') {
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'mode-grid', selectedIndex: (scr.selectedIndex + total - 1) % total } });
    }
    if (keyId === 'DOWN') {
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'mode-grid', selectedIndex: (scr.selectedIndex + 4) % total } });
    }
    if (keyId === 'UP') {
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'mode-grid', selectedIndex: (scr.selectedIndex + total - 4) % total } });
    }
    if (keyId === 'EXE' || keyId === 'OK') {
      const sel = entries[scr.selectedIndex];
      return withMeta(enterMode(state, (sel?.id ?? 'calculate') as CalcMode));
    }
    if (keyId === 'AC' || keyId === 'BACK') {
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 } });
    }
    // Direct shortcuts on fx-580VN X (1..9, A=NEG, B=DMS, C=INV)
    const shortcutMap: Record<string, string> = {
      N1: '1', N2: '2', N3: '3', N4: '4', N5: '5', N6: '6', N7: '7', N8: '8', N9: '9',
      NEG: 'A', DMS: 'B', INV: 'C',
    };
    const sc = shortcutMap[keyId];
    if (sc) {
      const match = entries.find((e) => e.shortcut === sc);
      if (match) return withMeta(enterMode(state, match.id as CalcMode));
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // --- SUBMENU ---
  if (scr.kind === 'submenu') {
    if (keyId === 'DOWN') {
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { ...scr, selectedIndex: (scr.selectedIndex + 1) % scr.entries.length },
      });
    }
    if (keyId === 'UP') {
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { ...scr, selectedIndex: (scr.selectedIndex + scr.entries.length - 1) % scr.entries.length },
      });
    }
    if (keyId === 'EXE' || keyId === 'OK') {
      const entry = scr.entries[scr.selectedIndex];
      return withMeta(entry ? handleSubmenuSelect({ ...state, modifier: 'none' }, scr.menuId, entry) : state);
    }
    if (keyId === 'AC' || keyId === 'BACK') {
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
      });
    }
    const digit = digitCharFromKey(keyId);
    if (digit) {
      const match = scr.entries.find((e) => e.shortcut === digit);
      if (match) {
        return withMeta(handleSubmenuSelect({ ...state, modifier: 'none' }, scr.menuId, match));
      }
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // --- COEFF GRID (Equations, Systems, Inequalities, Ratio) ---
  if (scr.kind === 'coeff-grid') {
    const g = { ...scr.grid, cells: [...scr.grid.cells] };
    const total = g.rows * g.cols;
    const commitCell = () => {
      if (g.isEditingCell) {
        g.cells[g.activeIndex] = g.editingText.trim() || '0';
        g.editingText = '';
        g.isEditingCell = false;
      }
    };
    if (keyId === 'AC') {
      g.cells[g.activeIndex] = '0';
      g.editingText = '';
      g.isEditingCell = false;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'coeff-grid', grid: g } });
    }
    if (keyId === 'DEL') {
      if (g.isEditingCell) {
        g.editingText = g.editingText.slice(0, -1);
      } else {
        g.cells[g.activeIndex] = '0';
      }
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'coeff-grid', grid: g } });
    }
    if (keyId === 'RIGHT') {
      commitCell();
      g.activeIndex = (g.activeIndex + 1) % total;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'coeff-grid', grid: g } });
    }
    if (keyId === 'LEFT') {
      commitCell();
      g.activeIndex = (g.activeIndex + total - 1) % total;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'coeff-grid', grid: g } });
    }
    if (keyId === 'DOWN') {
      commitCell();
      g.activeIndex = (g.activeIndex + g.cols) % total;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'coeff-grid', grid: g } });
    }
    if (keyId === 'UP') {
      commitCell();
      g.activeIndex = (g.activeIndex + total - g.cols) % total;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'coeff-grid', grid: g } });
    }
    if (keyId === 'EXE' || keyId === 'OK') {
      if (g.isEditingCell) {
        commitCell();
        if (g.activeIndex < total - 1) {
          g.activeIndex += 1;
          return withMeta({ ...state, modifier: 'none', screen: { kind: 'coeff-grid', grid: g } });
        }
        return withMeta(solveGrid({ ...state, modifier: 'none' }, g));
      }
      return withMeta(solveGrid({ ...state, modifier: 'none' }, g));
    }
    const ch = digitCharFromKey(keyId);
    if (ch) {
      g.editingText = g.isEditingCell ? g.editingText + ch : ch;
      g.isEditingCell = true;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'coeff-grid', grid: g } });
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // --- RESULT LIST (Polynomial / System / Inequality / Stat Results) ---
  if (scr.kind === 'result-list') {
    if (keyId === 'DOWN' || keyId === 'RIGHT') {
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { ...scr, selectedIndex: (scr.selectedIndex + 1) % Math.max(1, scr.entries.length) },
      });
    }
    if (keyId === 'UP' || keyId === 'LEFT') {
      const n = Math.max(1, scr.entries.length);
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { ...scr, selectedIndex: (scr.selectedIndex + n - 1) % n },
      });
    }
    if (keyId === 'SD' || (keyId === 'FORMAT' && state.modifier === 'shift')) {
      const nextFmt: DisplayFormat = scr.resultFormat === 'exact' ? 'decimal' : 'exact';
      const entries = scr.entries.map((e) => {
        if (!e.rawValue) return e;
        const fmt = formatMathValue(e.rawValue, state.context, nextFmt);
        return {
          ...e,
          valueText: fmt.displayText,
          displayNode: fmt.displayNode,
          latex: `${e.label} ${fmt.latex}`,
        };
      });
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { ...scr, entries, resultFormat: nextFmt },
      });
    }
    if (keyId === 'EXE' || keyId === 'OK' || keyId === 'AC' || keyId === 'BACK') {
      if (scr.returnGrid) {
        return withMeta({ ...state, modifier: 'none', screen: { kind: 'coeff-grid', grid: scr.returnGrid } });
      }
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
      });
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // --- TABLE SETUP & TABLE VIEW ---
  if (scr.kind === 'table-setup') {
    const setup = { ...scr.setup };
    if (setup.step === 'fx' || setup.step === 'gx') {
      if (keyId === 'EXE' || keyId === 'OK') {
        if (setup.step === 'fx') {
          setup.step = 'gx';
          return withMeta({ ...state, modifier: 'none', screen: { kind: 'table-setup', setup } });
        }
        setup.step = 'range';
        return withMeta({ ...state, modifier: 'none', screen: { kind: 'table-setup', setup } });
      }
      // Delegate typing into fxEditor or gxEditor via expression editing helper
      const curEd = setup.step === 'fx' ? setup.fxEditor : setup.gxEditor;
      const edited = applyKeyToEditor(curEd, keyId, state.modifier, state.model);
      if (setup.step === 'fx') setup.fxEditor = edited;
      else setup.gxEditor = edited;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'table-setup', setup } });
    }
    // Range step (Start / End / Step)
    const commitRange = () => {
      if (setup.editingText !== '') {
        if (setup.activeRangeField === 0) setup.start = setup.editingText;
        else if (setup.activeRangeField === 1) setup.end = setup.editingText;
        else setup.stepVal = setup.editingText;
        setup.editingText = '';
      }
    };
    if (keyId === 'DOWN') {
      commitRange();
      setup.activeRangeField = ((setup.activeRangeField + 1) % 3) as 0 | 1 | 2;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'table-setup', setup } });
    }
    if (keyId === 'UP') {
      commitRange();
      setup.activeRangeField = ((setup.activeRangeField + 2) % 3) as 0 | 1 | 2;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'table-setup', setup } });
    }
    if (keyId === 'DEL') {
      setup.editingText = setup.editingText.slice(0, -1);
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'table-setup', setup } });
    }
    if (keyId === 'EXE' || keyId === 'OK') {
      if (setup.editingText !== '') {
        commitRange();
        if (setup.activeRangeField < 2) {
          setup.activeRangeField = (setup.activeRangeField + 1) as 0 | 1 | 2;
          return withMeta({ ...state, modifier: 'none', screen: { kind: 'table-setup', setup } });
        }
      }
      try {
        const startS = evaluateSimpleScalarExpr(setup.start, state.context, state.memory);
        const endS = evaluateSimpleScalarExpr(setup.end, state.context, state.memory);
        const stepS = evaluateSimpleScalarExpr(setup.stepVal, state.context, state.memory);
        const gxSlot = isEditorEmpty(setup.gxEditor) ? null : setup.gxEditor.root;
        const rows = buildFunctionTable(
          setup.fxEditor.root,
          gxSlot,
          startS,
          endS,
          stepS,
          state.context,
          state.memory,
        );
        return withMeta({
          ...state,
          modifier: 'none',
          screen: {
            kind: 'table-view',
            setup,
            view: {
              fxExpr: slotToPlainText(setup.fxEditor.root),
              gxExpr: gxSlot ? slotToPlainText(gxSlot) : '',
              rows,
              selectedRow: 0,
              selectedCol: 0,
            },
          },
        });
      } catch (err) {
        const code = err instanceof CalcError ? err.code : 'Range ERROR';
        return withMeta({
          ...state,
          modifier: 'none',
          screen: { kind: 'error', code, returnScreen: scr },
        });
      }
    }
    const ch = digitCharFromKey(keyId);
    if (ch) {
      setup.editingText += ch;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'table-setup', setup } });
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  if (scr.kind === 'table-view') {
    const n = Math.max(1, scr.view.rows.length);
    if (keyId === 'DOWN') {
      return withMeta({ ...state, modifier: 'none', screen: { ...scr, view: { ...scr.view, selectedRow: (scr.view.selectedRow + 1) % n } } });
    }
    if (keyId === 'UP') {
      return withMeta({ ...state, modifier: 'none', screen: { ...scr, view: { ...scr.view, selectedRow: (scr.view.selectedRow + n - 1) % n } } });
    }
    if (keyId === 'AC' || keyId === 'BACK') {
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'table-setup', setup: { ...scr.setup, step: 'fx' } } });
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // --- SOLVE PROMPT (SHIFT+CALC) ---
  if (scr.kind === 'solve-prompt') {
    if (keyId === 'AC' || keyId === 'BACK') {
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { kind: 'expression', editor: scr.editor, resultFormat: 'exact', engShift: 0 },
      });
    }
    if (scr.step === 'guess') {
      if (keyId === 'DEL') {
        return withMeta({ ...state, modifier: 'none', screen: { ...scr, initialGuess: scr.initialGuess.slice(0, -1) } });
      }
      if (keyId === 'EXE' || keyId === 'OK') {
        const guessScalar = evaluateSimpleScalarExpr(scr.initialGuess || '0', state.context, state.memory);
        const solved = solveEquationNumerical(scr.editor.root, scr.variable, guessScalar, state.context, state.memory);
        const nextMem =
          solved.ok && solved.root
            ? {
                ...state.memory,
                ans: solved.root,
                variables: { ...state.memory.variables, [scr.variable]: solved.root },
              }
            : state.memory;
        return withMeta({
          ...state,
          modifier: 'none',
          memory: nextMem,
          screen: { ...scr, step: 'result', result: solved },
        });
      }
      const ch = digitCharFromKey(keyId);
      if (ch) {
        return withMeta({ ...state, modifier: 'none', screen: { ...scr, initialGuess: scr.initialGuess + ch } });
      }
    } else if (keyId === 'EXE' || keyId === 'OK') {
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { ...scr, step: 'guess', initialGuess: '' },
      });
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // --- CALC PROMPT ---
  if (scr.kind === 'calc-prompt') {
    if (keyId === 'AC' || keyId === 'BACK') {
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { kind: 'expression', editor: scr.editor, resultFormat: 'exact', engShift: 0 },
      });
    }
    if (keyId === 'DEL') {
      return withMeta({ ...state, modifier: 'none', screen: { ...scr, inputText: scr.inputText.slice(0, -1) } });
    }
    if (keyId === 'EXE' || keyId === 'OK') {
      const v = scr.vars[scr.varIndex];
      const val = evaluateSimpleScalarExpr(scr.inputText || '0', state.context, state.memory);
      const nextVars = { ...state.memory.variables, [v]: val };
      const nextState = { ...state, modifier: 'none' as const, memory: { ...state.memory, variables: nextVars } };
      if (scr.varIndex + 1 < scr.vars.length) {
        const nextVar = scr.vars[scr.varIndex + 1];
        return withMeta({
          ...nextState,
          screen: {
            ...scr,
            varIndex: scr.varIndex + 1,
            inputText: formatMathValue(nextVars[nextVar], state.context, 'decimal').displayText,
          },
        });
      }
      return withMeta(evaluateCurrentExpression(nextState, scr.editor, false));
    }
    const ch = digitCharFromKey(keyId);
    if (ch) {
      return withMeta({ ...state, modifier: 'none', screen: { ...scr, inputText: scr.inputText + ch } });
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // --- MATRIX / VECTOR EDITOR ---
  if (scr.kind === 'matrix-vector-editor') {
    const mv = { ...scr.mv, cells: [...scr.mv.cells] };
    const total = mv.rows * mv.cols;
    const saveToMemory = (): CalculatorState['memory'] => {
      const parsed = mv.cells.map((c) => {
        try {
          return evaluateSimpleScalarExpr(c || '0', state.context, state.memory);
        } catch {
          return scalarZero;
        }
      });
      if (mv.kind === 'matrix') {
        const rows: Scalar[][] = [];
        for (let r = 0; r < mv.rows; r += 1) {
          rows.push(parsed.slice(r * mv.cols, (r + 1) * mv.cols));
        }
        return {
          ...state.memory,
          matrices: { ...state.memory.matrices, [mv.slotName]: rows },
        };
      }
      return {
        ...state.memory,
        vectors: { ...state.memory.vectors, [mv.slotName]: parsed },
      };
    };
    const commitCell = () => {
      if (mv.isEditingCell) {
        mv.cells[mv.activeIndex] = mv.editingText.trim() || '0';
        mv.editingText = '';
        mv.isEditingCell = false;
      }
    };
    if (keyId === 'AC' || keyId === 'BACK') {
      commitCell();
      return withMeta({
        ...state,
        modifier: 'none',
        memory: saveToMemory(),
        screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
      });
    }
    if (keyId === 'DEL') {
      mv.editingText = mv.isEditingCell ? mv.editingText.slice(0, -1) : '';
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'matrix-vector-editor', mv } });
    }
    if (keyId === 'RIGHT') {
      commitCell();
      mv.activeIndex = (mv.activeIndex + 1) % total;
      return withMeta({ ...state, modifier: 'none', memory: saveToMemory(), screen: { kind: 'matrix-vector-editor', mv } });
    }
    if (keyId === 'LEFT') {
      commitCell();
      mv.activeIndex = (mv.activeIndex + total - 1) % total;
      return withMeta({ ...state, modifier: 'none', memory: saveToMemory(), screen: { kind: 'matrix-vector-editor', mv } });
    }
    if (keyId === 'EXE' || keyId === 'OK') {
      commitCell();
      mv.activeIndex = (mv.activeIndex + 1) % total;
      return withMeta({ ...state, modifier: 'none', memory: saveToMemory(), screen: { kind: 'matrix-vector-editor', mv } });
    }
    const ch = digitCharFromKey(keyId);
    if (ch) {
      mv.editingText = mv.isEditingCell ? mv.editingText + ch : ch;
      mv.isEditingCell = true;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'matrix-vector-editor', mv } });
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // --- STAT EDITOR ---
  if (scr.kind === 'stat-editor') {
    const st: StatEditorState = {
      ...scr.stat,
      rows: scr.stat.rows.map((r) => ({ ...r })),
    };
    const commitStatCell = () => {
      if (!st.isEditingCell) return;
      const row = st.rows[st.activeRow];
      if (st.activeCol === 0) row.x = st.editingText.trim();
      else if (st.kind === '1-var') row.freq = st.editingText.trim() || '1';
      else row.y = st.editingText.trim();
      st.editingText = '';
      st.isEditingCell = false;
      if (st.activeRow === st.rows.length - 1 && row.x !== '') {
        st.rows.push({ x: '', y: '', freq: '1' });
      }
    };
    if (keyId === 'OPTN' || keyId === 'TOOLS' || keyId === 'AC') {
      commitStatCell();
      try {
        const validRows = st.rows.filter((r) => r.x.trim() !== '');
        if (st.kind === '1-var') {
          const parsed = validRows.map((r) => ({
            x: evaluateSimpleScalarExpr(r.x, state.context, state.memory),
            freq: evaluateSimpleScalarExpr(r.freq || '1', state.context, state.memory),
          }));
          const sum = computeStat1Var(parsed, true, state.context);
          const mk = (lbl: string, s: Scalar): ResultListEntry => {
            const f = formatMathValue(s, state.context, 'decimal');
            return { label: lbl, valueText: f.displayText, latex: `${lbl} ${f.latex}`, rawValue: s };
          };
          return withMeta({
            ...state,
            modifier: 'none',
            screen: {
              kind: 'result-list',
              title: '1-Variable Stats',
              entries: [
                mk('x̄ =', sum.mean),
                mk('Σx =', sum.sumX),
                mk('Σx² =', sum.sumX2),
                mk('σx =', sum.popStd),
                mk('sx =', sum.sampleStd),
                mk('n =', scalarFromNumber(sum.n)),
                mk('Min =', sum.minX),
                mk('Q1 =', sum.q1),
                mk('Med =', sum.med),
                mk('Q3 =', sum.q3),
                mk('Max =', sum.maxX),
              ],
              selectedIndex: 0,
              resultFormat: 'decimal',
            },
          });
        }
        const parsed2 = validRows.map((r) => ({
          x: evaluateSimpleScalarExpr(r.x, state.context, state.memory),
          y: evaluateSimpleScalarExpr(r.y || '0', state.context, state.memory),
        }));
        const reg = computeStat2Var(parsed2, st.kind, state.context);
        const mk = (lbl: string, s: Scalar): ResultListEntry => {
          const f = formatMathValue(s, state.context, 'decimal');
          return { label: lbl, valueText: f.displayText, latex: `${lbl} ${f.latex}`, rawValue: s };
        };
        const entries: ResultListEntry[] = [mk('a =', reg.a), mk('b =', reg.b)];
        if (reg.c) entries.push(mk('c =', reg.c));
        if (reg.r) entries.push(mk('r =', reg.r));
        if (reg.r2) entries.push(mk('r² =', reg.r2));
        return withMeta({
          ...state,
          modifier: 'none',
          screen: {
            kind: 'result-list',
            title: st.kind === 'linear' ? 'Reg y=a+bx' : 'Reg y=a+bx+cx²',
            entries,
            selectedIndex: 0,
            resultFormat: 'decimal',
          },
        });
      } catch (err) {
        const code = err instanceof CalcError ? err.code : 'Math ERROR';
        return withMeta({ ...state, modifier: 'none', screen: { kind: 'error', code, returnScreen: scr } });
      }
    }
    if (keyId === 'DOWN') {
      commitStatCell();
      st.activeRow = Math.min(st.rows.length - 1, st.activeRow + 1);
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'stat-editor', stat: st } });
    }
    if (keyId === 'UP') {
      commitStatCell();
      st.activeRow = Math.max(0, st.activeRow - 1);
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'stat-editor', stat: st } });
    }
    if (keyId === 'LEFT' || keyId === 'RIGHT') {
      commitStatCell();
      st.activeCol = st.activeCol === 0 ? 1 : 0;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'stat-editor', stat: st } });
    }
    if (keyId === 'EXE' || keyId === 'OK') {
      commitStatCell();
      st.activeRow = Math.min(st.rows.length - 1, st.activeRow + 1);
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'stat-editor', stat: st } });
    }
    if (keyId === 'DEL') {
      st.editingText = st.editingText.slice(0, -1);
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'stat-editor', stat: st } });
    }
    const ch = digitCharFromKey(keyId);
    if (ch) {
      st.editingText = st.isEditingCell ? st.editingText + ch : ch;
      st.isEditingCell = true;
      return withMeta({ ...state, modifier: 'none', screen: { kind: 'stat-editor', stat: st } });
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // --- VARIABLE VIEW (fx-880BTG VARIABLE / fx-580VN X RECALL) ---
  if (scr.kind === 'variable-view') {
    const names: readonly VariableName[] = ['A', 'B', 'C', 'D', 'E', 'F', 'x', 'y', 'z', 'M'];
    if (keyId === 'DOWN') {
      return withMeta({ ...state, modifier: 'none', screen: { ...scr, selectedIndex: (scr.selectedIndex + 1) % names.length } });
    }
    if (keyId === 'UP') {
      return withMeta({ ...state, modifier: 'none', screen: { ...scr, selectedIndex: (scr.selectedIndex + names.length - 1) % names.length } });
    }
    if (keyId === 'EXE' || keyId === 'OK') {
      const v = names[scr.selectedIndex];
      if (scr.storingValue) {
        return withMeta({
          ...state,
          modifier: 'none',
          memory: { ...state.memory, variables: { ...state.memory.variables, [v]: scr.storingValue } },
          screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
        });
      }
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { kind: 'expression', editor: insertToken(createEmptyEditor(), v), resultFormat: 'exact', engShift: 0 },
      });
    }
    if (keyId === 'AC' || keyId === 'BACK') {
      return withMeta({
        ...state,
        modifier: 'none',
        screen: { kind: 'expression', editor: createEmptyEditor(), resultFormat: 'exact', engShift: 0 },
      });
    }
    return withMeta({ ...state, modifier: 'none' });
  }

  // ===========================================================================
  // MAIN EXPRESSION SCREEN (Calculate / Complex / Base-N / Matrix / Vector / Verify)
  // ===========================================================================
  if (scr.kind === 'expression') {
    // Base-N quick radix switches (DEC/HEX/BIN/OCT via x²/x^□/log□/ln)
    if (state.mode === 'base-n') {
      const radixMap: Record<string, BaseNRadix> = {
        SQ: 'DEC',
        POW: 'HEX',
        LOG_BASE: 'BIN',
        LN: 'OCT',
      };
      if (state.modifier === 'none' && radixMap[keyId]) {
        const nextRadix = radixMap[keyId];
        const nextCtx = { ...state.context, baseRadix: nextRadix };
        const nextResult = scr.resultRaw
          ? formatMathValue(scr.resultRaw, nextCtx, 'exact')
          : scr.result;
        return withMeta({
          ...state,
          context: nextCtx,
          screen: { ...scr, result: nextResult },
        });
      }
    }

    // OPTN / CATALOG / TOOLS
    if (keyId === 'OPTN' || keyId === 'CATALOG' || keyId === 'TOOLS') {
      const entries = buildOptnMenu(state);
      return withMeta({
        ...state,
        modifier: 'none',
        screen: {
          kind: 'submenu',
          menuId: 'optn-menu',
          title: keyId === 'CATALOG' ? 'CATALOG' : keyId === 'TOOLS' ? 'TOOLS' : 'OPTN',
          entries,
          selectedIndex: 0,
        },
      });
    }

    // CALC & SHIFT+CALC (SOLVE)
    if (keyId === 'CALC') {
      if (state.modifier === 'shift') {
        const vars = extractVariables(scr.editor.root);
        const targetVar: VariableName = vars.includes('x') ? 'x' : (vars[0] ?? 'x');
        const curGuess = formatMathValue(state.memory.variables[targetVar], state.context, 'decimal').displayText;
        return withMeta({
          ...state,
          modifier: 'none',
          screen: {
            kind: 'solve-prompt',
            variable: targetVar,
            editor: scr.editor,
            initialGuess: curGuess,
            step: 'guess',
          },
        });
      }
      if (state.modifier === 'none') {
        const vars = extractVariables(scr.editor.root);
        if (vars.length === 0) {
          return withMeta(evaluateCurrentExpression({ ...state, modifier: 'none' }, scr.editor, false));
        }
        const firstVar = vars[0];
        return withMeta({
          ...state,
          modifier: 'none',
          screen: {
            kind: 'calc-prompt',
            editor: scr.editor,
            vars,
            varIndex: 0,
            inputText: formatMathValue(state.memory.variables[firstVar], state.context, 'decimal').displayText,
          },
        });
      }
    }

    // Result formatting toggles when result is displayed: S⇔D, SHIFT+S⇔D (mixed), SHIFT+DMS (FACT), DMS, ENG
    if (scr.resultRaw) {
      if (
        (keyId === 'SD' && state.modifier === 'none') ||
        (keyId === 'FORMAT' && state.modifier === 'shift')
      ) {
        const nextFmt: DisplayFormat = scr.resultFormat === 'decimal' ? 'exact' : 'decimal';
        const formatted = formatMathValue(scr.resultRaw, state.context, nextFmt, 0);
        return withMeta({
          ...state,
          modifier: 'none',
          screen: { ...scr, result: formatted, resultFormat: nextFmt, engShift: 0 },
        });
      }
      if (keyId === 'SD' && state.modifier === 'shift') {
        const nextFmt: DisplayFormat = scr.resultFormat === 'mixed' ? 'exact' : 'mixed';
        const formatted = formatMathValue(scr.resultRaw, state.context, nextFmt, 0);
        return withMeta({
          ...state,
          modifier: 'none',
          screen: { ...scr, result: formatted, resultFormat: nextFmt, engShift: 0 },
        });
      }
      if (keyId === 'DMS' && state.modifier === 'shift') {
        const formatted = formatMathValue(scr.resultRaw, state.context, 'fact', 0);
        return withMeta({
          ...state,
          modifier: 'none',
          screen: { ...scr, result: formatted, resultFormat: 'fact', engShift: 0 },
        });
      }
      if (keyId === 'DMS' && state.modifier === 'none' && scr.result) {
        const nextFmt: DisplayFormat = scr.resultFormat === 'dms' ? 'decimal' : 'dms';
        const formatted = formatMathValue(scr.resultRaw, state.context, nextFmt, 0);
        return withMeta({
          ...state,
          modifier: 'none',
          screen: { ...scr, result: formatted, resultFormat: nextFmt, engShift: 0 },
        });
      }
      if (keyId === 'ENG' && state.modifier === 'none' && state.mode !== 'complex') {
        const nextShift = scr.resultFormat === 'eng' ? scr.engShift - 1 : 0;
        const formatted = formatMathValue(scr.resultRaw, state.context, 'eng', nextShift);
        return withMeta({
          ...state,
          modifier: 'none',
          screen: { ...scr, result: formatted, resultFormat: 'eng', engShift: nextShift },
        });
      }
    }

    // M+ / M- independent memory
    if (keyId === 'MPLUS' && state.modifier !== 'alpha') {
      let currentVal: MathValue | null = scr.resultRaw ?? null;
      if (!currentVal && !isEditorEmpty(scr.editor)) {
        const ev = evaluateCurrentExpression({ ...state, modifier: 'none' }, scr.editor, false);
        if (ev.screen.kind === 'expression' && ev.screen.resultRaw) {
          currentVal = ev.screen.resultRaw;
        }
      }
      if (currentVal && isScalar(currentVal)) {
        const delta = state.modifier === 'shift' ? valNeg(currentVal) : currentVal;
        const nextM = requireScalar(valAdd(state.memory.variables.M, delta, state.context));
        return withMeta({
          ...state,
          modifier: 'none',
          memory: {
            ...state.memory,
            variables: { ...state.memory.variables, M: nextM },
          },
        });
      }
      return withMeta({ ...state, modifier: 'none' });
    }

    // EXE / = evaluate!
    if (keyId === 'EXE' || keyId === 'OK') {
      const forceDecimal = state.modifier === 'shift';
      return withMeta(evaluateCurrentExpression({ ...state, modifier: 'none' }, scr.editor, forceDecimal));
    }

    // AC clears expression
    if (keyId === 'AC') {
      return withMeta({
        ...state,
        modifier: 'none',
        screen: {
          kind: 'expression',
          editor: createEmptyEditor(),
          resultFormat: 'exact',
          engShift: 0,
        },
      });
    }

    // History scroll with UP/DOWN when cursor didn't navigate vertically inside a template
    if (keyId === 'UP') {
      const up = moveUp(scr.editor);
      if (up.handled) {
        return withMeta({ ...state, modifier: 'none', screen: { ...scr, editor: up.state } });
      }
      if (state.history.length > 0) {
        const nextIdx = Math.max(0, (state.historyCursor < 0 ? state.history.length : state.historyCursor) - 1);
        const item = state.history[nextIdx];
        if (item) {
          return withMeta({
            ...state,
            modifier: 'none',
            historyCursor: nextIdx,
            screen: {
              kind: 'expression',
              editor: item.editor,
              result: item.result,
              resultRaw: item.resultRaw,
              resultFormat: item.result.format,
              engShift: 0,
              exprLatex: item.exprLatex,
            },
          });
        }
      }
      return withMeta({ ...state, modifier: 'none' });
    }

    if (keyId === 'DOWN') {
      const dn = moveDown(scr.editor);
      if (dn.handled) {
        return withMeta({ ...state, modifier: 'none', screen: { ...scr, editor: dn.state } });
      }
      if (state.history.length > 0 && state.historyCursor >= 0 && state.historyCursor < state.history.length - 1) {
        const nextIdx = state.historyCursor + 1;
        const item = state.history[nextIdx];
        if (item) {
          return withMeta({
            ...state,
            modifier: 'none',
            historyCursor: nextIdx,
            screen: {
              kind: 'expression',
              editor: item.editor,
              result: item.result,
              resultRaw: item.resultRaw,
              resultFormat: item.result.format,
              engShift: 0,
              exprLatex: item.exprLatex,
            },
          });
        }
      }
      return withMeta({ ...state, modifier: 'none' });
    }

    // Authentic ClassWiz Ans-continuation: pressing binary operator right after a result starts with `Ans + ...`!
    const isBinaryOp =
      state.modifier === 'none' &&
      (keyId === 'ADD' || keyId === 'SUB' || keyId === 'MUL' || keyId === 'DIV' || keyId === 'SQ' || keyId === 'POW' || keyId === 'INV');

    let workingEditor = scr.editor;
    if (scr.result && keyId !== 'LEFT' && keyId !== 'RIGHT' && keyId !== 'DEL') {
      workingEditor = isBinaryOp
        ? insertToken(createEmptyEditor(), 'Ans')
        : createEmptyEditor();
    }

    const nextEditor = applyKeyToEditor(workingEditor, keyId, state.modifier, state.model, state.mode);
    return withMeta({
      ...state,
      modifier: 'none',
      screen: {
        kind: 'expression',
        editor: nextEditor,
        result: undefined,
        resultRaw: undefined,
        resultFormat: 'exact',
        engShift: 0,
      },
    });
  }

  return withMeta({ ...state, modifier: 'none' });
}

function applyKeyToEditor(
  editor: EditorState,
  keyId: string,
  modifier: ModifierState,
  model: CalculatorModel,
  mode: CalcMode = 'calculate',
): EditorState {
  if (keyId === 'LEFT') return moveLeft(editor);
  if (keyId === 'RIGHT') return moveRight(editor);
  if (keyId === 'DEL') return deleteBackward(editor);

  // fx-880BTG SHIFT secondary letters/constants on numpad
  if (model === 'fx880btg' && modifier === 'shift') {
    const map880: Record<string, string> = {
      N7: 'π', N8: 'e', N9: 'i',
      N4: 'A', N5: 'B', N6: 'C',
      N1: 'D', N2: 'E', N3: 'F',
      N0: 'x', DOT: 'y', EXP10: 'z',
      LPAREN: '=', RPAREN: ',',
      MUL: 'P', DIV: 'C',
      ADD: 'Pol(', SUB: 'Rec(',
      ANS: '%',
      SIN: 'sin⁻¹(', COS: 'cos⁻¹(', TAN: 'tan⁻¹(',
      SQ: 'log(', LOG_BASE: 'ln(',
      ABS: '!', ENG: '∠',
    };
    if (keyId === 'FRAC') return insertTemplate(editor, 'mixedFraction');
    if (keyId === 'SQRT') return insertTemplate(editor, 'cubeRoot');
    if (keyId === 'POW') return insertTemplate(editor, 'nthRoot');
    if (keyId === 'NEG') return insertTemplate(editor, 'reciprocal');
    if (keyId === 'VAR_X') return insertTemplate(editor, 'sum');
    if (keyId === 'INTEGRAL') return insertTemplate(editor, 'derivative');
    if (map880[keyId]) return insertToken(editor, map880[keyId]);
  }

  // fx-580VN X SHIFT actions
  if (modifier === 'shift') {
    if (keyId === 'FRAC') return insertTemplate(editor, 'mixedFraction');
    if (keyId === 'SQRT') return insertTemplate(editor, 'cubeRoot');
    if (keyId === 'SQ') return insertTemplate(editor, 'cube');
    if (keyId === 'POW') return insertTemplate(editor, 'nthRoot');
    if (keyId === 'LOG_BASE') return insertTemplate(editor, 'pow10');
    if (keyId === 'LN') return insertTemplate(editor, 'expE');
    if (keyId === 'INTEGRAL') return insertTemplate(editor, 'derivative');
    if (keyId === 'VAR_X') return insertTemplate(editor, 'sum');
    if (keyId === 'LPAREN') return insertTemplate(editor, 'abs');
    const shiftTokens: Record<string, string> = {
      NEG: 'log(',
      INV: '!',
      SIN: 'sin⁻¹(',
      COS: 'cos⁻¹(',
      TAN: 'tan⁻¹(',
      ENG: '∠',
      RPAREN: ',',
      MUL: 'P',
      DIV: 'C',
      ADD: 'Pol(',
      SUB: 'Rec(',
      EXP10: 'π',
      ANS: '%',
      DOT: 'Ran#',
      N0: 'Rnd(',
    };
    if (shiftTokens[keyId]) return insertToken(editor, shiftTokens[keyId]);
  }

  // fx-580VN X ALPHA actions (authentic VN: ALPHA+S⇔D = z)
  if (modifier === 'alpha') {
    if (keyId === 'VAR_X') return insertTemplate(editor, 'product');
    const alphaTokens: Record<string, string> = {
      CALC: '=',
      NEG: 'A',
      DMS: 'B',
      INV: 'C',
      SIN: 'D',
      COS: 'E',
      TAN: 'F',
      ENG: 'i',
      LPAREN: 'x',
      RPAREN: 'y',
      SD: 'z',
      MPLUS: 'M',
      EXP10: 'e',
      ANS: 'PreAns',
      MUL: 'GCD(',
      DIV: 'LCM(',
      ADD: 'Int(',
      SUB: 'Intg(',
      DOT: 'RanInt(',
    };
    if (alphaTokens[keyId]) return insertToken(editor, alphaTokens[keyId]);
  }

  // Primary (unmodified) keys
  if (keyId === 'FRAC') return insertTemplate(editor, 'fraction');
  if (keyId === 'SQRT') return insertTemplate(editor, 'sqrt');
  if (keyId === 'SQ') return insertTemplate(editor, 'square');
  if (keyId === 'POW') return insertTemplate(editor, 'power');
  if (keyId === 'INV') return insertTemplate(editor, 'reciprocal');
  if (keyId === 'LOG_BASE') return insertTemplate(editor, 'logBase');
  if (keyId === 'INTEGRAL') return insertTemplate(editor, 'integral');
  if (keyId === 'ABS') return insertTemplate(editor, 'abs');
  if (keyId === 'ENG' && mode === 'complex') return insertToken(editor, 'i');

  const primaryTokens: Record<string, string> = {
    N0: '0', N1: '1', N2: '2', N3: '3', N4: '4',
    N5: '5', N6: '6', N7: '7', N8: '8', N9: '9',
    DOT: '.',
    ADD: '+',
    SUB: '−',
    NEG: '−',
    MUL: '×',
    DIV: '÷',
    LPAREN: '(',
    RPAREN: ')',
    VAR_X: 'x',
    SIN: 'sin(',
    COS: 'cos(',
    TAN: 'tan(',
    LN: 'ln(',
    EXP10: '×10^',
    ANS: 'Ans',
    DMS: '°',
  };
  if (primaryTokens[keyId]) {
    if (keyId === 'EXP10') {
      return insertTemplate(insertToken(editor, '×'), 'pow10');
    }
    return insertToken(editor, primaryTokens[keyId]);
  }
  return editor;
}

/** Extracts clean KaTeX LaTeX from the active calculator screen for 1-click "Dán lên bảng". */
export function getActiveScreenLatex(state: CalculatorState): string | null {
  const s = state.screen;
  if (s.kind === 'expression') {
    const exprTex = s.exprLatex || slotToLatex(s.editor.root);
    if (s.result && exprTex) {
      return `${exprTex} = ${s.result.latex}`;
    }
    if (s.result) return s.result.latex;
    return exprTex || null;
  }
  if (s.kind === 'result-list') {
    if (s.entries.length === 0) return null;
    if (s.entries.length === 1) return s.entries[0].latex;
    return `\\begin{cases} ${s.entries.map((e) => e.latex).join(' \\\\ ')} \\end{cases}`;
  }
  if (s.kind === 'solve-prompt' && s.result?.ok && s.result.root) {
    const f = formatMathValue(s.result.root, state.context, 'decimal');
    return `${s.result.variable} \\approx ${f.latex}`;
  }
  return null;
}

export function clearKeyTrail(state: CalculatorState): CalculatorState {
  return { ...state, revision: state.revision + 1, keyTrail: [] };
}

export function switchCalculatorModel(
  state: CalculatorState,
  model: CalculatorModel,
): CalculatorState {
  if (state.model === model) return state;
  const fresh = createInitialCalculatorState(model);
  return {
    ...fresh,
    revision: state.revision + 1,
    memory: state.memory,
    context: {
      ...fresh.context,
      angleUnit: state.context.angleUnit,
    },
  };
}

// Re-export unused helper reference safeguard
export { createEditorFromText, makeRational, scalarToDec, decToScalar, valSub };
