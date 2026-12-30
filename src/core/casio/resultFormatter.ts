import Decimal from 'decimal.js';
import type {
  DisplayFormat,
  FormattedResult,
  MathContext,
  MathNode,
  MathValue,
  Rational,
  Scalar,
  Slot,
} from './types';

import {
  isScalar,
  primeFactorize,
  scalarToDec,
  valAbs,
  valArg,
} from './mathKernel';

const Dec = Decimal.clone({
  precision: 48,
  rounding: Decimal.ROUND_HALF_UP,
});

interface Rendered {
  text: string;
  latex: string;
  node?: MathNode;
}

interface NodeFactory {
  token(text: string): MathNode;
  slot(children: MathNode[]): Slot;
  fraction(numerator: MathNode[], denominator: MathNode[]): MathNode;
  sqrt(radicand: bigint): MathNode;
}

function createNodeFactory(): NodeFactory {
  let nextId = 0;

  const id = (): string => `result-${nextId++}`;

  const token = (text: string): MathNode => ({
    id: id(),
    kind: 'token',
    text,
  });

  const slot = (children: MathNode[]): Slot => ({
    id: id(),
    children,
  });

  return {
    token,
    slot,

    fraction(numerator, denominator) {
      return {
        id: id(),
        kind: 'fraction',
        numerator: slot(numerator),
        denominator: slot(denominator),
      };
    },

    sqrt(radicand) {
      return {
        id: id(),
        kind: 'sqrt',
        radicand: slot([token(radicand.toString())]),
      };
    },
  };
}

function absBig(value: bigint): bigint {
  return value < 0n ? -value : value;
}

function trimDecimal(value: string): string {
  if (!value.includes('.')) {
    return value;
  }

  return value.replace(/0+$/, '').replace(/\.$/, '');
}

function displayDigits(ctx: MathContext): number {
  return ctx.model === 'fx580vnx' ? 10 : 12;
}

function scientific(
  value: Decimal,
  digits: number,
  preserveZeros: boolean,
): Rendered {
  const count = Math.max(1, digits);
  const rounded = value.toSignificantDigits(count);

  if (rounded.isZero()) {
    const text = preserveZeros
      ? new Dec(0).toFixed(count - 1)
      : '0';

    return { text, latex: text };
  }

  const exponent = rounded.e;
  const mantissa = rounded.div(new Dec(10).pow(exponent));

  const fixed = mantissa.toFixed(count - 1);
  const text = preserveZeros ? fixed : trimDecimal(fixed);

  return {
    text: `${text}×10^${exponent}`,
    latex: `${text}\\times10^{${exponent}}`,
  };
}

function renderDecimal(value: Scalar, ctx: MathContext): Rendered {
  const d = new Dec(scalarToDec(value));
  const spec = ctx.numberFormat;
  const digits = displayDigits(ctx);

  if (spec.kind === 'fix') {
    const places = Math.max(0, Math.min(9, Math.trunc(spec.digits)));
    const rounded = d.toDecimalPlaces(places);

    if (rounded.abs().gte('1e10')) {
      return scientific(rounded, digits, false);
    }

    const text = rounded.isZero()
      ? new Dec(0).toFixed(places)
      : rounded.toFixed(places);

    return { text, latex: text };
  }

  if (spec.kind === 'sci') {
    const count = spec.digits === 0
      ? 10
      : Math.max(1, Math.min(10, Math.trunc(spec.digits)));

    return scientific(d, count, true);
  }

  const rounded = d.toSignificantDigits(digits);
  const magnitude = rounded.abs();
  const threshold = spec.variant === 1 ? '1e-2' : '1e-9';

  if (
    !rounded.isZero() &&
    (magnitude.lt(threshold) || magnitude.gte('1e10'))
  ) {
    return scientific(rounded, digits, false);
  }

  const text = rounded.isZero()
    ? '0'
    : trimDecimal(rounded.toFixed());

  return { text, latex: text };
}

