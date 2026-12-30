import type {
  CalculatorState,
  CursorPath,
  LcdFrame,
  MathNode,
  MenuEntry,
  Slot,
} from './types';
import { FX580_MAIN_MENU, FX580_MANIFEST } from './models/fx580vnx.keymap';
import { FX880_HOME_APPS, FX880_MANIFEST } from './models/fx880btg.keymap';

// =============================================================================
// Deterministic 192×63 Dot-Matrix LCD Renderer (fx-580VN X 1-bit & fx-880BTG 2-bit)
// Identical framebuffer bytes across Teacher, Student TV, 1080p Recorder & Live Web!
// =============================================================================

export const LCD_W = 192 as const;
export const LCD_H = 63 as const;

// Compact 5×7 bitmap font (each char = 5 columns of 7-bit bitmasks, bit 0 = top row)
const FONT_5X7: Record<string, readonly number[]> = {
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00],
  '!': [0x00, 0x00, 0x5f, 0x00, 0x00],
  '"': [0x00, 0x07, 0x00, 0x07, 0x00],
  '#': [0x14, 0x7f, 0x14, 0x7f, 0x14],
  '%': [0x23, 0x13, 0x08, 0x64, 0x62],
  '&': [0x36, 0x49, 0x55, 0x22, 0x50],
  '\'': [0x00, 0x05, 0x03, 0x00, 0x00],
  '(': [0x00, 0x1c, 0x22, 0x41, 0x00],
  ')': [0x00, 0x41, 0x22, 0x1c, 0x00],
  '*': [0x14, 0x08, 0x3e, 0x08, 0x14],
  '+': [0x08, 0x08, 0x3e, 0x08, 0x08],
  ',': [0x00, 0x50, 0x30, 0x00, 0x00],
  '-': [0x08, 0x08, 0x08, 0x08, 0x08],
  '−': [0x08, 0x08, 0x08, 0x08, 0x08],
  '.': [0x00, 0x60, 0x60, 0x00, 0x00],
  '/': [0x20, 0x10, 0x08, 0x04, 0x02],
  '0': [0x3e, 0x51, 0x49, 0x45, 0x3e],
  '1': [0x00, 0x42, 0x7f, 0x40, 0x00],
  '2': [0x42, 0x61, 0x51, 0x49, 0x46],
  '3': [0x21, 0x41, 0x45, 0x4b, 0x31],
  '4': [0x18, 0x14, 0x12, 0x7f, 0x10],
  '5': [0x27, 0x45, 0x45, 0x45, 0x39],
  '6': [0x3c, 0x4a, 0x49, 0x49, 0x30],
  '7': [0x01, 0x71, 0x09, 0x05, 0x03],
  '8': [0x36, 0x49, 0x49, 0x49, 0x36],
  '9': [0x06, 0x49, 0x49, 0x29, 0x1e],
  ':': [0x00, 0x36, 0x36, 0x00, 0x00],
  ';': [0x00, 0x56, 0x36, 0x00, 0x00],
  '<': [0x08, 0x14, 0x22, 0x41, 0x00],
  '=': [0x14, 0x14, 0x14, 0x14, 0x14],
  '>': [0x00, 0x41, 0x22, 0x14, 0x08],
  '?': [0x02, 0x01, 0x51, 0x09, 0x06],
  'A': [0x7e, 0x11, 0x11, 0x11, 0x7e],
  'B': [0x7f, 0x49, 0x49, 0x49, 0x36],
  'C': [0x3e, 0x41, 0x41, 0x41, 0x22],
  'D': [0x7f, 0x41, 0x41, 0x22, 0x1c],
  'E': [0x7f, 0x49, 0x49, 0x49, 0x41],
  'F': [0x7f, 0x09, 0x09, 0x09, 0x01],
  'G': [0x3e, 0x41, 0x49, 0x49, 0x7a],
  'H': [0x7f, 0x08, 0x08, 0x08, 0x7f],
  'I': [0x00, 0x41, 0x7f, 0x41, 0x00],
  'J': [0x20, 0x40, 0x41, 0x3f, 0x01],
  'K': [0x7f, 0x08, 0x14, 0x22, 0x41],
  'L': [0x7f, 0x40, 0x40, 0x40, 0x40],
  'M': [0x7f, 0x02, 0x0c, 0x02, 0x7f],
  'N': [0x7f, 0x04, 0x08, 0x10, 0x7f],
  'O': [0x3e, 0x41, 0x41, 0x41, 0x3e],
  'P': [0x7f, 0x09, 0x09, 0x09, 0x06],
  'Q': [0x3e, 0x41, 0x51, 0x21, 0x5e],
  'R': [0x7f, 0x09, 0x19, 0x29, 0x46],
  'S': [0x46, 0x49, 0x49, 0x49, 0x31],
  'T': [0x01, 0x01, 0x7f, 0x01, 0x01],
  'U': [0x3f, 0x40, 0x40, 0x40, 0x3f],
  'V': [0x1f, 0x20, 0x40, 0x20, 0x1f],
  'W': [0x3f, 0x40, 0x38, 0x40, 0x3f],
  'X': [0x63, 0x14, 0x08, 0x14, 0x63],
  'Y': [0x07, 0x08, 0x70, 0x08, 0x07],
  'Z': [0x61, 0x51, 0x49, 0x45, 0x43],
  '[': [0x00, 0x7f, 0x41, 0x41, 0x00],
  ']': [0x00, 0x41, 0x41, 0x7f, 0x00],
  '^': [0x04, 0x02, 0x01, 0x02, 0x04],
  '_': [0x40, 0x40, 0x40, 0x40, 0x40],
  'a': [0x20, 0x54, 0x54, 0x54, 0x78],
  'b': [0x7f, 0x48, 0x44, 0x44, 0x38],
  'c': [0x38, 0x44, 0x44, 0x44, 0x20],
  'd': [0x38, 0x44, 0x44, 0x48, 0x7f],
  'e': [0x38, 0x54, 0x54, 0x54, 0x18],
  'f': [0x08, 0x7e, 0x09, 0x01, 0x02],
  'g': [0x0c, 0x52, 0x52, 0x52, 0x3e],
  'h': [0x7f, 0x08, 0x04, 0x04, 0x78],
  'i': [0x00, 0x44, 0x7d, 0x40, 0x00],
  'j': [0x20, 0x40, 0x44, 0x3d, 0x00],
  'k': [0x7f, 0x10, 0x28, 0x44, 0x00],
  'l': [0x00, 0x41, 0x7f, 0x40, 0x00],
  'm': [0x7c, 0x04, 0x18, 0x04, 0x78],
  'n': [0x7c, 0x08, 0x04, 0x04, 0x78],
  'o': [0x38, 0x44, 0x44, 0x44, 0x38],
  'p': [0x7c, 0x14, 0x14, 0x14, 0x08],
  'q': [0x08, 0x14, 0x14, 0x18, 0x7c],
  'r': [0x7c, 0x08, 0x04, 0x04, 0x08],
  's': [0x48, 0x54, 0x54, 0x54, 0x20],
  't': [0x04, 0x3f, 0x44, 0x40, 0x20],
  'u': [0x3c, 0x40, 0x40, 0x20, 0x7c],
  'v': [0x1c, 0x20, 0x40, 0x20, 0x1c],
  'w': [0x3c, 0x40, 0x30, 0x40, 0x3c],
  'x': [0x44, 0x28, 0x10, 0x28, 0x44],
  'y': [0x0c, 0x50, 0x50, 0x50, 0x3c],
  'z': [0x44, 0x64, 0x54, 0x4c, 0x44],
  '|': [0x00, 0x00, 0x7f, 0x00, 0x00],
  '×': [0x22, 0x14, 0x08, 0x14, 0x22],
  '÷': [0x08, 0x08, 0x2a, 0x08, 0x08],
  '≤': [0x48, 0x54, 0x62, 0x41, 0x40],
  '≥': [0x40, 0x41, 0x62, 0x54, 0x48],
  '≠': [0x54, 0x34, 0x1c, 0x16, 0x14],
  '√': [0x30, 0x40, 0x3e, 0x01, 0x01],
  'π': [0x04, 0x7c, 0x04, 0x7c, 0x44],
  'Σ': [0x41, 0x63, 0x55, 0x49, 0x41],
  'Π': [0x7f, 0x01, 0x01, 0x01, 0x7f],
  '∫': [0x40, 0x40, 0x3e, 0x01, 0x01],
  '∠': [0x40, 0x60, 0x50, 0x48, 0x44],
  '°': [0x06, 0x09, 0x09, 0x06, 0x00],
  '′': [0x00, 0x06, 0x03, 0x00, 0x00],
  '″': [0x06, 0x03, 0x00, 0x06, 0x03],
  '∞': [0x18, 0x24, 0x18, 0x24, 0x18],
  '²': [0x09, 0x0d, 0x0b, 0x00, 0x00],
  '³': [0x09, 0x0b, 0x0f, 0x00, 0x00],
  '⁻': [0x04, 0x04, 0x04, 0x00, 0x00],
  '¹': [0x02, 0x0f, 0x00, 0x00, 0x00],
  '₁': [0x00, 0x48, 0x7c, 0x40, 0x00],
  '₂': [0x64, 0x54, 0x54, 0x48, 0x00],
  '₃': [0x44, 0x54, 0x54, 0x28, 0x00],
  '₄': [0x1c, 0x10, 0x7c, 0x10, 0x00],
  '→': [0x08, 0x08, 0x2a, 0x1c, 0x08],
  '◀': [0x08, 0x1c, 0x3e, 0x00, 0x00],
  '▶': [0x00, 0x3e, 0x1c, 0x08, 0x00],
  '▲': [0x10, 0x18, 0x1c, 0x18, 0x10],
  '▼': [0x04, 0x0c, 0x1c, 0x0c, 0x04],
  '□': [0x3e, 0x22, 0x22, 0x22, 0x3e],
  '⇔': [0x08, 0x1c, 0x08, 0x1c, 0x08],
  '≈': [0x14, 0x28, 0x14, 0x28, 0x14],
  '¯': [0x01, 0x01, 0x01, 0x01, 0x01],
  'σ': [0x38, 0x44, 0x44, 0x3c, 0x04],
};

