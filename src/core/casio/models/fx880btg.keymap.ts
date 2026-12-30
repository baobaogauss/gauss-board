import type { CalculatorKeymapManifest, MenuEntry, PhysicalKeyDef } from '../types';
import { tr } from '../../i18n';

// =============================================================================
// GAUSS fx-880BTG — Authentic Vietnamese ClassWiz CW Keymap & HOME App Manifest
// =============================================================================

export const FX880_HOME_APPS: readonly MenuEntry[] = [
  { id: 'calculate', label: 'Calculate', get sublabel() { return tr('Tính toán thường', 'General calc'); }, icon: '+-×÷' },
  { id: 'statistics', label: 'Statistics', get sublabel() { return tr('Thống kê', 'Statistics'); }, icon: 'STAT' },
  { id: 'distribution', label: 'Distribution', get sublabel() { return tr('Phân phối XS', 'Distributions'); }, icon: 'DIST' },
  { id: 'table', label: 'Table', get sublabel() { return tr('Bảng giá trị f(x)', 'f(x) Value table'); }, icon: 'f(x)' },
  { id: 'equation', label: 'Equation', get sublabel() { return tr('PT, Hệ PT & Solver', 'Equations & Solver'); }, icon: 'x=0' },
  { id: 'inequality', label: 'Inequality', get sublabel() { return tr('Bất phương trình', 'Inequalities'); }, icon: 'x>0' },
  { id: 'complex', label: 'Complex', get sublabel() { return tr('Số phức i', 'Complex i'); }, icon: 'a+bi' },
  { id: 'base-n', label: 'Base-N', get sublabel() { return tr('Hệ đếm 2/8/10/16', 'Base 2/8/10/16'); }, icon: '01AB' },
  { id: 'matrix', label: 'Matrix', get sublabel() { return tr('Ma trận 4×4', '4×4 Matrix'); }, icon: '[M]' },
  { id: 'vector', label: 'Vector', get sublabel() { return tr('Vectơ Oxyz', '3D Vectors'); }, icon: '→v' },
  { id: 'ratio', label: 'Ratio', get sublabel() { return tr('Tỉ lệ thức', 'Ratio A:B'); }, icon: 'A:B' },
  { id: 'verify', label: 'Verify', get sublabel() { return tr('Kiểm tra Đ/S', 'True/False check'); }, icon: 'T/F' },
];