function renderRational(
  value: Rational,
  mixed: boolean,
  factory: NodeFactory,
): Rendered {
  const { p, q } = value;

  if (q === 1n) {
    const text = p.toString();

    return { text, latex: text };
  }

  if (mixed && absBig(p) > q) {
    const negative = p < 0n;
    const whole = absBig(p) / q;
    const remainder = absBig(p) % q;
    const sign = negative ? '-' : '';

    if (remainder === 0n) {
      const text = `${sign}${whole}`;

      return { text, latex: text };
    }

    return {
      text: `${sign}${whole} ${remainder}/${q}`,
      latex: `${sign}${whole}\\frac{${remainder}}{${q}}`,
      node: {
        id: factory.slot([]).id,
        kind: 'mixedFraction',
        whole: factory.slot([factory.token(`${sign}${whole}`)]),
        numerator: factory.slot([factory.token(remainder.toString())]),
        denominator: factory.slot([factory.token(q.toString())]),
      },
    };
  }

  const sign = p < 0n ? '-' : '';
  const numerator = absBig(p);

  return {
    text: `${sign}${numerator}/${q}`,
    latex: `${sign}\\frac{${numerator}}{${q}}`,
    node: factory.fraction(
      [factory.token(p.toString())],
      [factory.token(q.toString())],
    ),
  };
}

function renderRadicalTerm(
  coefficient: Rational,
  radicand: bigint,
  factory: NodeFactory,
): Rendered {
  if (radicand === 1n) {
    return renderRational(coefficient, false, factory);
  }

  const { p, q } = coefficient;
  const sign = p < 0n ? '-' : '';
  const numerator = absBig(p);

  const rootText = `√${radicand}`;
  const rootLatex = `\\sqrt{${radicand}}`;

  const coefficientText = numerator === 1n
    ? ''
    : numerator.toString();

  const textNumerator = `${coefficientText}${rootText}`;
  const latexNumerator = `${coefficientText}${rootLatex}`;

  const numeratorNodes: MathNode[] = [];

  if (sign) {
    numeratorNodes.push(factory.token('-'));
  }

  if (numerator !== 1n) {
    numeratorNodes.push(factory.token(numerator.toString()));
  }

  numeratorNodes.push(factory.sqrt(radicand));

  if (q === 1n) {
    return {
      text: `${sign}${textNumerator}`,
      latex: `${sign}${latexNumerator}`,
      node: numeratorNodes.length === 1
        ? numeratorNodes[0]
        : undefined,
    };
  }

  return {
    text: `${sign}${textNumerator}/${q}`,
    latex: `${sign}\\frac{${latexNumerator}}{${q}}`,
    node: factory.fraction(
      numeratorNodes,
      [factory.token(q.toString())],
    ),
  };
}

function renderPi(value: Rational, factory: NodeFactory): Rendered {
  if (value.p === 0n) {
    return { text: '0', latex: '0' };
  }

  const sign = value.p < 0n ? '-' : '';
  const magnitude = absBig(value.p);
  const coefficient = magnitude === 1n ? '' : magnitude.toString();

  const numeratorText = `${coefficient}π`;
  const numeratorLatex = `${coefficient}\\pi`;

  if (value.q === 1n) {
    return {
      text: sign + numeratorText,
      latex: sign + numeratorLatex,
    };
  }

  const children: MathNode[] = [];

  if (sign) {
    children.push(factory.token('-'));
  }

  if (coefficient) {
    children.push(factory.token(coefficient));
  }

  children.push(factory.token('π'));

  return {
    text: `${sign}${numeratorText}/${value.q}`,
    latex: `${sign}\\frac{${numeratorLatex}}{${value.q}}`,
    node: factory.fraction(
      children,
      [factory.token(value.q.toString())],
    ),
  };
}