// =============================================================================
// Bold 7×10 ClassWiz Math Font (2px-thick stems for crisp Expression & Result)
// Each glyph is 10 rows of 7 chars ('#' = lit pixel, '.' = empty).
// =============================================================================
const BOLD_7X10_STRINGS: Record<string, readonly string[]> = {
  ' ': ['.......', '.......', '.......', '.......', '.......', '.......', '.......', '.......', '.......', '.......'],
  '0': ['.#####.', '#######', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '#######', '.#####.'],
  '1': ['...##..', '..###..', '.####..', '...##..', '...##..', '...##..', '...##..', '...##..', '.######', '.######'],
  '2': ['.#####.', '#######', '##...##', '.....##', '....##.', '..###..', '.##....', '##.....', '#######', '#######'],
  '3': ['.#####.', '#######', '.....##', '.....##', '..####.', '..####.', '.....##', '##...##', '#######', '.#####.'],
  '4': ['....##.', '...###.', '..####.', '.##.##.', '##..##.', '#######', '#######', '....##.', '....##.', '....##.'],
  '5': ['#######', '#######', '##.....', '######.', '#######', '.....##', '.....##', '##...##', '#######', '.#####.'],
  '6': ['.#####.', '######.', '##.....', '######.', '#######', '##...##', '##...##', '##...##', '#######', '.#####.'],
  '7': ['#######', '#######', '.....##', '....##.', '...##..', '...##..', '..##...', '..##...', '..##...', '..##...'],
  '8': ['.#####.', '#######', '##...##', '##...##', '.#####.', '.#####.', '##...##', '##...##', '#######', '.#####.'],
  '9': ['.#####.', '#######', '##...##', '##...##', '#######', '.######', '.....##', '.....##', '.######', '.#####.'],
  '+': ['.......', '.......', '...##..', '...##..', '.######', '.######', '...##..', '...##..', '.......', '.......'],
  '-': ['.......', '.......', '.......', '.......', '.######', '.######', '.......', '.......', '.......', '.......'],
  '−': ['.......', '.......', '.......', '.......', '.######', '.######', '.......', '.......', '.......', '.......'],
  '×': ['.......', '.......', '.##..##', '..####.', '...##..', '..####.', '.##..##', '.......', '.......', '.......'],
  '÷': ['.......', '...##..', '...##..', '.......', '.######', '.######', '.......', '...##..', '...##..', '.......'],
  '=': ['.......', '.......', '.......', '.######', '.######', '.......', '.######', '.######', '.......', '.......'],
  '.': ['.......', '.......', '.......', '.......', '.......', '.......', '.......', '..###..', '..###..', '..###..'],
  ',': ['.......', '.......', '.......', '.......', '.......', '.......', '...##..', '...##..', '..##...', '.##....'],
  '(': ['....##.', '...##..', '..##...', '..##...', '..##...', '..##...', '..##...', '..##...', '...##..', '....##.'],
  ')': ['..##...', '...##..', '....##.', '....##.', '....##.', '....##.', '....##.', '....##.', '...##..', '..##...'],
  '/': ['.....##', '....##.', '....##.', '...##..', '...##..', '..##...', '..##...', '.##....', '.##....', '##.....'],
  '√': ['....###', '....###', '...##..', '...##..', '...##..', '##.##..', '####...', '.###...', '..##...', '..##...'],
  'π': ['.......', '.......', '#######', '#######', '.##.##.', '.##.##.', '.##.##.', '.##.##.', '.##.##.', '.##..##'],
  '°': ['.####..', '##..##.', '##..##.', '.####..', '.......', '.......', '.......', '.......', '.......', '.......'],
  '²': ['.####..', '....##.', '..###..', '.##....', '.#####.', '.......', '.......', '.......', '.......', '.......'],
  '³': ['.####..', '....##.', '..###..', '....##.', '.####..', '.......', '.......', '.......', '.......', '.......'],
  '∠': ['.....##', '....##.', '...##..', '..##...', '.##....', '##.....', '#######', '#######', '.......', '.......'],
  '∞': ['.......', '.......', '.......', '.##.##.', '##.#.##', '##.#.##', '.##.##.', '.......', '.......', '.......'],
  '≈': ['.......', '.......', '.##..#.', '#..##..', '.......', '.##..#.', '#..##..', '.......', '.......', '.......'],
  ':': ['.......', '.......', '..###..', '..###..', '.......', '.......', '..###..', '..###..', '.......', '.......'],
  '|': ['...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..'],
  'a': ['.......', '.......', '.......', '.#####.', '.....##', '.######', '##...##', '##...##', '#######', '.######'],
  'b': ['##.....', '##.....', '##.....', '######.', '#######', '##...##', '##...##', '##...##', '#######', '######.'],
  'c': ['.......', '.......', '.......', '.#####.', '#######', '##.....', '##.....', '##.....', '#######', '.#####.'],
  'd': ['.....##', '.....##', '.....##', '.######', '#######', '##...##', '##...##', '##...##', '#######', '.######'],
  'e': ['.......', '.......', '.......', '.#####.', '#######', '##...##', '#######', '##.....', '#######', '.#####.'],
  'f': ['...####', '..#####', '..##...', '######.', '######.', '..##...', '..##...', '..##...', '..##...', '..##...'],
  'g': ['.......', '.......', '.######', '##...##', '##...##', '.######', '.....##', '##...##', '#######', '.#####.'],
  'i': ['...##..', '...##..', '.......', '..###..', '...##..', '...##..', '...##..', '...##..', '.######', '.######'],
  'l': ['..###..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..', '.######', '.######'],
  'n': ['.......', '.......', '.......', '######.', '#######', '##...##', '##...##', '##...##', '##...##', '##...##'],
  'o': ['.......', '.......', '.......', '.#####.', '#######', '##...##', '##...##', '##...##', '#######', '.#####.'],
  'r': ['.......', '.......', '.......', '##.###.', '#######', '##.....', '##.....', '##.....', '##.....', '##.....'],
  's': ['.......', '.......', '.......', '.######', '##.....', '.#####.', '..#####', '.....##', '######.', '.####..'],
  't': ['..##...', '..##...', '######.', '######.', '..##...', '..##...', '..##...', '..##...', '..#####', '...####'],
  'x': ['.......', '.......', '.......', '##...##', '.##.##.', '..###..', '..###..', '.##.##.', '##...##', '##...##'],
  'y': ['.......', '.......', '.......', '##...##', '##...##', '##...##', '.######', '.....##', '##...##', '.#####.'],
  'z': ['.......', '.......', '.......', '#######', '#######', '....##.', '...##..', '..##...', '#######', '#######'],
  'A': ['..###..', '.#####.', '##...##', '##...##', '#######', '#######', '##...##', '##...##', '##...##', '##...##'],
  'E': ['#######', '#######', '##.....', '##.....', '######.', '######.', '##.....', '##.....', '#######', '#######'],
  'M': ['##...##', '###.###', '#######', '##.#.##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##'],
  'X': ['##...##', '##...##', '.##.##.', '..###..', '..###..', '.##.##.', '##...##', '##...##', '##...##', '##...##'],
  'Y': ['##...##', '##...##', '.##.##.', '..###..', '...##..', '...##..', '...##..', '...##..', '...##..', '...##..'],
};