export const FX880_KEYS: readonly PhysicalKeyDef[] = [
  // Row 1: Upper CW controls (ON, HOME, D-Pad + OK, SETTINGS, BACK)
  { id: 'ON', primary: 'ON', variant: 'on', row: 1, col: 1 },
  { id: 'HOME', primary: 'HOME', variant: 'home', row: 1, col: 2 },
  { id: 'LEFT', primary: '◀', variant: 'nav', pcKeys: ['ArrowLeft'], row: 1, col: 3 },
  { id: 'UP', primary: '▲', variant: 'nav', pcKeys: ['ArrowUp'], row: 1, col: 4 },
  { id: 'OK', primary: 'OK', variant: 'ok', row: 2, col: 4 },
  { id: 'RIGHT', primary: '▶', variant: 'nav', pcKeys: ['ArrowRight'], row: 1, col: 5 },
  { id: 'SETTINGS', primary: 'SET', variant: 'menu', row: 1, col: 6 },

  // Row 2: CW function bar (SHIFT, VARIABLE, FUNCTION, DOWN, CATALOG, TOOLS, BACK)
  { id: 'SHIFT', primary: 'SHIFT', variant: 'shift', row: 2, col: 1 },
  { id: 'VARIABLE', primary: 'x/VAR', shift: 'STO', variant: 'func', row: 2, col: 2 },
  { id: 'BACK', primary: 'BACK', variant: 'func', row: 2, col: 3 },
  { id: 'DOWN', primary: '▼', variant: 'nav', pcKeys: ['ArrowDown'], row: 2, col: 5 },
  { id: 'CATALOG', primary: 'CATLG', shift: 'TOOLS', variant: 'func', row: 2, col: 6 },

  // Row 3: CW Scientific 1 (6 keys)
  { id: 'VAR_X', primary: 'x', shift: 'Σ', variant: 'sci', pcKeys: ['x'], row: 3, col: 1 },
  { id: 'FRAC', primary: '□/□', shift: '□ □/□', variant: 'sci', row: 3, col: 2 },
  { id: 'SQRT', primary: '√□', shift: '³√□', variant: 'sci', row: 3, col: 3 },
  { id: 'POW', primary: 'x^□', shift: '□√□', variant: 'sci', pcKeys: ['^'], row: 3, col: 4 },
  { id: 'SQ', primary: 'x²', shift: 'log', variant: 'sci', row: 3, col: 5 },
  { id: 'LOG_BASE', primary: 'log□', shift: 'ln', variant: 'sci', row: 3, col: 6 },

  // Row 4: CW Scientific 2 (6 keys)
  { id: 'NEG', primary: '(−)', shift: 'x⁻¹', variant: 'sci', row: 4, col: 1 },
  { id: 'SIN', primary: 'sin', shift: 'sin⁻¹', variant: 'sci', row: 4, col: 2 },
  { id: 'COS', primary: 'cos', shift: 'cos⁻¹', variant: 'sci', row: 4, col: 3 },
  { id: 'TAN', primary: 'tan', shift: 'tan⁻¹', variant: 'sci', row: 4, col: 4 },
  { id: 'LPAREN', primary: '(', shift: '=', variant: 'sci', pcKeys: ['('], row: 4, col: 5 },
  { id: 'RPAREN', primary: ')', shift: ',', variant: 'sci', pcKeys: [')'], row: 4, col: 6 },

  // Row 5: CW Extra Scientific strip (TOOLS, ∫, d/dx, Abs, DMS, Ans)
  { id: 'TOOLS', primary: 'TOOLS', variant: 'func', row: 5, col: 1 },
  { id: 'INTEGRAL', primary: '∫□', shift: 'd/dx', variant: 'sci', row: 5, col: 2 },
  { id: 'ABS', primary: '|□|', shift: 'x!', variant: 'sci', row: 5, col: 3 },
  { id: 'DMS', primary: '°′″', shift: 'FACT', variant: 'sci', row: 5, col: 4 },
  { id: 'ENG', primary: 'ENG', shift: '∠', variant: 'sci', row: 5, col: 5 },
  { id: 'ANS', primary: 'Ans', shift: '%', variant: 'sci', row: 5, col: 6 },

  // Row 6: Number 1 (7[π], 8[e], 9[i], DEL, AC)
  { id: 'N7', primary: '7', shift: 'π', variant: 'num', pcKeys: ['7'], row: 6, col: 1 },
  { id: 'N8', primary: '8', shift: 'e', variant: 'num', pcKeys: ['8'], row: 6, col: 2 },
  { id: 'N9', primary: '9', shift: 'i', variant: 'num', pcKeys: ['9'], row: 6, col: 3 },
  { id: 'DEL', primary: 'DEL', shift: 'UNDO', variant: 'del-ac', pcKeys: ['Backspace'], row: 6, col: 4 },
  { id: 'AC', primary: 'AC', shift: 'OFF', variant: 'del-ac', pcKeys: ['Escape'], row: 6, col: 5 },

  // Row 7: Number 2 (4[A], 5[B], 6[C], ×[nPr], ÷[nCr])
  { id: 'N4', primary: '4', shift: 'A', variant: 'num', pcKeys: ['4'], row: 7, col: 1 },
  { id: 'N5', primary: '5', shift: 'B', variant: 'num', pcKeys: ['5'], row: 7, col: 2 },
  { id: 'N6', primary: '6', shift: 'C', variant: 'num', pcKeys: ['6'], row: 7, col: 3 },
  { id: 'MUL', primary: '×', shift: 'nPr', variant: 'op', pcKeys: ['*'], row: 7, col: 4 },
  { id: 'DIV', primary: '÷', shift: 'nCr', variant: 'op', pcKeys: ['/'], row: 7, col: 5 },

  // Row 8: Number 3 (1[D], 2[E], 3[F], +, −)
  { id: 'N1', primary: '1', shift: 'D', variant: 'num', pcKeys: ['1'], row: 8, col: 1 },
  { id: 'N2', primary: '2', shift: 'E', variant: 'num', pcKeys: ['2'], row: 8, col: 2 },
  { id: 'N3', primary: '3', shift: 'F', variant: 'num', pcKeys: ['3'], row: 8, col: 3 },
  { id: 'ADD', primary: '+', shift: 'Pol', variant: 'op', pcKeys: ['+'], row: 8, col: 4 },
  { id: 'SUB', primary: '−', shift: 'Rec', variant: 'op', pcKeys: ['-'], row: 8, col: 5 },

  // Row 9: Number 4 (0[x], .[y], ×10ˣ[z], FORMAT, EXE[≈])
  { id: 'N0', primary: '0', shift: 'x', variant: 'num', pcKeys: ['0'], row: 9, col: 1 },
  { id: 'DOT', primary: '.', shift: 'y', variant: 'num', pcKeys: ['.'], row: 9, col: 2 },
  { id: 'EXP10', primary: '×10ˣ', shift: 'z', variant: 'num', row: 9, col: 3 },
  { id: 'FORMAT', primary: 'FORMAT', shift: 'S⇔D', variant: 'func', row: 9, col: 4 },
  { id: 'EXE', primary: 'EXE', shift: '≈', variant: 'exe', pcKeys: ['Enter', '='], row: 9, col: 5 },
];

export const FX880_MANIFEST: CalculatorKeymapManifest = {
  model: 'fx880btg',
  brandBadge: 'GAUSS',
  modelBadge: 'fx-880BTG',
  subtitleBadge: 'CLASSWIZ · 23-DIGIT',
  bodyTheme: {
    shellBg: 'linear-gradient(180deg, #272c36 0%, #191d24 100%)',
    shellBorder: '#475569',
    bezelBg: '#12161d',
    lcdBg: '#e8efe6',
    lcdFg: '#050a07',
    lcdMid1: '#3b4c43',
    lcdMid2: '#85988d',
    lcdGrid: 'rgba(15, 23, 19, 0.045)',
    shiftColor: '#fbbf24',
    alphaColor: '#38bdf8',
  },
  keys: FX880_KEYS,
};