function renderExact(
  scalar: Scalar,
  ctx: MathContext,
  mixed: boolean,
  factory: NodeFactory,
): Rendered {
  switch (scalar.kind) {
    case 'rational':
      return renderRational(scalar.value, mixed, factory);

    case 'decimal':
      return renderDecimal(scalar, ctx);

    case 'piMultiple':
      return renderPi(scalar.coefficient, factory);

    case 'radicalSum': {
      const terms = scalar.terms.filter(term => term.coefficient.p !== 0n);

      if (terms.length === 0) {
        return { text: '0', latex: '0' };
      }

      if (terms.length === 1) {
        return renderRadicalTerm(
          terms[0].coefficient,
          terms[0].radicand,
          factory,
        );
      }

      let text = '';
      let latex = '';

      for (const term of terms) {
        const negative = term.coefficient.p < 0n;
        const rendered = renderRadicalTerm(
          {
            p: absBig(term.coefficient.p),
            q: term.coefficient.q,
          },
          term.radicand,
          factory,
        );

        const separator = negative ? '-' : text ? '+' : '';

        text += separator + rendered.text;
        latex += separator + rendered.latex;
      }

      return { text, latex };
    }
  }
}

function renderDms(scalar: Scalar): Rendered {
  const d = new Dec(scalarToDec(scalar));
  const sign = d.isNegative() ? '-' : '';

  // Quantize total arcseconds first so carries are exact.
  const hundredths = d.abs()
    .mul(360_000)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP);

  const total = BigInt(hundredths.toFixed(0));
  const degrees = total / 360_000n;
  const minutes = (total % 360_000n) / 6_000n;
  const secondHundredths = total % 6_000n;

  const seconds = secondHundredths / 100n;
  const fraction = (secondHundredths % 100n)
    .toString()
    .padStart(2, '0');

  const prefix = total === 0n ? '' : sign;
  const minuteText = minutes.toString().padStart(2, '0');
  const secondText = seconds.toString().padStart(2, '0');

  return {
    text: `${prefix}${degrees}°${minuteText}'${secondText}.${fraction}"`,
    latex:
      `${prefix}${degrees}^{\\circ}` +
      `${minuteText}^{\\prime}` +
      `${secondText}.${fraction}^{\\prime\\prime}`,
  };
}

function renderEngineering(
  scalar: Scalar,
  ctx: MathContext,
  engShift: number,
): Rendered {
  const d = new Dec(scalarToDec(scalar));

  if (d.isZero()) {
    return { text: '0', latex: '0' };
  }

  const digits = displayDigits(ctx);
  const rounded = d.toSignificantDigits(digits);

  const shift = Number.isFinite(engShift)
    ? Math.max(-999, Math.min(999, Math.trunc(engShift)))
    : 0;

  const exponent = Math.floor(rounded.e / 3) * 3 + shift * 3;
  const mantissa = rounded.div(new Dec(10).pow(exponent));
  const text = trimDecimal(mantissa.toFixed());

  return {
    text: `${text}×10^${exponent}`,
    latex: `${text}\\times10^{${exponent}}`,
  };
}

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '-': '⁻',
};

function superscript(value: number): string {
  return Array.from(
    value.toString(),
    digit => SUPERSCRIPT_DIGITS[digit] ?? digit,
  ).join('');
}

function renderFactors(scalar: Scalar): Rendered | undefined {
  let n: bigint;

  if (scalar.kind === 'rational' && scalar.value.q === 1n) {
    n = scalar.value.p;
  } else if (scalar.kind === 'decimal') {
    const d = scalarToDec(scalar);

    if (
      !d.isInteger() ||
      d.lte(0) ||
      d.gt('10000000000')
    ) {
      return undefined;
    }

    n = BigInt(d.toFixed(0));
  } else {
    return undefined;
  }

  if (n <= 0n || n > 10_000_000_000n) {
    return undefined;
  }

  if (n === 1n) {
    return { text: '1', latex: '1' };
  }

  const factors = primeFactorize(n);

  return {
    text: factors.map(({ prime, exp }) =>
      exp === 1 ? prime.toString() : `${prime}${superscript(exp)}`,
    ).join('×'),

    latex: factors.map(({ prime, exp }) =>
      exp === 1 ? prime.toString() : `${prime}^{${exp}}`,
    ).join('\\times'),
  };
}