const FONT_BOLD_7X10: Record<string, readonly number[]> = (() => {
  const out: Record<string, readonly number[]> = {};
  for (const [ch, rows] of Object.entries(BOLD_7X10_STRINGS)) {
    const cols = [0, 0, 0, 0, 0, 0, 0];
    for (let r = 0; r < rows.length; r += 1) {
      const line = rows[r];
      for (let c = 0; c < 7; c += 1) {
        if (line[c] === '#') {
          cols[c] |= 1 << r;
        }
      }
    }
    out[ch] = cols;
  }
  return out;
})();

// Map Vietnamese / Unicode chars cleanly to 5x7 ASCII glyphs for crisp dot-matrix LCD
function normalizeLcdChar(ch: string): string {
  if (FONT_5X7[ch]) return ch;
  if (ch === 'đ') return 'd';
  if (ch === 'Đ') return 'D';
  const stripped = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (FONT_5X7[stripped]) return stripped;
  return '?';
}

class PixelSurface {
  public readonly pixels = new Uint8Array(LCD_W * LCD_H);
  private readonly is4Shade: boolean;

  constructor(bitsPerPixel: 1 | 2) {
    this.is4Shade = bitsPerPixel === 2;
  }

  public setPixel(x: number, y: number, shade: 0 | 1 | 2 | 3 = 3): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= LCD_W || iy < 0 || iy >= LCD_H) return;
    const s = this.is4Shade ? shade : shade >= 2 ? 3 : 0;
    this.pixels[iy * LCD_W + ix] = s;
  }

  public fillRect(x: number, y: number, w: number, h: number, shade: 0 | 1 | 2 | 3 = 3): void {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(LCD_W, Math.round(x + w));
    const y1 = Math.min(LCD_H, Math.round(y + h));
    const s = this.is4Shade ? shade : shade >= 2 ? 3 : 0;
    for (let py = y0; py < y1; py += 1) {
      const row = py * LCD_W;
      for (let px = x0; px < x1; px += 1) {
        this.pixels[row + px] = s;
      }
    }
  }

  public strokeRect(x: number, y: number, w: number, h: number, shade: 0 | 1 | 2 | 3 = 3): void {
    this.drawHLine(x, y, w, shade);
    this.drawHLine(x, y + h - 1, w, shade);
    this.drawVLine(x, y, h, shade);
    this.drawVLine(x + w - 1, y, h, shade);
  }

  public drawHLine(x: number, y: number, w: number, shade: 0 | 1 | 2 | 3 = 3): void {
    const iy = Math.round(y);
    if (iy < 0 || iy >= LCD_H) return;
    const x0 = Math.max(0, Math.round(x));
    const x1 = Math.min(LCD_W, Math.round(x + w));
    const s = this.is4Shade ? shade : shade >= 2 ? 3 : 0;
    const row = iy * LCD_W;
    for (let px = x0; px < x1; px += 1) {
      this.pixels[row + px] = s;
    }
  }

  public drawVLine(x: number, y: number, h: number, shade: 0 | 1 | 2 | 3 = 3): void {
    const ix = Math.round(x);
    if (ix < 0 || ix >= LCD_W) return;
    const y0 = Math.max(0, Math.round(y));
    const y1 = Math.min(LCD_H, Math.round(y + h));
    const s = this.is4Shade ? shade : shade >= 2 ? 3 : 0;
    for (let py = y0; py < y1; py += 1) {
      this.pixels[py * LCD_W + ix] = s;
    }
  }

  public drawChar(ch: string, x: number, y: number, shade: 0 | 1 | 2 | 3 = 3): number {
    const key = normalizeLcdChar(ch);
    const cols = FONT_5X7[key] ?? FONT_5X7['?'];
    for (let c = 0; c < 5; c += 1) {
      const mask = cols[c];
      for (let r = 0; r < 7; r += 1) {
        if ((mask >> r) & 1) {
          this.setPixel(x + c, y + r, shade);
        }
      }
    }
    return 6;
  }

  public drawText(
    text: string,
    x: number,
    y: number,
    shade: 0 | 1 | 2 | 3 = 3,
    maxWidth?: number,
  ): number {
    let cx = x;
    for (const ch of Array.from(text)) {
      if (maxWidth !== undefined && cx - x + 5 > maxWidth) break;
      cx += this.drawChar(ch, cx, y, shade);
    }
    return cx - x;
  }

  public measureText(text: string): number {
    const chars = Array.from(text);
    return chars.length === 0 ? 0 : chars.length * 6 - 1;
  }

  public drawCharLarge(ch: string, x: number, y: number, shade: 0 | 1 | 2 | 3 = 3): number {
    const key = FONT_BOLD_7X10[ch] ? ch : normalizeLcdChar(ch);
    const boldCols = FONT_BOLD_7X10[key];
    if (boldCols) {
      for (let c = 0; c < 7; c += 1) {
        const mask = boldCols[c];
        for (let r = 0; r < 10; r += 1) {
          if ((mask >> r) & 1) {
            this.setPixel(x + c, y + r, shade);
          }
        }
      }
      return 8;
    }
    // Clean bold fallback for any less-common symbol: 5×7 thickened + vertically expanded to 6×10
    const cols = FONT_5X7[key] ?? FONT_5X7['?'];
    for (let c = 0; c < 5; c += 1) {
      const mask = cols[c];
      for (let r = 0; r < 7; r += 1) {
        if ((mask >> r) & 1) {
          const dy = Math.round((r * 9) / 6);
          this.setPixel(x + c, y + dy, shade);
          this.setPixel(x + c + 1, y + dy, shade);
          if (dy + 1 < 10) {
            this.setPixel(x + c, y + dy + 1, shade);
          }
        }
      }
    }
    return 8;
  }

  public drawTextLarge(
    text: string,
    x: number,
    y: number,
    shade: 0 | 1 | 2 | 3 = 3,
    maxWidth?: number,
  ): number {
    let cx = x;
    for (const ch of Array.from(text)) {
      if (maxWidth !== undefined && cx - x + 7 > maxWidth) break;
      cx += this.drawCharLarge(ch, cx, y, shade);
    }
    return cx - x;
  }

  public measureTextLarge(text: string): number {
    const chars = Array.from(text);
    return chars.length === 0 ? 0 : chars.length * 8 - 1;
  }

  public drawBadge(text: string, x: number, y: number, inverted = true): number {
    const tw = this.measureText(text);
    const bw = tw + 4;
    if (inverted) {
      this.fillRect(x, y, bw, 8, 3);
      this.drawText(text, x + 2, y + 1, 0);
    } else {
      this.strokeRect(x, y, bw, 8, 3);
      this.drawText(text, x + 2, y + 1, 3);
    }
    return bw + 3;
  }
}

// -----------------------------------------------------------------------------
// 2D Natural V.P.A.M. Box Measurement & Drawing
// -----------------------------------------------------------------------------

interface BoxMetrics {
  w: number;
  ascent: number;
  descent: number;
}

const CHAR_W = 6;
const LARGE_CHAR_W = 8;
const EMPTY_BOX_W = 6;

