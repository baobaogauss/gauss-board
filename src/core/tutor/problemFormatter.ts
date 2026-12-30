// The workspace rejected both write requests, so this replacement is provided
// here for src/core/tutor/problemFormatter.ts.
import { tr } from '../i18n';
import { measureLatexSize } from '../latexEngine';

const symbols: Record<string, string> = {
  '±': '\\pm', '≤': '\\le', '≥': '\\ge', '≠': '\\ne', '×': '\\times',
  '÷': '\\div', '·': '\\cdot', '∞': '\\infty', 'π': '\\pi',
  'α': '\\alpha', 'β': '\\beta', 'γ': '\\gamma', 'θ': '\\theta',
  'φ': '\\varphi', 'ω': '\\omega', 'Δ': '\\Delta', '△': '\\Delta',
  '∠': '\\angle', '⊥': '\\perp', '∥': '\\parallel', '∈': '\\in',
  '∉': '\\notin', '⊂': '\\subset', '∪': '\\cup', '∩': '\\cap',
  '∅': '\\emptyset', 'ℝ': '\\mathbb{R}', 'ℕ': '\\mathbb{N}',
  'ℤ': '\\mathbb{Z}', 'ℚ': '\\mathbb{Q}', '∀': '\\forall',
  '∃': '\\exists', '⇒': '\\implies', '⇔': '\\iff', '°': '^\\circ',
  '²': '^2', '³': '^3', '⁴': '^4', '−': '-',
};

const unicodeMath = /[√∛∜²³⁴±≤≥≠×÷·∞παβγθφωΔ△∠⊥∥∈∉⊂∪∩∅ℝℕℤℚ∀∃⇒⇔°−]/u;
const roots: Record<string, string> = {
  '√': '\\sqrt', '∛': '\\sqrt[3]', '∜': '\\sqrt[4]', sqrt: '\\sqrt',
};
const operators: Record<string, string> = {
  '<=': '\\le', '>=': '\\ge', '!=': '\\ne', '//': '\\parallel',
  '=>': '\\implies', '<=>': '\\iff', '*': '\\cdot', '.': '\\cdot',
};
const closing: Record<string, string> = { '(': ')', '[': ']', '{': '}' };

export function assertNoUnicodeMath(tex: string): { ok: boolean; offending: string[] } {
  const offending = [...new Set(Array.from(tex).filter(ch => unicodeMath.test(ch)))];
  return { ok: offending.length === 0, offending };
}

function escapeText(text: string): string {
  return text.replace(/\\([%#_{}&$])|[\\%#_{}&$~^]/g, (match, escaped: string | undefined) => {
    if (escaped) return match;
    if (match === '\\') return '\\textbackslash{}';
    if (match === '~') return '\\textasciitilde{}';
    if (match === '^') return '\\textasciicircum{}';
    return '\\' + match;
  });
}

function commandEnd(source: string, start: number): number {
  const command = /^\\(?:[a-zA-Z]+|[\s\S])/.exec(source.slice(start));
  return start + (command?.[0].length ?? 1);
}

function groupEnd(source: string, start: number): number {
  const end = closing[source[start]!];
  if (!end) return -1;
  let depth = 1;
  for (let i = start + 1; i < source.length; i++) {
    if (source[i] === '\\') {
      i = commandEnd(source, i) - 1;
    } else if (source[i] === source[start]) {
      depth++;
    } else if (source[i] === end && --depth === 0) {
      return i + 1;
    }
  }
  return -1;
}

function inlineEnd(source: string, start: number): number {
  for (let i = start + 1; i < source.length; i++) {
    if (source[i] === '\\') i = commandEnd(source, i) - 1;
    else if (source[i] === '$') return i + 1;
  }
  return -1;
}

interface Lexeme {
  raw: string;
  gap: string;
  kind: 'prose' | 'value' | 'operator' | 'inline' | 'label' | 'break';
}

const shield = /(?:Câu|Bài|Trang)\s*\d+\/\d+[:.]?|(?:\d{1,2}\/)?\d{1,2}\/\d{4}(?!\d)|[\p{L}\p{M}]+\/[\p{L}\p{M}]+/iuy;
const label = /(?:[a-hA-H]\)|\d+\)(?=\s|$)|[A-H]\.(?=\s|$)|(?:Câu|Bài|Trang)\s*\d+[:.]?)(?![\d/])/uy;
const lexical = /[παβγθφωΔ]|<=>|<=|>=|!=|=>|\/\/|\d+(?:\.\d+)?|(?:(?![παβγθφωΔ])[\p{L}\p{M}])+|./uy;