function hasExactAlternative(value: MathValue): boolean {
  switch (value.kind) {
    case 'rational':
      return value.value.q !== 1n;

    case 'radicalSum':
    case 'piMultiple':
      return true;

    case 'decimal':
      return false;

    case 'complex':
      return true;

    case 'vector':
      return value.values.some(hasExactAlternative);

    case 'matrix':
      return value.rows.some(row => row.some(hasExactAlternative));
  }
}

function chooseDefaultFormat(ctx: MathContext): DisplayFormat {
  return ctx.inputOutput === 'MathI/DecimalO' ||
    ctx.inputOutput === 'LineI/DecimalO'
    ? 'decimal'
    : 'exact';
}

function renderScalar(
  scalar: Scalar,
  ctx: MathContext,
  format: DisplayFormat,
  engShift: number,
  factory: NodeFactory,
): Rendered {
  switch (format) {
    case 'decimal':
      return renderDecimal(scalar, ctx);

    case 'mixed':
      return renderExact(scalar, ctx, true, factory);

    case 'dms':
      return renderDms(scalar);

    case 'eng':
      return renderEngineering(scalar, ctx, engShift);

    case 'fact':
      return renderFactors(scalar) ??
        renderExact(scalar, ctx, false, factory);

    default:
      return renderExact(scalar, ctx, false, factory);
  }
}

function negateScalar(value: Scalar): Scalar {
  switch (value.kind) {
    case 'rational':
      return {
        kind: 'rational',
        value: { p: -value.value.p, q: value.value.q },
      };

    case 'piMultiple':
      return {
        kind: 'piMultiple',
        coefficient: {
          p: -value.coefficient.p,
          q: value.coefficient.q,
        },
      };

    case 'decimal':
      return {
        kind: 'decimal',
        value: new Dec(value.value).neg().toString(),
      };

    case 'radicalSum':
      return {
        kind: 'radicalSum',
        terms: value.terms.map(term => ({
          radicand: term.radicand,
          coefficient: {
            p: -term.coefficient.p,
            q: term.coefficient.q,
          },
        })),
      };
  }
}

function renderComplex(
  value: Extract<MathValue, { kind: 'complex' }>,
  ctx: MathContext,
  format: DisplayFormat,
  factory: NodeFactory,
): Rendered {
  const polar =
    format === 'polar' ||
    (format !== 'rect' && ctx.complexFormat === 'polar');

  const componentFormat: DisplayFormat =
    format === 'decimal' ? 'decimal' :
      format === 'mixed' ? 'mixed' : 'exact';

  const render = (scalar: Scalar): Rendered =>
    renderScalar(scalar, ctx, componentFormat, 0, factory);

  if (polar) {
    const radius = valAbs(value, ctx);
    const theta = scalarToDec(radius).isZero()
      ? { kind: 'rational' as const, value: { p: 0n, q: 1n } }
      : valArg(value, ctx);

    const r = render(radius);
    const t = render(theta);

    return {
      text: `${r.text}∠${t.text}`,
      latex: `${r.latex}\\angle ${t.latex}`,
    };
  }

  const re = scalarToDec(value.re);
  const im = scalarToDec(value.im);

  if (im.isZero()) {
    return render(value.re);
  }

  const negative = im.isNegative();
  const magnitude = negative ? negateScalar(value.im) : value.im;
  const unitCoefficient = scalarToDec(magnitude).eq(1);

  const realPart = re.isZero()
    ? { text: '', latex: '' }
    : render(value.re);

  const imaginaryPart = unitCoefficient
    ? { text: '', latex: '' }
    : render(magnitude);

  const needsParentheses =
    magnitude.kind === 'radicalSum' &&
    magnitude.terms.length > 1;

  const imaginaryText = needsParentheses
    ? `(${imaginaryPart.text})i`
    : `${imaginaryPart.text}i`;

  const imaginaryLatex = needsParentheses
    ? `\\left(${imaginaryPart.latex}\\right)\\mathrm{i}`
    : `${imaginaryPart.latex}\\mathrm{i}`;

  const sign = negative ? '-' : re.isZero() ? '' : '+';

  return {
    text: realPart.text + sign + imaginaryText,
    latex: realPart.latex + sign + imaginaryLatex,
  };
}