function measureSlot(slot: Slot, large = false): BoxMetrics {
  const baseAsc = large ? 9 : 6;
  const baseDesc = 2;
  const minW = large ? 8 : EMPTY_BOX_W;
  if (slot.children.length === 0) {
    return { w: minW, ascent: baseAsc, descent: baseDesc };
  }
  let w = 0;
  let ascent = baseAsc;
  let descent = baseDesc;
  for (const node of slot.children) {
    const m = measureNode(node, large);
    w += m.w;
    if (m.ascent > ascent) ascent = m.ascent;
    if (m.descent > descent) descent = m.descent;
  }
  return { w: Math.max(minW, w), ascent, descent };
}

function measureNode(node: MathNode, large = false): BoxMetrics {
  const cw = large ? LARGE_CHAR_W : CHAR_W;
  const asc = large ? 9 : 6;
  switch (node.kind) {
    case 'token':
      return { w: Math.max(cw, Array.from(node.text).length * cw), ascent: asc, descent: 2 };
    case 'fraction': {
      const nm = measureSlot(node.numerator, false);
      const dm = measureSlot(node.denominator, false);
      const w = Math.max(nm.w, dm.w) + 4;
      return {
        w,
        ascent: nm.ascent + nm.descent + 3,
        descent: dm.ascent + dm.descent + 2,
      };
    }
    case 'mixedFraction': {
      const wm = measureSlot(node.whole, large);
      const nm = measureSlot(node.numerator, false);
      const dm = measureSlot(node.denominator, false);
      return {
        w: wm.w + 2 + Math.max(nm.w, dm.w) + 4,
        ascent: Math.max(wm.ascent, nm.ascent + nm.descent + 3),
        descent: Math.max(wm.descent, dm.ascent + dm.descent + 2),
      };
    }
    case 'sqrt': {
      const rm = measureSlot(node.radicand, large);
      return {
        w: rm.w + (large ? 10 : 8),
        ascent: rm.ascent + 3,
        descent: rm.descent + 1,
      };
    }
    case 'nthRoot': {
      const deg = measureSlot(node.degree, false);
      const rad = measureSlot(node.radicand, large);
      return {
        w: deg.w + rad.w + (large ? 10 : 8),
        ascent: Math.max(rad.ascent + 3, deg.ascent + deg.descent + 2),
        descent: rad.descent + 1,
      };
    }
    case 'power': {
      const em = measureSlot(node.exponent, false);
      return {
        w: em.w + 1,
        ascent: em.ascent + em.descent + (large ? 5 : 3),
        descent: 1,
      };
    }
    case 'logBase': {
      const bm = measureSlot(node.base, false);
      const am = measureSlot(node.argument, large);
      const logW = 3 * cw;
      return {
        w: logW + bm.w + cw + am.w + cw,
        ascent: Math.max(asc, am.ascent),
        descent: Math.max(bm.ascent + bm.descent - 2, am.descent),
      };
    }
    case 'integral': {
      const lo = measureSlot(node.lower, false);
      const hi = measureSlot(node.upper, false);
      const bd = measureSlot(node.integrand, false);
      const boundsW = Math.max(lo.w, hi.w);
      return {
        w: 8 + boundsW + 6 + bd.w + 6,
        ascent: Math.max(hi.ascent + hi.descent + 2, bd.ascent + 2),
        descent: Math.max(lo.ascent + lo.descent + 2, bd.descent + 2),
      };
    }
    case 'derivative': {
      const ex = measureSlot(node.expression, false);
      const pt = measureSlot(node.point, false);
      return {
        w: 24 + ex.w + 16 + pt.w,
        ascent: Math.max(8, ex.ascent, pt.ascent),
        descent: Math.max(6, ex.descent, pt.descent),
      };
    }
    case 'sum':
    case 'product': {
      const lo = measureSlot(node.lower, false);
      const hi = measureSlot(node.upper, false);
      const bd = measureSlot(node.body, false);
      const bw = Math.max(lo.w, hi.w, 8);
      return {
        w: bw + 6 + bd.w + 6,
        ascent: Math.max(hi.ascent + hi.descent + 3, bd.ascent + 2),
        descent: Math.max(lo.ascent + lo.descent + 3, bd.descent + 2),
      };
    }
    case 'abs': {
      const am = measureSlot(node.argument, large);
      return {
        w: am.w + (large ? 8 : 6),
        ascent: am.ascent + 1,
        descent: am.descent + 1,
      };
    }
  }
}

interface DrawCursorTracker {
  activeSlotId: string | null;
  activeOffset: number;
  cursorX: number | null;
  cursorY: number | null;
  cursorH: number;
}

function drawSlot(
  surf: PixelSurface,
  slot: Slot,
  x: number,
  baselineY: number,
  tracker?: DrawCursorTracker,
  large = false,
): void {
  const isActive = tracker && tracker.activeSlotId === slot.id;
  const boxTop = large ? baselineY - 9 : baselineY - 6;
  const boxH = large ? 10 : 7;
  const curH = large ? 11 : 8;
  if (slot.children.length === 0) {
    // Dotted empty template placeholder box
    surf.strokeRect(x, boxTop, large ? 7 : 5, boxH, 2);
    if (isActive && tracker) {
      tracker.cursorX = x;
      tracker.cursorY = boxTop;
      tracker.cursorH = curH;
    }
    return;
  }

  let cx = x;
  for (let i = 0; i < slot.children.length; i += 1) {
    if (isActive && tracker && tracker.activeOffset === i) {
      tracker.cursorX = cx;
      tracker.cursorY = boxTop;
      tracker.cursorH = curH;
    }
    const node = slot.children[i];
    const m = measureNode(node, large);
    drawNode(surf, node, cx, baselineY, m, tracker, large);
    cx += m.w;
  }
  if (isActive && tracker && tracker.activeOffset === slot.children.length) {
    tracker.cursorX = cx;
    tracker.cursorY = boxTop;
    tracker.cursorH = curH;
  }
}

