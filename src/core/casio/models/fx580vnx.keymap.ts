import type { CalculatorKeymapManifest, MenuEntry, PhysicalKeyDef } from '../types';
import { tr } from '../../i18n';

// =============================================================================
// GAUSS fx-580VN X — Authentic Vietnamese Physical Keymap & Menu Manifest
// =============================================================================

export const FX580_MAIN_MENU: readonly MenuEntry[] = [
  { id: 'calculate', shortcut: '1', label: '1:Calculate', get sublabel() { return tr('Tính toán thường', 'General calc'); }, icon: '+-×÷' },
  { id: 'complex', shortcut: '2', label: '2:Complex', get sublabel() { return tr('Số phức i', 'Complex i'); }, icon: 'a+bi' },
  { id: 'base-n', shortcut: '3', label: '3:Base-N', get sublabel() { return tr('Hệ đếm 2/8/10/16', 'Base 2/8/10/16'); }, icon: '01AB' },
  { id: 'matrix', shortcut: '4', label: '4:Matrix', get sublabel() { return tr('Ma trận 4×4', '4×4 Matrix'); }, icon: '[M]' },
  { id: 'vector', shortcut: '5', label: '5:Vector', get sublabel() { return tr('Vectơ Oxyz', '3D Vectors'); }, icon: '→v' },
  { id: 'statistics', shortcut: '6', label: '6:Statistics', get sublabel() { return tr('Thống kê', 'Statistics'); }, icon: 'STAT' },
  { id: 'distribution', shortcut: '7', label: '7:Distribution', get sublabel() { return tr('Phân phối XS', 'Distributions'); }, icon: 'DIST' },
  { id: 'table', shortcut: '8', label: '8:Table', get sublabel() { return tr('Bảng giá trị f(x)', 'f(x) Value table'); }, icon: 'f(x)' },
  { id: 'equation', shortcut: '9', label: '9:Equation/Func', get sublabel() { return tr('PT & Hệ PT', 'Equations'); }, icon: 'x=0' },
  { id: 'inequality', shortcut: 'A', label: 'A:Inequality', get sublabel() { return tr('Bất phương trình', 'Inequalities'); }, icon: 'x>0' },
  { id: 'verify', shortcut: 'B', label: 'B:Verify', get sublabel() { return tr('Kiểm tra Đ/S', 'True/False check'); }, icon: 'T/F' },
  { id: 'ratio', shortcut: 'C', label: 'C:Ratio', get sublabel() { return tr('Tỉ lệ thức', 'Ratio A:B'); }, icon: 'A:B' },
];