export function formatMathValue(
  value: MathValue,
  ctx: MathContext,
  format?: DisplayFormat,
  engShift = 0,
): FormattedResult {
  let activeFormat = format ?? chooseDefaultFormat(ctx);

  const factory = createNodeFactory();

  if (activeFormat === 'fact') {
    if (!isScalar(value) || renderFactors(value) === undefined) {
      activeFormat = 'exact';
    }
  }

  if (
    (activeFormat === 'polar' || activeFormat === 'rect') &&
    value.kind !== 'complex'
  ) {
    activeFormat = 'exact';
  }

  let rendered: Rendered;

  if (isScalar(value)) {
    rendered = renderScalar(
      value,
      ctx,
      activeFormat,
      engShift,
      factory,
    );
  } else if (value.kind === 'complex') {
    rendered = renderComplex(value, ctx, activeFormat, factory);
  } else {
    const componentFormat =
      activeFormat === 'decimal' ? 'decimal' : 'exact';

    const render = (scalar: Scalar): Rendered =>
      renderScalar(scalar, ctx, componentFormat, 0, factory);

    if (value.kind === 'vector') {
      const components = value.values.map(render);

      rendered = {
        text: `[${components.map(component => component.text).join(', ')}]`,
        latex:
          '\\begin{bmatrix}' +
          components.map(component => component.latex).join(' & ') +
          '\\end{bmatrix}',
      };
    } else {
      const rows = value.rows.map(row => row.map(render));

      rendered = {
        text:
          '[' +
          rows.map(row =>
            `[${row.map(component => component.text).join(', ')}]`,
          ).join(', ') +
          ']',

        latex:
          '\\begin{bmatrix}' +
          rows.map(row =>
            row.map(component => component.latex).join(' & '),
          ).join(' \\\\ ') +
          '\\end{bmatrix}',
      };
    }
  }

  const result: FormattedResult = {
    displayText: rendered.text,
    latex: rendered.latex,
    format: activeFormat,
    canToggleExact: hasExactAlternative(value),
  };

  if (rendered.node !== undefined) {
    result.displayNode = rendered.node;
  }

  return result;
}

const LATEX_TOKENS: Readonly<Record<string, string>> = {
  '×': '\\times ',
  '*': '\\times ',
  '÷': '\\div ',
  '/': '/',
  '−': '-',
  '–': '-',
  '(-)': '-',
  'π': '\\pi ',
  '√': '\\sqrt{}',
  '²': '^{2}',
  '³': '^{3}',
  '⁻¹': '^{-1}',
  '°': '^{\\circ}',
  '%': '\\%',
  '∠': '\\angle ',
  'sin': '\\sin ',
  'cos': '\\cos ',
  'tan': '\\tan ',
  'sin⁻¹': '\\sin^{-1}',
  'cos⁻¹': '\\cos^{-1}',
  'tan⁻¹': '\\tan^{-1}',
  'asin': '\\sin^{-1}',
  'acos': '\\cos^{-1}',
  'atan': '\\tan^{-1}',
  'ln': '\\ln ',
  'log': '\\log ',
  'Abs': '\\operatorname{Abs}',
  'Arg': '\\arg ',
  'Conjg': '\\operatorname{Conjg}',
  'ReP': '\\operatorname{Re}',
  'ImP': '\\operatorname{Im}',
  'Det': '\\det ',
  'Trn': '\\operatorname{Trn}',
  'DotP': '\\operatorname{DotP}',
  'Angle': '\\operatorname{Angle}',
  'UnitV': '\\operatorname{UnitV}',
  'Pol': '\\operatorname{Pol}',
  'Rec': '\\operatorname{Rec}',
  'GCD': '\\operatorname{GCD}',
  'LCM': '\\operatorname{LCM}',
  'Int': '\\operatorname{Int}',
  'Intg': '\\operatorname{Intg}',
  'Rnd': '\\operatorname{Rnd}',
  'Ran#': '\\operatorname{Ran\\#}',
  'RanInt': '\\operatorname{RanInt}',
  'nPr': '\\mathbin{\\mathrm{P}}',
  'nCr': '\\mathbin{\\mathrm{C}}',
  'AND': '\\mathbin{\\mathrm{AND}}',
  'OR': '\\mathbin{\\mathrm{OR}}',
  'XOR': '\\mathbin{\\mathrm{XOR}}',
  'XNOR': '\\mathbin{\\mathrm{XNOR}}',
  'NOT': '\\operatorname{NOT}',
  'Ans': '\\mathrm{Ans}',
  'PreAns': '\\mathrm{PreAns}',
};