function drawNode(
  surf: PixelSurface,
  node: MathNode,
  x: number,
  baselineY: number,
  m: BoxMetrics,
  tracker?: DrawCursorTracker,
  large = false,
): void {
  const cw = large ? LARGE_CHAR_W : CHAR_W;
  const textTop = large ? baselineY - 9 : baselineY - 6;
  const drawStr = (t: string, tx: number, ty: number) =>
    large ? surf.drawTextLarge(t, tx, ty, 3) : surf.drawText(t, tx, ty, 3);

  switch (node.kind) {
    case 'token':
      drawStr(node.text, x, textTop);
      return;

    case 'fraction': {
      const nm = measureSlot(node.numerator, false);
      const dm = measureSlot(node.denominator, false);
      const barY = baselineY - 2;
      const numX = x + Math.floor((m.w - nm.w) / 2);
      const denX = x + Math.floor((m.w - dm.w) / 2);
      drawSlot(surf, node.numerator, numX, barY - nm.descent - 1, tracker, false);
      surf.drawHLine(x + 1, barY, m.w - 2, 3);
      if (large) surf.drawHLine(x + 1, barY + 1, m.w - 2, 3);
      drawSlot(surf, node.denominator, denX, barY + dm.ascent + (large ? 3 : 2), tracker, false);
      return;
    }

    case 'mixedFraction': {
      const wm = measureSlot(node.whole, large);
      const nm = measureSlot(node.numerator, false);
      const dm = measureSlot(node.denominator, false);
      const fracW = Math.max(nm.w, dm.w) + 4;
      const fracX = x + wm.w + 2;
      const barY = baselineY - 2;
      drawSlot(surf, node.whole, x, baselineY, tracker, large);
      drawSlot(surf, node.numerator, fracX + Math.floor((fracW - nm.w) / 2), barY - nm.descent - 1, tracker, false);
      surf.drawHLine(fracX + 1, barY, fracW - 2, 3);
      if (large) surf.drawHLine(fracX + 1, barY + 1, fracW - 2, 3);
      drawSlot(surf, node.denominator, fracX + Math.floor((fracW - dm.w) / 2), barY + dm.ascent + (large ? 3 : 2), tracker, false);
      return;
    }

    case 'sqrt': {
      const rm = measureSlot(node.radicand, large);
      const topY = baselineY - rm.ascent - 2;
      const botY = baselineY + rm.descent;
      if (large) {
        surf.drawHLine(x, baselineY - 3, 3, 3);
        surf.drawHLine(x, baselineY - 2, 3, 3);
        surf.drawVLine(x + 2, baselineY - 3, Math.max(3, botY - (baselineY - 3)), 3);
        surf.drawVLine(x + 3, baselineY - 2, Math.max(2, botY - (baselineY - 2)), 3);
        surf.drawVLine(x + 5, topY, botY - topY, 3);
        surf.drawVLine(x + 6, topY, botY - topY, 3);
        surf.drawHLine(x + 5, topY, rm.w + 4, 3);
        surf.drawHLine(x + 5, topY + 1, rm.w + 4, 3);
        drawSlot(surf, node.radicand, x + 8, baselineY, tracker, true);
      } else {
        surf.drawHLine(x, baselineY - 2, 2, 3);
        surf.drawVLine(x + 2, baselineY - 2, Math.max(2, botY - (baselineY - 2)), 3);
        surf.drawVLine(x + 4, topY, botY - topY, 3);
        surf.drawHLine(x + 4, topY, rm.w + 3, 3);
        drawSlot(surf, node.radicand, x + 6, baselineY, tracker, false);
      }
      return;
    }

    case 'nthRoot': {
      const deg = measureSlot(node.degree, false);
      const rad = measureSlot(node.radicand, large);
      const topY = baselineY - rad.ascent - 2;
      const botY = baselineY + rad.descent;
      drawSlot(surf, node.degree, x, baselineY - 4, tracker, false);
      const rx = x + deg.w;
      if (large) {
        surf.drawVLine(rx + 2, baselineY - 3, Math.max(3, botY - (baselineY - 3)), 3);
        surf.drawVLine(rx + 3, baselineY - 2, Math.max(2, botY - (baselineY - 2)), 3);
        surf.drawVLine(rx + 5, topY, botY - topY, 3);
        surf.drawVLine(rx + 6, topY, botY - topY, 3);
        surf.drawHLine(rx + 5, topY, rad.w + 4, 3);
        surf.drawHLine(rx + 5, topY + 1, rad.w + 4, 3);
        drawSlot(surf, node.radicand, rx + 8, baselineY, tracker, true);
      } else {
        surf.drawVLine(rx + 2, baselineY - 2, Math.max(2, botY - (baselineY - 2)), 3);
        surf.drawVLine(rx + 4, topY, botY - topY, 3);
        surf.drawHLine(rx + 4, topY, rad.w + 3, 3);
        drawSlot(surf, node.radicand, rx + 6, baselineY, tracker, false);
      }
      return;
    }

    case 'power': {
      const em = measureSlot(node.exponent, false);
      drawSlot(surf, node.exponent, x + 1, baselineY - em.descent - (large ? 6 : 4), tracker, false);
      return;
    }

    case 'logBase': {
      const bm = measureSlot(node.base, false);
      const am = measureSlot(node.argument, large);
      drawStr('log', x, textTop);
      drawSlot(surf, node.base, x + 3 * cw, baselineY + 3, tracker, false);
      const ax = x + 3 * cw + bm.w;
      drawStr('(', ax, textTop);
      drawSlot(surf, node.argument, ax + cw, baselineY, tracker, large);
      drawStr(')', ax + cw + am.w, textTop);
      return;
    }

    case 'integral': {
      const lo = measureSlot(node.lower, false);
      const hi = measureSlot(node.upper, false);
      const bd = measureSlot(node.integrand, false);
      const boundsW = Math.max(lo.w, hi.w);
      // Draw bold tall integral S-hook
      surf.drawVLine(x + 3, baselineY - 8, 15, 3);
      surf.drawVLine(x + 4, baselineY - 8, 15, 3);
      surf.drawHLine(x + 4, baselineY - 9, 3, 3);
      surf.drawHLine(x + 1, baselineY + 7, 3, 3);
      drawSlot(surf, node.upper, x + 7, baselineY - 6, tracker, false);
      drawSlot(surf, node.lower, x + 7, baselineY + 6, tracker, false);
      const bx = x + 8 + boundsW;
      surf.drawText('(', bx, baselineY - 6, 3);
      drawSlot(surf, node.integrand, bx + 6, baselineY, tracker, false);
      surf.drawText(')', bx + 6 + bd.w, baselineY - 6, 3);
      return;
    }

    case 'derivative': {
      const ex = measureSlot(node.expression, false);
      surf.drawText('d/dx', x, baselineY - 6, 3);
      surf.drawText('(', x + 24, baselineY - 6, 3);
      drawSlot(surf, node.expression, x + 30, baselineY, tracker, false);
      const px = x + 30 + ex.w;
      surf.drawText(')|', px, baselineY - 6, 3);
      drawSlot(surf, node.point, px + 12, baselineY, tracker, false);
      return;
    }

    case 'sum':
    case 'product': {
      const lo = measureSlot(node.lower, false);
      const hi = measureSlot(node.upper, false);
      const bd = measureSlot(node.body, false);
      const bw = Math.max(lo.w, hi.w, 8);
      const sym = node.kind === 'sum' ? 'Σ' : 'Π';
      surf.drawText(sym, x + Math.floor((bw - 5) / 2), baselineY - 6, 3);
      drawSlot(surf, node.upper, x, baselineY - 9, tracker, false);
      drawSlot(surf, node.lower, x, baselineY + 7, tracker, false);
      const bx = x + bw + 2;
      surf.drawText('(', bx, baselineY - 6, 3);
      drawSlot(surf, node.body, bx + 6, baselineY, tracker, false);
      surf.drawText(')', bx + 6 + bd.w, baselineY - 6, 3);
      return;
    }

    case 'abs': {
      const am = measureSlot(node.argument, large);
      const topY = baselineY - am.ascent;
      const h = am.ascent + am.descent + 1;
      surf.drawVLine(x + 1, topY, h, 3);
      if (large) surf.drawVLine(x + 2, topY, h, 3);
      drawSlot(surf, node.argument, x + (large ? 4 : 3), baselineY, tracker, large);
      surf.drawVLine(x + (large ? 5 : 4) + am.w, topY, h, 3);
      if (large) surf.drawVLine(x + 6 + am.w, topY, h, 3);
      return;
    }
  }
}

// -----------------------------------------------------------------------------
// Status Bar & Screen Renderers
// -----------------------------------------------------------------------------

function modeShortLabel(state: CalculatorState): string {
  switch (state.mode) {
    case 'calculate': return '';
    case 'complex': return 'i';
    case 'base-n': return state.context.baseRadix;
    case 'matrix': return 'MAT';
    case 'vector': return 'VCT';
    case 'statistics': return 'STAT';
    case 'distribution': return 'DIST';
    case 'table': return 'TBL';
    case 'equation': return 'EQN';
    case 'inequality': return 'INEQ';
    case 'verify': return 'VER';
    case 'ratio': return 'RAT';
  }
}

function drawStatusBar(surf: PixelSurface, state: CalculatorState): void {
  let x = 2;
  if (state.modifier === 'shift') {
    x += surf.drawBadge('S', x, 0, true);
  } else if (state.modifier === 'alpha') {
    x += surf.drawBadge('A', x, 0, true);
  } else if (state.modifier === 'sto') {
    x += surf.drawBadge('STO', x, 0, true);
  }

  // Memory M indicator
  const memM = state.memory.variables.M;
  const hasM =
    memM.kind !== 'rational' || memM.value.p !== 0n;
  if (hasM) {
    x += surf.drawBadge('M', x, 0, false);
  }

  // Angle Unit badge (D / R / G)
  const angleChar = state.context.angleUnit[0];
  x += surf.drawBadge(angleChar, x, 0, true);

  // Mode badge
  const modeTag = modeShortLabel(state);
  if (modeTag) {
    x += surf.drawBadge(modeTag, x, 0, false);
  }

  // Math / Decimal indicator on right
  const rightTag =
    state.context.inputOutput.startsWith('MathI') ? 'Math' : 'Line';
  const rw = surf.measureText(rightTag);
  surf.drawText(rightTag, LCD_W - rw - 16, 1, 3);

  // History arrows if available
  if (state.history.length > 0 && state.screen.kind === 'expression') {
    surf.drawText('▲▼', LCD_W - 13, 1, 2);
  }

  surf.drawHLine(0, 9, LCD_W, 2);
}