export const FX580_KEYS: readonly PhysicalKeyDef[] = [
  // Row 1: Upper control strip (SHIFT, ALPHA, UP, MENU, ON)
  { id: 'SHIFT', primary: 'SHIFT', variant: 'shift', row: 1, col: 1 },
  { id: 'ALPHA', primary: 'ALPHA', variant: 'alpha', row: 1, col: 2 },
  { id: 'LEFT', primary: '◀', variant: 'nav', pcKeys: ['ArrowLeft'], row: 1, col: 3 },
  { id: 'UP', primary: '▲', variant: 'nav', pcKeys: ['ArrowUp'], row: 1, col: 4 },
  { id: 'DOWN', primary: '▼', variant: 'nav', pcKeys: ['ArrowDown'], row: 2, col: 4 },
  { id: 'RIGHT', primary: '▶', variant: 'nav', pcKeys: ['ArrowRight'], row: 2, col: 3 },
  { id: 'MENU', primary: 'MENU', shift: 'SETUP', variant: 'menu', row: 1, col: 5 },
  { id: 'ON', primary: 'ON', variant: 'on', row: 1, col: 6 },

  // Row 2: Function control strip (OPTN, CALC, ∫, x)
  { id: 'OPTN', primary: 'OPTN', variant: 'func', row: 2, col: 1 },
  { id: 'CALC', primary: 'CALC', shift: 'SOLVE', alpha: '=', variant: 'func', row: 2, col: 2 },
  { id: 'INTEGRAL', primary: '∫□', shift: 'd/dx', alpha: ':', variant: 'func', row: 2, col: 5 },
  { id: 'VAR_X', primary: 'x', shift: 'Σ', alpha: 'Π', variant: 'func', pcKeys: ['x'], row: 2, col: 6 },

  // Row 3: Scientific 1 (6 keys)
  { id: 'FRAC', primary: '□/□', shift: '□ □/□', alpha: '÷R', variant: 'sci', row: 3, col: 1 },
  { id: 'SQRT', primary: '√□', shift: '³√□', variant: 'sci', row: 3, col: 2 },
  { id: 'SQ', primary: 'x²', shift: 'x³', alpha: 'DEC', variant: 'sci', row: 3, col: 3 },
  { id: 'POW', primary: 'x^□', shift: '□√□', alpha: 'HEX', variant: 'sci', pcKeys: ['^'], row: 3, col: 4 },
  { id: 'LOG_BASE', primary: 'log□', shift: '10^□', alpha: 'BIN', variant: 'sci', row: 3, col: 5 },
  { id: 'LN', primary: 'ln', shift: 'e^□', alpha: 'OCT', variant: 'sci', row: 3, col: 6 },

  // Row 4: Scientific 2 (6 keys — A, B, C, D, E, F)
  { id: 'NEG', primary: '(−)', shift: 'log', alpha: 'A', variant: 'sci', row: 4, col: 1 },
  { id: 'DMS', primary: '°′″', shift: 'FACT', alpha: 'B', variant: 'sci', row: 4, col: 2 },
  { id: 'INV', primary: 'x⁻¹', shift: 'x!', alpha: 'C', variant: 'sci', row: 4, col: 3 },
  { id: 'SIN', primary: 'sin', shift: 'sin⁻¹', alpha: 'D', variant: 'sci', row: 4, col: 4 },
  { id: 'COS', primary: 'cos', shift: 'cos⁻¹', alpha: 'E', variant: 'sci', row: 4, col: 5 },
  { id: 'TAN', primary: 'tan', shift: 'tan⁻¹', alpha: 'F', variant: 'sci', row: 4, col: 6 },

  // Row 5: Scientific 3 (6 keys — VN authentic: ALPHA+S⇔D = z)
  { id: 'STO', primary: 'STO', shift: 'RECALL', variant: 'sci', row: 5, col: 1 },
  { id: 'ENG', primary: 'ENG', shift: '∠', alpha: 'i', variant: 'sci', row: 5, col: 2 },
  { id: 'LPAREN', primary: '(', shift: 'Abs', alpha: 'x', variant: 'sci', pcKeys: ['('], row: 5, col: 3 },
  { id: 'RPAREN', primary: ')', shift: ',', alpha: 'y', variant: 'sci', pcKeys: [')'], row: 5, col: 4 },
  { id: 'SD', primary: 'S⇔D', shift: 'a b/c', alpha: 'z', variant: 'sci', row: 5, col: 5 },
  { id: 'MPLUS', primary: 'M+', shift: 'M−', alpha: 'M', variant: 'sci', row: 5, col: 6 },

  // Row 6: Number 1 (5 keys)
  { id: 'N7', primary: '7', shift: 'CONST', variant: 'num', pcKeys: ['7'], row: 6, col: 1 },
  { id: 'N8', primary: '8', shift: 'CONV', variant: 'num', pcKeys: ['8'], row: 6, col: 2 },
  { id: 'N9', primary: '9', shift: 'RESET', variant: 'num', pcKeys: ['9'], row: 6, col: 3 },
  { id: 'DEL', primary: 'DEL', shift: 'INS', alpha: 'UNDO', variant: 'del-ac', pcKeys: ['Backspace'], row: 6, col: 4 },
  { id: 'AC', primary: 'AC', shift: 'OFF', variant: 'del-ac', pcKeys: ['Escape'], row: 6, col: 5 },

  // Row 7: Number 2 (5 keys)
  { id: 'N4', primary: '4', variant: 'num', pcKeys: ['4'], row: 7, col: 1 },
  { id: 'N5', primary: '5', variant: 'num', pcKeys: ['5'], row: 7, col: 2 },
  { id: 'N6', primary: '6', variant: 'num', pcKeys: ['6'], row: 7, col: 3 },
  { id: 'MUL', primary: '×', shift: 'nPr', alpha: 'GCD', variant: 'op', pcKeys: ['*'], row: 7, col: 4 },
  { id: 'DIV', primary: '÷', shift: 'nCr', alpha: 'LCM', variant: 'op', pcKeys: ['/'], row: 7, col: 5 },

  // Row 8: Number 3 (5 keys)
  { id: 'N1', primary: '1', variant: 'num', pcKeys: ['1'], row: 8, col: 1 },
  { id: 'N2', primary: '2', variant: 'num', pcKeys: ['2'], row: 8, col: 2 },
  { id: 'N3', primary: '3', variant: 'num', pcKeys: ['3'], row: 8, col: 3 },
  { id: 'ADD', primary: '+', shift: 'Pol', alpha: 'Int', variant: 'op', pcKeys: ['+'], row: 8, col: 4 },
  { id: 'SUB', primary: '−', shift: 'Rec', alpha: 'Intg', variant: 'op', pcKeys: ['-'], row: 8, col: 5 },

  // Row 9: Number 4 (5 keys)
  { id: 'N0', primary: '0', shift: 'Rnd', variant: 'num', pcKeys: ['0'], row: 9, col: 1 },
  { id: 'DOT', primary: '.', shift: 'Ran#', alpha: 'RanInt', variant: 'num', pcKeys: ['.'], row: 9, col: 2 },
  { id: 'EXP10', primary: '×10ˣ', shift: 'π', alpha: 'e', variant: 'num', row: 9, col: 3 },
  { id: 'ANS', primary: 'Ans', shift: '%', alpha: 'PreAns', variant: 'num', row: 9, col: 4 },
  { id: 'EXE', primary: '=', shift: '≈', variant: 'exe', pcKeys: ['Enter', '='], row: 9, col: 5 },
];

export const FX580_MANIFEST: CalculatorKeymapManifest = {
  model: 'fx580vnx',
  brandBadge: 'GAUSS',
  modelBadge: 'fx-580VN X',
  subtitleBadge: 'NATURAL-V.P.A.M.',
  bodyTheme: {
    shellBg: 'linear-gradient(180deg, #1b2230 0%, #111621 100%)',
    shellBorder: '#334155',
    bezelBg: '#0c111b',
    lcdBg: '#dde8d6',
    lcdFg: '#060c08',
    lcdMid1: '#3b4d3e',
    lcdMid2: '#7c907c',
    lcdGrid: 'rgba(19, 29, 21, 0.05)',
    shiftColor: '#facc15',
    alphaColor: '#f472b6',
  },
  keys: FX580_KEYS,
};
