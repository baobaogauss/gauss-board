// =============================================================================
// Vietnamese Math-to-Speech Normalizer for VieNeu TTS (Hải Đăng / Adam / ...)
// Converts LaTeX formulas & geometry notation into natural spoken Vietnamese!
// =============================================================================

export function latexToVietnameseSpeech(raw: string): string {
  if (!raw || !raw.trim()) return '';

  let s = raw
    // Strip alignment wrappers
    .replace(/\\begin\{aligned\}|\\end\{aligned\}|\\begin\{cases\}|\\end\{cases\}/g, ' ')
    .replace(/\\\\/g, '. ')
    .replace(/&/g, ' ')
    // Unwrap \text{...} and \textbf{...}
    .replace(/\\textbf\{([^}]*)\}/g, '$1')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    // Fractions: \frac{a}{b} -> a phần b
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1 phần $2')
    // Roots
    .replace(/\\sqrt\{([^}]*)\}/g, 'căn bậc hai của $1')
    // Angles & triangles & vectors
    .replace(/\\widehat\{([^}]*)\}/g, 'góc $1')
    .replace(/\\angle\s*([A-Z]{1,3})/g, 'góc $1')
    .replace(/\\triangle\s*/g, 'tam giác ')
    .replace(/Δ/g, 'tam giác ')
    .replace(/\\overrightarrow\{([^}]*)\}/g, 'véc tơ $1')
    // Powers
    .replace(/\^2\b/g, ' bình phương ')
    .replace(/\^3\b/g, ' mũ 3 ')
    .replace(/\^4\b/g, ' mũ 4 ')
    .replace(/\^\\circ/g, ' độ ')
    .replace(/\^\{([^}]*)\}/g, ' mũ $1 ')
    .replace(/\^(\d+)/g, ' mũ $1 ')
    // Common symbols
    .replace(/\\perp/g, ' vuông góc với ')
    .replace(/⊥/g, ' vuông góc với ')
    .replace(/\\parallel/g, ' song song với ')
    .replace(/\\implies|\\Rightarrow/g, ', suy ra ')
    .replace(/\\iff|\\Leftrightarrow/g, ', tương đương với ')
    .replace(/\\Delta/g, ' đen ta ')
    .replace(/\\mathbb\{R\}/g, ' R ')
    .replace(/\\setminus/g, ' hiệu ')
    .replace(/\\varnothing/g, ' tập rỗng ')
    .replace(/\\subset/g, ' nằm trong ')
    .replace(/\\cap/g, ' giao ')
    .replace(/\\cdot/g, ' nhân ')
    .replace(/\\le\b/g, ' nhỏ hơn hoặc bằng ')
    .replace(/\\ge\b/g, ' lớn hơn hoặc bằng ')
    .replace(/\\ne\b/g, ' khác ')
    .replace(/\\quad|\\;|\\,|\\left|\\right/g, ' ')
    // Geometry shorthand
    .replace(/\(c\.c\.c\)/gi, ' theo trường hợp cạnh, cạnh, cạnh ')
    .replace(/\(c\.g\.c\)/gi, ' theo trường hợp cạnh, góc, cạnh ')
    .replace(/\(g\.c\.g\)/gi, ' theo trường hợp góc, cạnh, góc ')
    .replace(/\(gt\)/gi, ' theo giả thiết ')
    .replace(/\(đpcm\)/gi, ', điều phải chứng minh ')
    // Operators
    .replace(/=/g, ' bằng ')
    .replace(/\+/g, ' cộng ')
    .replace(/−/g, ' trừ ')
    .replace(/\s-\s/g, ' trừ ')
    .replace(/y'/g, ' y phẩy ')
    .replace(/f'/g, ' ép phẩy ')
    // Remove remaining LaTeX commands & braces
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .trim();

  // Make uppercase geometry vertex groups readable (e.g. "ABM" -> "A B M")
  s = s.replace(/\b([A-Z]{2,4})\b/g, (_m, grp: string) => grp.split('').join(' '));

  return s;
}