function drawModeGrid(
  surf: PixelSurface,
  entries: readonly MenuEntry[],
  selectedIndex: number,
  is880: boolean,
): void {
  const cols = 4;
  const rows = 3;
  const cellW = 46;
  const cellH = 13;
  const startX = 4;
  const startY = 11;

  for (let i = 0; i < Math.min(entries.length, cols * rows); i += 1) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const cx = startX + c * cellW;
    const cy = startY + r * cellH;
    const entry = entries[i];
    const selected = i === selectedIndex;

    if (selected) {
      surf.fillRect(cx, cy, cellW - 2, cellH - 2, 3);
      const tag = entry.shortcut ? `${entry.shortcut}:${entry.icon ?? ''}` : (entry.icon ?? entry.label.slice(0, 6));
      surf.drawText(tag, cx + 2, cy + 2, 0, cellW - 5);
    } else {
      surf.strokeRect(cx, cy, cellW - 2, cellH - 2, is880 ? 1 : 2);
      const tag = entry.shortcut ? `${entry.shortcut}:${entry.icon ?? ''}` : (entry.icon ?? entry.label.slice(0, 6));
      surf.drawText(tag, cx + 2, cy + 2, 3, cellW - 5);
    }
  }

  // Bottom selected mode full name bar (cleanly separated from row 3)
  const sel = entries[selectedIndex];
  if (sel) {
    surf.fillRect(0, 51, LCD_W, 12, 0);
    surf.drawHLine(0, 51, LCD_W, 2);
    surf.drawText(sel.label, 3, 54, 3, LCD_W - 6);
  }
}

function drawSubmenu(
  surf: PixelSurface,
  title: string,
  entries: readonly MenuEntry[],
  selectedIndex: number,
): void {
  surf.fillRect(0, 10, LCD_W, 10, 1);
  surf.drawText(title, 3, 12, 3, LCD_W - 6);

  const visibleRows = 4;
  const startIdx = Math.max(0, Math.min(selectedIndex - visibleRows + 1, entries.length - visibleRows));
  const clampedStart = Math.max(0, startIdx);

  for (let row = 0; row < visibleRows; row += 1) {
    const idx = clampedStart + row;
    if (idx >= entries.length) break;
    const entry = entries[idx];
    const y = 22 + row * 10;
    const selected = idx === selectedIndex;
    const label = entry.shortcut ? `${entry.shortcut}:${entry.label}` : entry.label;
    if (selected) {
      surf.fillRect(1, y, LCD_W - 2, 9, 3);
      surf.drawText(label, 4, y + 1, 0, LCD_W - 8);
    } else {
      surf.drawText(label, 4, y + 1, 3, LCD_W - 8);
    }
  }
}

function drawExpressionScreen(
  surf: PixelSurface,
  screen: Extract<CalculatorState['screen'], { kind: 'expression' }>,
  cursorVisible: boolean,
): void {
  const activeSlotId =
    screen.editor.cursor.slotPath[screen.editor.cursor.slotPath.length - 1] ?? null;
  const tracker: DrawCursorTracker = {
    activeSlotId,
    activeOffset: screen.editor.cursor.offset,
    cursorX: null,
    cursorY: null,
    cursorH: 8,
  };

  const rootMetricsLarge = measureSlot(screen.editor.root, true);
  const useLargeExpr = rootMetricsLarge.ascent + rootMetricsLarge.descent <= 27;
  const rootMetrics = useLargeExpr ? rootMetricsLarge : measureSlot(screen.editor.root, false);
  // Horizontal auto-scroll if expression exceeds LCD width
  let offsetX = 4;
  if (rootMetrics.w > LCD_W - 12) {
    offsetX = LCD_W - 10 - rootMetrics.w;
  }

  const exprBaselineY = Math.max(useLargeExpr ? 23 : 20, Math.min(35, 13 + rootMetrics.ascent));
  drawSlot(surf, screen.editor.root, offsetX, exprBaselineY, tracker, useLargeExpr);

  // Blinking cursor bar
  if (cursorVisible && tracker.cursorX !== null && tracker.cursorY !== null) {
    surf.fillRect(tracker.cursorX, tracker.cursorY, 2, tracker.cursorH, 3);
  }

  // Result display at bottom-right (Bold 7×10 Natural Output if fits, else crisp compact)
  if (screen.result) {
    surf.drawHLine(2, 41, LCD_W - 4, 1);
    if (screen.result.displayNode) {
      const rmLarge = measureNode(screen.result.displayNode, true);
      const useLargeRes =
        rmLarge.w <= LCD_W - 8 && rmLarge.ascent + rmLarge.descent <= 19;
      const rm = useLargeRes ? rmLarge : measureNode(screen.result.displayNode, false);
      const rx = Math.max(4, LCD_W - rm.w - 4);
      const ry = Math.min(58, Math.max(48, 59 - rm.descent));
      drawNode(surf, screen.result.displayNode, rx, ry, rm, undefined, useLargeRes);
    } else {
      const txt = screen.result.displayText;
      const twLarge = surf.measureTextLarge(txt);
      if (twLarge <= LCD_W - 8) {
        const tx = Math.max(4, LCD_W - twLarge - 4);
        surf.drawTextLarge(txt, tx, 47, 3, LCD_W - 8);
      } else {
        const tw = surf.measureText(txt);
        const tx = Math.max(4, LCD_W - tw - 4);
        surf.drawText(txt, tx, 50, 3, LCD_W - 8);
      }
    }
  }
}

function drawCoeffGrid(
  surf: PixelSurface,
  grid: Extract<CalculatorState['screen'], { kind: 'coeff-grid' }>['grid'],
): void {
  surf.fillRect(0, 10, LCD_W, 9, 1);
  surf.drawText(grid.title, 3, 11, 3, LCD_W - 6);

  const visibleCols = Math.min(4, grid.cols);
  const colW = Math.floor((LCD_W - 8) / visibleCols);
  const activeRow = Math.floor(grid.activeIndex / grid.cols);
  const activeCol = grid.activeIndex % grid.cols;
  const colStart = Math.max(0, activeCol - visibleCols + 1);
  const rowStart = Math.max(0, activeRow - 1);

  // Column header row
  for (let vc = 0; vc < visibleCols; vc += 1) {
    const c = colStart + vc;
    const x = 4 + vc * colW;
    const lbl = grid.labels[c] ?? `c${c + 1}`;
    surf.drawText(lbl, x + 2, 21, 2, colW - 2);
  }
  surf.drawHLine(2, 29, LCD_W - 4, 2);

  // Up to 2 visible data rows
  for (let vr = 0; vr < Math.min(2, grid.rows); vr += 1) {
    const r = rowStart + vr;
    if (r >= grid.rows) break;
    const y = 31 + vr * 10;
    for (let vc = 0; vc < visibleCols; vc += 1) {
      const c = colStart + vc;
      const idx = r * grid.cols + c;
      const x = 4 + vc * colW;
      const val =
        idx === grid.activeIndex && grid.isEditingCell
          ? grid.editingText + '_'
          : grid.cells[idx] || '0';
      if (idx === grid.activeIndex) {
        surf.fillRect(x, y, colW - 2, 9, 3);
        surf.drawText(val, x + 2, y + 1, 0, colW - 4);
      } else {
        surf.drawText(val, x + 2, y + 1, 3, colW - 4);
      }
    }
  }

  // Bottom full cell value bar
  surf.drawHLine(0, 52, LCD_W, 2);
  const activeVal = grid.isEditingCell
    ? grid.editingText + '_'
    : grid.cells[grid.activeIndex] || '0';
  const lbl = grid.labels[activeCol] ?? '';
  surf.drawText(`${lbl}=${activeVal}`, 4, 54, 3, LCD_W - 8);
}