function lex(source: string): Lexeme[] {
  const result: Lexeme[] = [];
  let gap = '';
  let offset = 0;
  let nesting = 0;
  while (offset < source.length) {
    const ch = source[offset]!;
    if (/\s/u.test(ch)) {
      gap += ch;
      offset++;
      continue;
    }

    const previous = result[result.length - 1];
    const start = !previous || previous.kind === 'break' || gap.includes('\n');
    const afterSentence = !!previous && /[.?!:;]$/.test(previous.raw);
    if (start) nesting = 0;
    const option = start || (!nesting && !!gap &&
      (afterSentence || /^[a-hA-H]\)/.test(source.slice(offset))));
    let kind: Lexeme['kind'] = 'operator';
    let end = offset;

    if (ch === '$') {
      end = inlineEnd(source, offset);
      if (end > offset) kind = 'inline';
    }
    if (end <= offset && ch === '\\') {
      end = commandEnd(source, offset);
      const command = source.slice(offset, end);
      kind = /^\\[a-zA-Z]/.test(command) ? 'value' : 'prose';
      if (command === '\\\\') kind = 'break';
      if (kind === 'value') {
        while (end < source.length) {
          const arg = /^\s*(?=[{\[])/.exec(source.slice(end));
          if (!arg) break;
          const next = groupEnd(source, end + arg[0].length);
          if (next < 0) break;
          end = next;
        }
      }
    }
    if (end <= offset) {
      shield.lastIndex = offset;
      const protectedPart = shield.exec(source)?.[0];
      const slashWords = protectedPart && /^[\p{L}\p{M}]+\/[\p{L}\p{M}]+$/u.test(protectedPart);
      if (protectedPart && (!slashWords || /[^\x00-\x7f]/.test(protectedPart))) {
        end = offset + protectedPart.length;
        kind = 'prose';
      } else {
        label.lastIndex = offset;
        const prefix = option ? label.exec(source)?.[0] : undefined;
        if (prefix) {
          end = offset + prefix.length;
          kind = 'label';
        } else {
          lexical.lastIndex = offset;
          const word = lexical.exec(source)![0];
          end = offset + word.length;
          const afterWord = source.slice(end);
          const atProseBoundary =
            !previous ||
            previous.kind === 'prose' ||
            previous.kind === 'label' ||
            previous.kind === 'break' ||
            /[,.;:?!]$/.test(previous.raw);
          const isEnglishArticleA =
            word === 'a' &&
            atProseBoundary &&
            /^\s+(?!(?:is|are|was|were|be|equals|satisfies|denotes|represents|and|or)\b)(?:[\p{L}\p{M}]{2,}|\d)/iu.test(
              afterWord,
            );
          const isEnglishPronounI =
            word === 'I' &&
            atProseBoundary &&
            (/^\s+(?:am|was|have|had|want|need|think|know|can|could|will|would|shall|should|may|might|must|do|did|got|see|found|solve|let|prove|use|get|draw|find|take|give|make|like|try|check|write|compute|calculate|obtain|deduce|conclude|assume|suppose|define|consider|choose|pick|set|note|observe|recall|show)\b/i.test(
              afterWord,
            ) ||
              /^'(?:m|ve|ll|d)\b/i.test(afterWord));
          if (isEnglishArticleA || isEnglishPronounI) {
            kind = 'prose';
          } else if (
            /^\d/.test(word) ||
            /^[A-Za-z]$|^[A-Z]{2,}$/.test(word) ||
            (word === 'sqrt' && /^\s*\(/.test(afterWord)) ||
            (symbols[word] && !/^[²³⁴°±≤≥≠×÷·⊥∥∈∉⊂∪∩⇒⇔−]$/.test(word))
          ) {
            kind = 'value';
          } else if (
            !roots[word] &&
            !symbols[word] &&
            !operators[word] &&
            !/^[+\-=/^<>(){}\[\],_']$/.test(word)
          ) {
            kind = 'prose';
          }
        }
      }
    }

    const raw = source.slice(offset, end);
    if (closing[raw]) nesting++;
    if (/^[)\]}]$/.test(raw)) nesting = Math.max(0, nesting - 1);
    result.push({ raw, gap, kind });
    offset = end;
    gap = '';
  }
  return result;
}

interface Expression {
  tex: string;
  end: number;
  inner?: string;
  strong: boolean;
}

function power(op: string): number {
  if (/^(?:=|<|>|<=|>=|!=|≤|≥|≠|∈|∉|⊂|⊥|∥|\/\/|⇒|⇔|=>|<=>)$/.test(op)) return 10;
  if (/^[+\-−±∪∩]$/.test(op)) return 20;
  if (/^[*/×÷·.]$/.test(op)) return 30;
  if (op === '^' || op === '_') return 40;
  return 0;
}

function parseExpression(
  tokens: Lexeme[],
  start: number,
  minimum = 0,
  depth = 0,
): Expression | undefined {
  const first = tokens[start];
  if (!first || depth > 128 || first.kind === 'prose' || first.kind === 'label' ||
      first.kind === 'break' || first.kind === 'inline') return undefined;

  const raw = first.raw;
  let left: Expression;
  if (closing[raw]) {
    let inside = parseExpression(tokens, start + 1, 0, depth + 1);
    if (!inside) return undefined;
    while (tokens[inside.end]?.raw === ',') {
      const next = parseExpression(tokens, inside.end + 1, 0, depth + 1);
      if (!next) return undefined;
      inside = { tex: inside.tex + ', ' + next.tex, end: next.end, strong: true };
    }
    if (tokens[inside.end]?.raw !== closing[raw]) return undefined;
    left = {
      tex: raw + inside.tex + closing[raw],
      inner: raw === '(' || raw === '{' ? inside.tex : undefined,
      end: inside.end + 1,
      strong: inside.strong,
    };
  } else if (roots[raw] || /^[+\-−±]$/.test(raw)) {
    const right = parseExpression(tokens, start + 1, roots[raw] ? 41 : 35, depth + 1);
    if (!right) return undefined;
    left = {
      tex: roots[raw] ? roots[raw] + '{' + (right.inner ?? right.tex) + '}' :
        (symbols[raw] ?? raw) + right.tex,
      end: right.end,
      strong: true,
    };
  } else if (first.kind === 'value') {
    left = {
      tex: symbols[raw] ?? raw,
      end: start + 1,
      strong: !!symbols[raw] || /^[A-Z]|^\\/.test(raw),
    };
  } else {
    return undefined;
  }

  while (left.end < tokens.length) {
    const token = tokens[left.end]!;
    const op = token.raw;
    if (token.gap.includes('\n') || token.kind === 'label') break;
    if (/^[²³⁴°']$/.test(op)) {
      if (minimum > 40) break;
      left = { tex: left.tex + (symbols[op] ?? op), end: left.end + 1, strong: true };
      continue;
    }

    const implicit = token.kind === 'value' || !!closing[op] || !!roots[op];
    if (implicit && token.gap && !closing[op] && !/^\d/.test(tokens[left.end - 1]!.raw)) break;
    const precedence = implicit ? 30 : power(op);
    if (!precedence || precedence < minimum) break;

    const right = parseExpression(
      tokens,
      left.end + (implicit ? 0 : 1),
      precedence === 40 ? precedence : precedence + 1,
      depth + 1,
    );
    if (!right) break;

    let tex: string;
    if (op === '/') {
      tex = '\\frac{' + (left.inner ?? left.tex) + '}{' + (right.inner ?? right.tex) + '}';
    } else if (precedence === 40) {
      const exponent = right.inner ?? right.tex;
      tex = left.tex + op + (/^[a-zA-Z0-9]$/.test(exponent) ? exponent : '{' + exponent + '}');
    } else if (implicit) {
      tex = left.tex + (token.gap || /\\[a-zA-Z]+$/.test(left.tex) ? ' ' : '') + right.tex;
    } else {
      const operator = symbols[op] ?? operators[op] ?? op;
      const compact = !token.gap && !tokens[left.end + 1]!.gap && /^[+\-]$/.test(operator);
      tex = left.tex + (compact ? operator : ' ' + operator + ' ') + right.tex;
    }
    left = { tex, end: right.end, strong: true };
  }
  return left;
}

interface TextToken {
  tex: string;
  visible: number;
  gap: string;
  math: boolean;
  label: boolean;
  paragraph: boolean;
}

function visibleLength(tex: string): number {
  return tex.replace(/\\(?:textbf|text|mathrm|mathbb|widehat|frac)\b|[{}]/g, '')
    .replace(/\\[a-zA-Z]+|\\./g, 'x').replace(/\s+/g, ' ').length;
}

function tokenizeParagraph(source: string, unicodeOnly = false): TextToken[] {
  const words = lex(source);
  const tokens: TextToken[] = [];
  let paragraph = true;
  for (let i = 0; i < words.length;) {
    const word = words[i]!;
    if (word.kind === 'break') {
      paragraph = true;
      i++;
      continue;
    }

    const isLabel = word.kind === 'label';
    paragraph = paragraph || word.gap.includes('\n') || isLabel;
    const expression = parseExpression(words, i);
    const raw = words.slice(i, expression?.end ?? i + 1).map((part, index) =>
      (index ? part.gap : '') + part.raw).join('');
    const math = word.kind === 'inline' || unicodeMath.test(raw) ||
      (!unicodeOnly && !!expression?.strong);
    const tex = word.kind === 'inline' ? word.raw.slice(1, -1).trim() :
      math ? expression?.tex ?? (roots[word.raw] ? roots[word.raw] + '{}' : symbols[word.raw] ?? word.raw) :
      raw;

    const previous = tokens[tokens.length - 1];
    if (!paragraph && previous && !word.gap && !previous.label && previous.math === math) {
      previous.tex += /\\[a-zA-Z]+$/.test(previous.tex) && /^[a-zA-Z]/.test(tex) ? ' ' + tex : tex;
      previous.visible += visibleLength(tex);
    } else if (!unicodeOnly && !paragraph && previous && !word.gap && !math && /^[.,;:?!]+$/.test(tex)) {
      previous.tex += '\\text{' + tex + '}';
      previous.visible += tex.length;
    } else {
      tokens.push({
        tex, visible: math ? visibleLength(tex) : tex.length, gap: word.gap,
        math, label: isLabel, paragraph,
      });
    }
    paragraph = false;
    i = expression?.end ?? i + 1;
  }
  return tokens;
}

function renderLine(tokens: TextToken[], bold: boolean): string {
  let result = '';
  let text = '';
  const flush = (): void => {
    if (text) result += '\\text{' + escapeText(text) + '}';
    text = '';
  };

  for (const [index, token] of tokens.entries()) {
    const space = index > 0 && token.gap ? ' ' : '';
    if (token.label && bold && index === 0) {
      result += '\\textbf{' + escapeText(token.tex) + '}';
    } else if (token.math) {
      flush();
      result += (space ? '\\; ' : '') + token.tex;
    } else {
      text += space + token.tex;
    }
  }
  flush();
  return enforcePureLatex(result);
}

function convertUnicode(source: string): string {
  if (!unicodeMath.test(source)) return source;
  const words = lex(source);
  let output = '';
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    output += word.gap;
    if (roots[word.raw] && word.raw !== 'sqrt') {
      const radical = parseExpression(words, i, 41);
      if (radical) {
        output += radical.tex;
        i = radical.end - 1;
        continue;
      }
    }

    const converted = symbols[word.raw] ?? (roots[word.raw] ? roots[word.raw] + '{}' : word.raw);
    if (/\\[a-zA-Z]+$/.test(output) && /^[a-zA-Z]/.test(converted)) output += ' ';
    output += word.kind === 'value' && word.raw.startsWith('\\') && unicodeMath.test(word.raw)
      ? word.raw.replace(/[^{}]+/g, part => part === word.raw ? part : convertUnicode(part))
      : converted;
  }
  return output + (source.match(/\s+$/)?.[0] ?? '');
}

export function enforcePureLatex(tex: string): string {
  if (!unicodeMath.test(tex)) return tex;
  let output = '';
  let offset = 0;
  for (let i = 0; i < tex.length; i++) {
    if (tex[i] !== '\\') continue;
    const end = commandEnd(tex, i);
    const command = tex.slice(i, end);
    if (/^\\text(?:bf|it|rm|sf|tt)?$/.test(command) && tex[end] === '{') {
      const next = groupEnd(tex, end);
      if (next > 0) {
        const content = tex.slice(end + 1, next - 1);
        if (unicodeMath.test(content)) {
          output += convertUnicode(tex.slice(offset, i));
          const tokens = tokenizeParagraph(content, true);
          let text = '';
          for (const token of tokens) {
            text += token.gap;
            if (token.math) {
              if (text) output += command + '{' + text + '}';
              output += token.tex;
              text = '';
            } else {
              text += token.tex;
            }
          }
          text += content.match(/\s+$/)?.[0] ?? '';
          if (text) output += command + '{' + text + '}';
          offset = next;
        }
        i = next - 1;
        continue;
      }
    }
    i = end - 1;
  }

  output += convertUnicode(tex.slice(offset));
  return output.replace(new RegExp(unicodeMath.source, 'gu'),
    (ch, index: number) => (symbols[ch] ?? roots[ch]) +
      (/[a-zA-Z]/.test(output[index + 1] ?? '') ? ' ' : ''));
}

export function lineToLatex(rawLine: string, allowLeadingOptionBold = true): string {
  return renderLine(tokenizeParagraph(rawLine.trim()), allowLeadingOptionBold);
}

function reflow(rawText: string, fits: (tex: string, visible: number) => boolean): string {
  const tokens = tokenizeParagraph(rawText.trim());
  const lines: string[] = [];
  let start = 0;
  while (start < tokens.length) {
    let end = start;
    let visible = 0;
    let best = '';
    while (end < tokens.length && (end === start || !tokens[end]!.paragraph)) {
      const token = tokens[end]!;
      const next = visible + token.visible + (end > start && token.gap ? 1 : 0);
      const candidate = renderLine(tokens.slice(start, end + 1), tokens[start]!.paragraph);
      if (end > start && !tokens[end - 1]!.label && !fits(candidate, next)) break;
      visible = next;
      best = candidate;
      end++;
    }
    lines.push(best);
    start = end;
  }

  if (!lines.length) return `\\text{${tr('Đề bài', 'Problem')}}`;
  if (lines.length === 1) return lines[0]!;
  return '\\begin{aligned}&' + lines.join(' \\\\ &') + '\\end{aligned}';
}

export function formatProblemToCompactLatex(rawText: string, maxCharsPerLine = 46): string {
  return reflow(rawText, (_, visible) => visible <= maxCharsPerLine);
}

export function formatProblemForBoxWidth(
  rawText: string,
  boxWidthPx: number,
  fontSize: number,
  renderStyle?: 'latex' | 'handwriting',
): string {
  return reflow(rawText, tex => measureLatexSize(tex, fontSize, renderStyle).width <= boxWidthPx);
}

function unescapeText(text: string): string {
  return text.replace(/\\([%#_{}&$])/g, '$1')
    .replace(/\\textbackslash\{\}/g, '\\')
    .replace(/\\textasciitilde\{\}/g, '~')
    .replace(/\\textasciicircum\{\}/g, '^');
}

export function latexBlockToInlineSource(tex: string): string {
  const source = enforcePureLatex(tex.trim())
    .replace(/^\\begin\{aligned\*?\}(?:\[[tbc]\])?/, '')
    .replace(/\\end\{aligned\*?\}$/, '');
  const lines: string[] = [];
  let line = '';
  let math = '';
  let environment = 0;

  const flush = (): void => {
    if (math.trim()) {
      const value = math.trim();
      line += (line && !/\s$/.test(line) ? ' ' : '') + '$' + value + '$';
    }
    math = '';
  };

  for (let i = 0; i < source.length;) {
    const ch = source[i]!;
    if (ch === '$') {
      const next = inlineEnd(source, i);
      if (next > 0) {
        math += source.slice(i + 1, next - 1);
        i = next;
        continue;
      }
    }
    if (ch === '{') {
      const next = groupEnd(source, i);
      if (next > 0) {
        math += source.slice(i, next);
        i = next;
        continue;
      }
    }
    if (ch === '\\') {
      const end = commandEnd(source, i);
      const command = source.slice(i, end);
      const arg = end + (source.slice(end).match(/^\s*/)?.[0].length ?? 0);
      if (command === '\\begin') environment++;
      if (command === '\\end') environment = Math.max(0, environment - 1);
      if (!environment && command === '\\\\') {
        flush();
        if (line.trim()) lines.push(line.trim());
        line = '';
        i = source[end] === '[' ? Math.max(end, groupEnd(source, end)) : end;
        continue;
      }
      if (!environment && /^\\text(?:bf|it|rm|sf|tt)?$/.test(command) && source[arg] === '{') {
        const next = groupEnd(source, arg);
        if (next > 0) {
          flush();
          const text = unescapeText(source.slice(arg + 1, next - 1)).replace(/\$/g, '\\$');
          if (line && !/\s$/.test(line) && !/^[\s.,;:?!)]/.test(text)) line += ' ';
          line += text;
          i = next;
          continue;
        }
      }
      if (!environment && /^\\(?:quad|qquad|;|,| )$/.test(command)) {
        if (math.trim()) math += command;
        else line += ' ';
      } else {
        math += command;
      }
      i = end;
      continue;
    }
    if (ch === '&' && !environment) math += ' ';
    else math += ch;
    i++;
  }

  flush();
  if (line.trim()) lines.push(line.trim());
  return lines.join('\n');
}

function plainMath(tex: string): string {
  let result = '';
  for (let i = 0; i < tex.length;) {
    if (tex[i] !== '\\') {
      result += tex[i++];
      continue;
    }

    const end = commandEnd(tex, i);
    const command = tex.slice(i, end);
    const degree = command === '\\sqrt' ? /^\[\d+\]/.exec(tex.slice(end))?.[0] : undefined;
    const arg = end + (degree?.length ?? 0);
    const next = tex[arg] === '{' ? groupEnd(tex, arg) : -1;
    if (next > 0 && /^(?:\\frac|\\sqrt|\\widehat|\\mathbb)$/.test(command)) {
      const content = plainMath(tex.slice(arg + 1, next - 1));
      if (command === '\\frac' && tex[next] === '{') {
        const last = groupEnd(tex, next);
        if (last > 0) {
          const denominator = plainMath(tex.slice(next + 1, last - 1));
          result += (/[+\-/ ]/.test(content) ? '(' + content + ')' : content) + '/' +
            (/[+\-/ ]/.test(denominator) ? '(' + denominator + ')' : denominator);
          i = last;
          continue;
        }
      } else if (command !== '\\frac') {
        result += command === '\\sqrt' ? (degree === '[3]' ? '∛' : degree === '[4]' ? '∜' : 'sqrt') +
          '(' + content + ')' : command === '\\widehat' ? '∠' + content : content;
        i = next;
        continue;
      }
    }

    result += command === '\\parallel' ? '//' : command === '\\triangle' ? '△' :
      /^\\(?:quad|qquad|;|,| )$/.test(command) ? ' ' :
      Object.keys(symbols).find(key => symbols[key] === command) ?? command;
    i = end;
  }
  return result;
}

export function extractPlainTextFromLatex(tex: string): string {
  return lex(latexBlockToInlineSource(tex)).map(token => token.gap +
    (token.kind === 'inline' ? plainMath(token.raw.slice(1, -1)) : unescapeText(token.raw)))
    .join('').replace(/[ \t]+/g, ' ').trim();
}

export function ensureCompactMultilineLatex(tex: string, maxVisibleCharsPerLine = 52): string {
  const pure = enforcePureLatex(tex.trim());
  if (!pure) return `\\text{${tr('Đề bài', 'Problem')}}`;
  if (pure.includes('\\\\') || visibleLength(pure) <= maxVisibleCharsPerLine) return pure;
  return formatProblemToCompactLatex(latexBlockToInlineSource(pure), maxVisibleCharsPerLine);
}
