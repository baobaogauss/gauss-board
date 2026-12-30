// =============================================================================
// English Math-to-Speech Normalizer for TTS (WAV & Web Speech fallback)
// Converts LaTeX formulas & geometry notation into natural spoken English!
// =============================================================================

export function latexToEnglishSpeech(raw: string): string {
  if (!raw || !raw.trim()) return '';

  let s = raw
    // Strip alignment & cases wrappers
    .replace(/\\begin\{aligned\*?\}|\\end\{aligned\*?\}|\\begin\{cases\}|\\end\{cases\}/g, ' ')
    .replace(/\\\\/g, '. ')
    .replace(/&/g, ' ')
    // Unwrap \text{...}, \textbf{...}, \mathrm{...}
    .replace(/\\text(?:bf|it|rm|sf|tt)?\{([^}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^}]*)\}/g, '$1')
    // Fractions: \frac{a}{b} -> a over b
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1 over $2')
    // Roots
    .replace(/\\sqrt\[3\]\{([^}]*)\}/g, 'cube root of $1')
    .replace(/\\sqrt\[4\]\{([^}]*)\}/g, 'fourth root of $1')
    .replace(/\\sqrt\{([^}]*)\}/g, 'square root of $1')
    // Angles, triangles, vectors
    .replace(/\\widehat\{([^}]*)\}/g, 'angle $1')
    .replace(/\\hat\{([^}]*)\}/g, 'angle $1')
    .replace(/\\angle\s*([A-Z]{1,3})/g, 'angle $1')
    .replace(/∠\s*([A-Z]{1,3})/g, 'angle $1')
    .replace(/\\triangle\s*/g, 'triangle ')
    .replace(/△|Δ/g, 'triangle ')
    .replace(/\\overrightarrow\{([^}]*)\}/g, 'vector $1')
    .replace(/\\vec\{([^}]*)\}/g, 'vector $1')
    // Powers & degrees
    .replace(/\^2\b/g, ' squared ')
    .replace(/\^3\b/g, ' cubed ')
    .replace(/\^\\circ/g, ' degrees ')
    .replace(/°/g, ' degrees ')
    .replace(/\^\{([^}]*)\}/g, ' to the power of $1 ')
    .replace(/\^(\d+)/g, ' to the power of $1 ')
    // Geometry & logic symbols
    .replace(/\\perp|⊥/g, ' is perpendicular to ')
    .replace(/\\parallel|∥/g, ' is parallel to ')
    .replace(/\\cong|≅/g, ' is congruent to ')
    .replace(/\\sim|∼/g, ' is similar to ')
    .replace(/\\implies|\\Rightarrow|⇒/g, ', therefore ')
    .replace(/\\iff|\\Leftrightarrow|⇔/g, ', if and only if ')
    .replace(/\\therefore/g, ', therefore ')
    .replace(/\\Delta/g, ' delta ')
    .replace(/\\pi\b|π/g, ' pi ')
    .replace(/\\infty|∞/g, ' infinity ')
    .replace(/\\mathbb\{R\}/g, ' the set of real numbers ')
    .replace(/\\mathbb\{Z\}/g, ' the set of integers ')
    .replace(/\\mathbb\{N\}/g, ' the set of natural numbers ')
    .replace(/\\setminus/g, ' minus ')
    .replace(/\\varnothing|\\emptyset|∅/g, ' the empty set ')
    .replace(/\\subset/g, ' is a subset of ')
    .replace(/\\in\b/g, ' belongs to ')
    .replace(/\\notin\b/g, ' does not belong to ')
    .replace(/\\cap/g, ' intersects ')
    .replace(/\\cup/g, ' union ')
    .replace(/\\cdot|\\times|×|·/g, ' times ')
    .replace(/\\div|÷/g, ' divided by ')
    .replace(/\\pm|±/g, ' plus or minus ')
    .replace(/\\le\b|≤/g, ' is less than or equal to ')
    .replace(/\\ge\b|≥/g, ' is greater than or equal to ')
    .replace(/\\ne\b|≠/g, ' is not equal to ')
    .replace(/\\quad|\\qquad|\\;|\\,|\\left|\\right/g, ' ')
    // Common proof shorthand
    .replace(/\(SSS\)/gi, ' by side side side ')
    .replace(/\(SAS\)/gi, ' by side angle side ')
    .replace(/\(ASA\)/gi, ' by angle side angle ')
    .replace(/\(AAS\)/gi, ' by angle angle side ')
    .replace(/\(HL\)/gi, ' by hypotenuse leg ')
    .replace(/\(Q\.E\.D\.?\)/gi, ', which completes the proof ')
    // Operators & derivatives
    .replace(/=/g, ' equals ')
    .replace(/\+/g, ' plus ')
    .replace(/−/g, ' minus ')
    .replace(/\s-\s/g, ' minus ')
    .replace(/\by'/g, ' y prime ')
    .replace(/\bf'/g, ' f prime ')
    // Strip remaining LaTeX commands & braces
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .trim();

  // Spell out uppercase geometry vertex groups (e.g. "ABM" -> "A B M", skip common acronyms)
  s = s.replace(/\b([A-Z]{2,4})\b/g, (match, grp: string) => {
    if (/^(SSS|SAS|ASA|AAS|HL|QED|RHS|LHS|PDF|CAS)$/.test(grp)) return match;
    return grp.split('').join(' ');
  });

  return s;
}