function drawResultList(
  surf: PixelSurface,
  screen: Extract<CalculatorState['screen'], { kind: 'result-list' }>,
): void {
  surf.fillRect(0, 10, LCD_W, 9, 1);
  surf.drawText(screen.title, 3, 11, 3, LCD_W - 24);
  const pager = `${screen.selectedIndex + 1}/${Math.max(1, screen.entries.length)}`;
  surf.drawText(pager, LCD_W - surf.measureText(pager) - 3, 11, 3);

  const entry = screen.entries[screen.selectedIndex];
  if (!entry) {
    surf.drawText('No Data', 4, 28, 3);
    return;
  }

  surf.drawText(entry.label, 4, 23, 3, LCD_W - 8);

  if (entry.displayNode) {
    const rmLarge = measureNode(entry.displayNode, true);
    const useLarge = rmLarge.w <= LCD_W - 10 && rmLarge.ascent + rmLarge.descent <= 20;
    const rm = useLarge ? rmLarge : measureNode(entry.displayNode, false);
    const rx = Math.max(4, LCD_W - rm.w - 6);
    const ry = Math.min(52, Math.max(42, 52 - rm.descent));
    drawNode(surf, entry.displayNode, rx, ry, rm, undefined, useLarge);
  } else {
    const twLarge = surf.measureTextLarge(entry.valueText);
    if (twLarge <= LCD_W - 10) {
      const tx = Math.max(4, LCD_W - twLarge - 6);
      surf.drawTextLarge(entry.valueText, tx, 38, 3, LCD_W - 8);
    } else {
      const tw = surf.measureText(entry.valueText);
      const tx = Math.max(4, LCD_W - tw - 6);
      surf.drawText(entry.valueText, tx, 40, 3, LCD_W - 8);
    }
  }

  surf.drawText('▲▼:Next  [=]:Edit', 4, 55, 2, LCD_W - 8);
}

function formatCompactScalar(s: import('./types').Scalar): string {
  switch (s.kind) {
    case 'rational':
      return s.value.q === 1n ? s.value.p.toString() : `${s.value.p}/${s.value.q}`;
    case 'decimal':
      return s.value;
    case 'piMultiple':
      return s.coefficient.q === 1n
        ? s.coefficient.p === 1n
          ? 'π'
          : s.coefficient.p === -1n
            ? '-π'
            : `${s.coefficient.p}π`
        : `${s.coefficient.p}π/${s.coefficient.q}`;
    case 'radicalSum':
      return s.terms
        .map((t) =>
          t.radicand === 1n
            ? t.coefficient.q === 1n
              ? t.coefficient.p.toString()
              : `${t.coefficient.p}/${t.coefficient.q}`
            : `√${t.radicand}`,
        )
        .join('+');
  }
}

function drawTableView(
  surf: PixelSurface,
  view: Extract<CalculatorState['screen'], { kind: 'table-view' }>['view'],
): void {
  const hasG = view.gxExpr.trim().length > 0;
  surf.drawText('x', 6, 11, 2);
  surf.drawText('f(x)', 58, 11, 2);
  if (hasG) surf.drawText('g(x)', 126, 11, 2);
  surf.drawHLine(0, 19, LCD_W, 2);

  const visibleRows = 3;
  const start = Math.max(0, Math.min(view.selectedRow - 1, view.rows.length - visibleRows));
  const clampedStart = Math.max(0, start);

  for (let i = 0; i < visibleRows; i += 1) {
    const idx = clampedStart + i;
    if (idx >= view.rows.length) break;
    const row = view.rows[idx];
    const y = 21 + i * 10;
    const xStr = formatCompactScalar(row.x);
    const fStr = row.fx.ok ? formatCompactScalar(row.fx.value) : 'ERR';
    const gStr = row.gx
      ? row.gx.ok
        ? formatCompactScalar(row.gx.value)
        : 'ERR'
      : '';

    const isSel = idx === view.selectedRow;
    if (isSel) {
      surf.fillRect(0, y, LCD_W, 9, 3);
      surf.drawText(xStr, 4, y + 1, 0, 48);
      surf.drawText(fStr, 56, y + 1, 0, hasG ? 64 : 130);
      if (hasG) surf.drawText(gStr, 124, y + 1, 0, 64);
    } else {
      surf.drawText(xStr, 4, y + 1, 3, 48);
      surf.drawText(fStr, 56, y + 1, 3, hasG ? 64 : 130);
      if (hasG) surf.drawText(gStr, 124, y + 1, 3, 64);
    }
  }

  surf.drawHLine(0, 52, LCD_W, 2);
  surf.drawText(`Row ${view.selectedRow + 1}/${view.rows.length} [AC]:Setup`, 4, 54, 2, LCD_W - 8);
}