const LATEX_TOKEN_PATTERN = new RegExp(
  Object.keys(LATEX_TOKENS)
    .sort((a, b) => b.length - a.length)
    .map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|') +
    '|Mat(?:Ans|[ABCD])|Vct(?:Ans|[ABCD])|[{}_&#\\\\$]',
  'g',
);

function tokenToLatex(text: string): string {
  return text.replace(LATEX_TOKEN_PATTERN, token => {
    if (token in LATEX_TOKENS) {
      return LATEX_TOKENS[token];
    }

    if (/^(?:Mat|Vct)/.test(token)) {
      return `\\mathrm{${token}}`;
    }

    if (token === '\\') {
      return '\\backslash ';
    }

    return `\\${token}`;
  });
}

function nodeToLatex(node: MathNode): string {
  switch (node.kind) {
    case 'token':
      return tokenToLatex(node.text);

    case 'fraction':
      return (
        `\\frac{${slotToLatex(node.numerator)}}` +
        `{${slotToLatex(node.denominator)}}`
      );

    case 'mixedFraction':
      return (
        slotToLatex(node.whole) +
        `\\frac{${slotToLatex(node.numerator)}}` +
        `{${slotToLatex(node.denominator)}}`
      );

    case 'sqrt':
      return `\\sqrt{${slotToLatex(node.radicand)}}`;

    case 'nthRoot':
      return (
        `\\sqrt[${slotToLatex(node.degree)}]` +
        `{${slotToLatex(node.radicand)}}`
      );

    case 'power':
      return `^{${slotToLatex(node.exponent)}}`;

    case 'logBase':
      return (
        `\\log_{${slotToLatex(node.base)}}` +
        `\\left(${slotToLatex(node.argument)}\\right)`
      );

    case 'integral':
      return (
        `\\int_{${slotToLatex(node.lower)}}` +
        `^{${slotToLatex(node.upper)}}` +
        `${slotToLatex(node.integrand)}\\,\\mathrm{d}x`
      );

    case 'derivative':
      return (
        '\\left.\\frac{\\mathrm{d}}{\\mathrm{d}x}' +
        `\\left(${slotToLatex(node.expression)}\\right)` +
        `\\right|_{x=${slotToLatex(node.point)}}`
      );

    case 'sum':
      return (
        `\\sum_{x=${slotToLatex(node.lower)}}` +
        `^{${slotToLatex(node.upper)}}` +
        `\\left(${slotToLatex(node.body)}\\right)`
      );

    case 'product':
      return (
        `\\prod_{x=${slotToLatex(node.lower)}}` +
        `^{${slotToLatex(node.upper)}}` +
        `\\left(${slotToLatex(node.body)}\\right)`
      );

    case 'abs':
      return `\\left|${slotToLatex(node.argument)}\\right|`;
  }
}

export function slotToLatex(slot: Slot): string {
  let latex = '';
  let pendingText = '';

  const flushText = (): void => {
    latex += tokenToLatex(pendingText);
    pendingText = '';
  };

  for (const node of slot.children) {
    if (node.kind === 'token') {
      pendingText += node.text;
    } else {
      flushText();
      latex += nodeToLatex(node);
    }
  }

  flushText();

  return latex;
}