export function renderCalculatorLcd(
  state: CalculatorState,
  cursorVisible = true,
): LcdFrame {
  const bitsPerPixel: 1 | 2 = state.model === 'fx880btg' ? 2 : 1;
  const surf = new PixelSurface(bitsPerPixel);

  drawStatusBar(surf, state);

  const s = state.screen;
  switch (s.kind) {
    case 'mode-grid':
      drawModeGrid(
        surf,
        state.model === 'fx880btg' ? FX880_HOME_APPS : FX580_MAIN_MENU,
        s.selectedIndex,
        state.model === 'fx880btg',
      );
      break;

    case 'submenu':
      drawSubmenu(surf, s.title, s.entries, s.selectedIndex);
      break;

    case 'expression':
      drawExpressionScreen(surf, s, cursorVisible);
      break;

    case 'coeff-grid':
      drawCoeffGrid(surf, s.grid);
      break;

    case 'result-list':
      drawResultList(surf, s);
      break;

    case 'table-setup': {
      if (s.setup.step === 'fx' || s.setup.step === 'gx') {
        const lbl = s.setup.step === 'fx' ? 'f(x)=' : 'g(x)=';
        surf.drawText(lbl, 3, 13, 3);
        const activeEd = s.setup.step === 'fx' ? s.setup.fxEditor : s.setup.gxEditor;
        const activeSlotId = activeEd.cursor.slotPath[activeEd.cursor.slotPath.length - 1] ?? null;
        const tracker: DrawCursorTracker = {
          activeSlotId,
          activeOffset: activeEd.cursor.offset,
          cursorX: null,
          cursorY: null,
          cursorH: 8,
        };
        drawSlot(surf, activeEd.root, 34, 22, tracker);
        if (cursorVisible && tracker.cursorX !== null && tracker.cursorY !== null) {
          surf.fillRect(tracker.cursorX, tracker.cursorY, 2, tracker.cursorH, 3);
        }
        surf.drawText('[=]:Next  (Empty g=skip)', 4, 53, 2, LCD_W - 8);
      } else {
        surf.fillRect(0, 10, LCD_W, 9, 1);
        surf.drawText('Table Range', 4, 11, 3);
        const fields = [
          ['Start:', s.setup.start],
          ['End  :', s.setup.end],
          ['Step :', s.setup.stepVal],
        ];
        fields.forEach(([lbl, val], idx) => {
          const y = 22 + idx * 10;
          const active = s.setup.activeRangeField === idx;
          const display = active && s.setup.editingText !== '' ? s.setup.editingText + '_' : val;
          if (active) {
            surf.fillRect(2, y, LCD_W - 4, 9, 3);
            surf.drawText(`${lbl} ${display}`, 5, y + 1, 0, LCD_W - 10);
          } else {
            surf.drawText(`${lbl} ${display}`, 5, y + 1, 3, LCD_W - 10);
          }
        });
        surf.drawText('[=]:Confirm / Build Table', 4, 54, 2, LCD_W - 8);
      }
      break;
    }

    case 'table-view':
      drawTableView(surf, s.view);
      break;

    case 'solve-prompt': {
      surf.fillRect(0, 10, LCD_W, 9, 1);
      surf.drawText('SOLVE (Shift+CALC)', 4, 11, 3);
      if (s.step === 'guess') {
        surf.drawText(`Solve for ${s.variable}:`, 4, 24, 3);
        surf.fillRect(4, 34, LCD_W - 8, 10, 3);
        surf.drawText(`${s.variable}0 = ${s.initialGuess}_`, 7, 35, 0, LCD_W - 14);
        surf.drawText('[=]:Execute SOLVE', 4, 52, 2);
      } else if (s.result) {
        if (s.result.ok && s.result.root) {
          const rootStr = formatCompactScalar(s.result.root);
          const resStr = s.result.residual ? formatCompactScalar(s.result.residual) : '0';
          surf.drawText(`${s.result.variable} = ${rootStr}`, 4, 25, 3, LCD_W - 8);
          surf.drawText(`L-R = ${resStr}`, 4, 38, 2, LCD_W - 8);
          surf.drawText('[AC]:Back  [=]:Continue', 4, 53, 2);
        } else {
          surf.drawText(s.result.error ?? "Can't Solve", 4, 30, 3);
          surf.drawText('[AC]:Back', 4, 53, 2);
        }
      }
      break;
    }

    case 'calc-prompt': {
      surf.fillRect(0, 10, LCD_W, 9, 1);
      surf.drawText('CALC (Substitute)', 4, 11, 3);
      const v = s.vars[s.varIndex] ?? 'x';
      surf.drawText(`${v}?`, 4, 25, 3);
      surf.fillRect(4, 36, LCD_W - 8, 10, 3);
      surf.drawText(s.inputText + '_', 7, 37, 0, LCD_W - 14);
      surf.drawText('[=]:Next / Evaluate', 4, 53, 2);
      break;
    }

    case 'matrix-vector-editor': {
      const mv = s.mv;
      surf.fillRect(0, 10, LCD_W, 9, 1);
      surf.drawText(`${mv.slotName} (${mv.rows}x${mv.cols})`, 4, 11, 3);
      const colW = Math.floor((LCD_W - 8) / Math.min(4, mv.cols));
      const ar = Math.floor(mv.activeIndex / mv.cols);
      const rStart = Math.max(0, ar - 1);
      for (let vr = 0; vr < Math.min(2, mv.rows); vr += 1) {
        const r = rStart + vr;
        if (r >= mv.rows) break;
        const y = 23 + vr * 11;
        for (let c = 0; c < Math.min(4, mv.cols); c += 1) {
          const idx = r * mv.cols + c;
          const x = 4 + c * colW;
          const val = idx === mv.activeIndex && mv.isEditingCell ? mv.editingText + '_' : mv.cells[idx] || '0';
          if (idx === mv.activeIndex) {
            surf.fillRect(x, y, colW - 2, 9, 3);
            surf.drawText(val, x + 2, y + 1, 0, colW - 4);
          } else {
            surf.drawText(val, x + 2, y + 1, 3, colW - 4);
          }
        }
      }
      surf.drawText('[=]:Set  [AC]:Calc Screen', 4, 53, 2);
      break;
    }

    case 'stat-editor': {
      const st = s.stat;
      const is2Var = st.kind !== '1-var';
      surf.fillRect(0, 10, LCD_W, 9, 1);
      surf.drawText(is2Var ? 'STAT: x | y' : 'STAT: x | Freq', 4, 11, 3);
      const rStart = Math.max(0, st.activeRow - 1);
      for (let vr = 0; vr < 3; vr += 1) {
        const r = rStart + vr;
        if (r >= st.rows.length) break;
        const y = 21 + vr * 10;
        const row = st.rows[r];
        const col0 = r === st.activeRow && st.activeCol === 0 && st.isEditingCell ? st.editingText + '_' : row.x;
        const col1Val = is2Var ? row.y : row.freq;
        const col1 = r === st.activeRow && st.activeCol === 1 && st.isEditingCell ? st.editingText + '_' : col1Val;
        surf.drawText(`${r + 1}`, 2, y + 1, 2);
        if (r === st.activeRow && st.activeCol === 0) {
          surf.fillRect(18, y, 76, 9, 3);
          surf.drawText(col0, 20, y + 1, 0, 72);
        } else {
          surf.drawText(col0, 20, y + 1, 3, 72);
        }
        if (r === st.activeRow && st.activeCol === 1) {
          surf.fillRect(98, y, 88, 9, 3);
          surf.drawText(col1, 100, y + 1, 0, 84);
        } else {
          surf.drawText(col1, 100, y + 1, 3, 84);
        }
      }
      surf.drawText('[OPTN]/[TOOLS]:Calc Stats', 4, 53, 2);
      break;
    }

    case 'variable-view': {
      surf.fillRect(0, 10, LCD_W, 9, 1);
      surf.drawText(s.storingValue ? 'Store to Variable:' : 'Variables (A-F,x,y,z,M)', 4, 11, 3);
      const names = ['A', 'B', 'C', 'D', 'E', 'F', 'x', 'y', 'z', 'M'] as const;
      const start = Math.max(0, Math.min(s.selectedIndex - 1, names.length - 4));
      for (let i = 0; i < 4; i += 1) {
        const idx = start + i;
        if (idx >= names.length) break;
        const k = names[idx];
        const v = state.memory.variables[k];
        const vStr = v.kind === 'decimal' ? v.value : v.kind === 'rational' ? (v.value.q === 1n ? v.value.p.toString() : `${v.value.p}/${v.value.q}`) : '…';
        const y = 21 + i * 10;
        if (idx === s.selectedIndex) {
          surf.fillRect(2, y, LCD_W - 4, 9, 3);
          surf.drawText(`${k} = ${vStr}`, 5, y + 1, 0, LCD_W - 10);
        } else {
          surf.drawText(`${k} = ${vStr}`, 5, y + 1, 3, LCD_W - 10);
        }
      }
      break;
    }

    case 'error': {
      surf.strokeRect(10, 15, LCD_W - 20, 38, 3);
      surf.fillRect(10, 15, LCD_W - 20, 11, 3);
      surf.drawText(s.code, 16, 17, 0, LCD_W - 32);
      surf.drawText('[AC]   :Cancel', 18, 31, 3);
      surf.drawText('[◀][▶] :Goto', 18, 41, 3);
      break;
    }
  }

  return {
    width: LCD_W,
    height: LCD_H,
    bitsPerPixel,
    pixels: surf.pixels,
    revision: state.revision,
  };
}

// -----------------------------------------------------------------------------
// Compact Base64 Packing (1.5 KB for 580, 3 KB for 880) & Fast Canvas Blit
// -----------------------------------------------------------------------------

export function packLcdBase64(frame: LcdFrame): string {
  const bpp = frame.bitsPerPixel;
  const total = LCD_W * LCD_H;
  const bytes = new Uint8Array(Math.ceil((total * bpp) / 8));
  if (bpp === 1) {
    for (let i = 0; i < total; i += 1) {
      if (frame.pixels[i] >= 2) {
        bytes[i >> 3] |= 1 << (i & 7);
      }
    }
  } else {
    for (let i = 0; i < total; i += 1) {
      const shade = frame.pixels[i] & 0x3;
      bytes[i >> 2] |= shade << ((i & 3) * 2);
    }
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function unpackLcdBase64(base64: string, bitsPerPixel: 1 | 2): Uint8Array {
  const total = LCD_W * LCD_H;
  const pixels = new Uint8Array(total);
  if (!base64) return pixels;
  const bin = atob(base64);
  if (bitsPerPixel === 1) {
    for (let i = 0; i < total; i += 1) {
      const byte = bin.charCodeAt(i >> 3) || 0;
      pixels[i] = (byte >> (i & 7)) & 1 ? 3 : 0;
    }
  } else {
    for (let i = 0; i < total; i += 1) {
      const byte = bin.charCodeAt(i >> 2) || 0;
      pixels[i] = (byte >> ((i & 3) * 2)) & 0x3;
    }
  }
  return pixels;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

let scratchCanvas: HTMLCanvasElement | null = null;

/** Nearest-neighbor crisp pixel blit of 192×63 LCD framebuffer onto any destination Canvas rect. */
export function blitLcdToCanvas(
  ctx: CanvasRenderingContext2D,
  pixels: Uint8Array,
  model: 'fx580vnx' | 'fx880btg',
  dx: number,
  dy: number,
  dw: number,
  dh: number,
): void {
  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = LCD_W;
    scratchCanvas.height = LCD_H;
  }
  const sctx = scratchCanvas.getContext('2d');
  if (!sctx) return;

  const theme = model === 'fx880btg' ? FX880_MANIFEST.bodyTheme : FX580_MANIFEST.bodyTheme;
  const palette: [number, number, number][] = [
    hexToRgb(theme.lcdBg),
    hexToRgb(theme.lcdMid2),
    hexToRgb(theme.lcdMid1),
    hexToRgb(theme.lcdFg),
  ];

  const img = sctx.createImageData(LCD_W, LCD_H);
  const data = img.data;
  for (let i = 0; i < LCD_W * LCD_H; i += 1) {
    const rgb = palette[pixels[i] & 0x3] ?? palette[0];
    const o = i * 4;
    data[o] = rgb[0];
    data[o + 1] = rgb[1];
    data[o + 2] = rgb[2];
    data[o + 3] = 255;
  }
  sctx.putImageData(img, 0, 0);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(scratchCanvas, 0, 0, LCD_W, LCD_H, dx, dy, dw, dh);
  ctx.restore();
}
