import type { CursorPath, EditorState, MathNode, NodeId, Slot } from './types';

// =============================================================================
// Natural V.P.A.M. 2D Tree Editor (ClassWiz fx-580VN X & fx-880BTG)
// =============================================================================

let nodeCounter = 1;
function nextId(prefix = 'n'): NodeId {
  nodeCounter += 1;
  return `${prefix}${nodeCounter}`;
}

export function createSlot(children: MathNode[] = []): Slot {
  return { id: nextId('s'), children };
}

export function createToken(text: string): MathNode {
  return { id: nextId('t'), kind: 'token', text };
}

export function createEmptyEditor(): EditorState {
  const root = createSlot([]);
  return {
    root,
    cursor: { slotPath: [root.id], offset: 0 },
  };
}

export function createEditorFromText(text: string): EditorState {
  const children: MathNode[] = [];
  for (const ch of Array.from(text)) {
    children.push(createToken(ch));
  }
  const root = createSlot(children);
  return {
    root,
    cursor: { slotPath: [root.id], offset: children.length },
  };
}

export function cloneSlot(slot: Slot): Slot {
  return {
    id: slot.id,
    children: slot.children.map(cloneNode),
  };
}

export function cloneNode(node: MathNode): MathNode {
  switch (node.kind) {
    case 'token':
      return { ...node };
    case 'fraction':
      return {
        ...node,
        numerator: cloneSlot(node.numerator),
        denominator: cloneSlot(node.denominator),
      };
    case 'mixedFraction':
      return {
        ...node,
        whole: cloneSlot(node.whole),
        numerator: cloneSlot(node.numerator),
        denominator: cloneSlot(node.denominator),
      };
    case 'sqrt':
      return { ...node, radicand: cloneSlot(node.radicand) };
    case 'nthRoot':
      return {
        ...node,
        degree: cloneSlot(node.degree),
        radicand: cloneSlot(node.radicand),
      };
    case 'power':
      return { ...node, exponent: cloneSlot(node.exponent) };
    case 'logBase':
      return {
        ...node,
        base: cloneSlot(node.base),
        argument: cloneSlot(node.argument),
      };
    case 'integral':
      return {
        ...node,
        lower: cloneSlot(node.lower),
        upper: cloneSlot(node.upper),
        integrand: cloneSlot(node.integrand),
      };
    case 'derivative':
      return {
        ...node,
        expression: cloneSlot(node.expression),
        point: cloneSlot(node.point),
      };
    case 'sum':
    case 'product':
      return {
        ...node,
        lower: cloneSlot(node.lower),
        upper: cloneSlot(node.upper),
        body: cloneSlot(node.body),
      };
    case 'abs':
      return { ...node, argument: cloneSlot(node.argument) };
  }
}

export function cloneEditor(state: EditorState): EditorState {
  return {
    root: cloneSlot(state.root),
    cursor: {
      slotPath: [...state.cursor.slotPath],
      offset: state.cursor.offset,
    },
  };
}

/** Ordered child slots of a compound MathNode (matches left-to-right ClassWiz entry order). */
export function getChildSlots(node: MathNode): Slot[] {
  switch (node.kind) {
    case 'token':
      return [];
    case 'fraction':
      return [node.numerator, node.denominator];
    case 'mixedFraction':
      return [node.whole, node.numerator, node.denominator];
    case 'sqrt':
      return [node.radicand];
    case 'nthRoot':
      return [node.degree, node.radicand];
    case 'power':
      return [node.exponent];
    case 'logBase':
      return [node.base, node.argument];
    case 'integral':
      return [node.integrand, node.lower, node.upper];
    case 'derivative':
      return [node.expression, node.point];
    case 'sum':
    case 'product':
      return [node.body, node.lower, node.upper];
    case 'abs':
      return [node.argument];
  }
}

export function findSlotByPath(root: Slot, slotPath: readonly NodeId[]): Slot | null {
  if (slotPath.length === 0 || slotPath[0] !== root.id) return null;
  let cur: Slot = root;
  for (let i = 1; i < slotPath.length; i += 1) {
    const targetId = slotPath[i];
    let found: Slot | null = null;
    for (const child of cur.children) {
      for (const s of getChildSlots(child)) {
        if (s.id === targetId) {
          found = s;
          break;
        }
      }
      if (found) break;
    }
    if (!found) return null;
    cur = found;
  }
  return cur;
}

/** Finds the parent slot, parent node index, and slot index for the deepest slot in slotPath. */
function findParentOfSlot(
  root: Slot,
  slotPath: readonly NodeId[],
): { parentSlot: Slot; nodeIndex: number; node: MathNode; slotIndexInNode: number } | null {
  if (slotPath.length < 2) return null;
  const parentSlot = findSlotByPath(root, slotPath.slice(0, -1));
  if (!parentSlot) return null;
  const targetId = slotPath[slotPath.length - 1];
  for (let ni = 0; ni < parentSlot.children.length; ni += 1) {
    const node = parentSlot.children[ni];
    const slots = getChildSlots(node);
    const si = slots.findIndex((s) => s.id === targetId);
    if (si >= 0) {
      return { parentSlot, nodeIndex: ni, node, slotIndexInNode: si };
    }
  }
  return null;
}

export function isEditorEmpty(state: EditorState): boolean {
  return state.root.children.length === 0;
}

function isSimpleAtomToken(node: MathNode): boolean {
  if (node.kind !== 'token') return true;
  const t = node.text;
  if (/^[0-9.]$/.test(t)) return true;
  if (/^[A-Fa-fx-zMπei]$/.test(t)) return true;
  if (t === 'Ans' || t === 'PreAns') return true;
  return false;
}

/** Pull immediately preceding contiguous operand tokens (e.g. `12` or `x`) into a fraction numerator. */
function pullPrecedingOperand(slot: Slot, offset: number): { pulled: MathNode[]; newOffset: number } {
  if (offset <= 0) return { pulled: [], newOffset: offset };
  const prev = slot.children[offset - 1];
  if (prev.kind !== 'token') {
    const pulled = slot.children.splice(offset - 1, 1);
    return { pulled, newOffset: offset - 1 };
  }
  // If closing paren, grab matching (...) group
  if (prev.text === ')') {
    let depth = 0;
    let start = offset - 1;
    for (let i = offset - 1; i >= 0; i -= 1) {
      const n = slot.children[i];
      if (n.kind === 'token' && n.text === ')') depth += 1;
      else if (n.kind === 'token' && (n.text === '(' || n.text.endsWith('('))) {
        depth -= 1;
        if (depth === 0) {
          start = i;
          break;
        }
      }
    }
    if (depth === 0) {
      const pulled = slot.children.splice(start, offset - start);
      return { pulled, newOffset: start };
    }
  }
  if (!isSimpleAtomToken(prev)) {
    return { pulled: [], newOffset: offset };
  }
  let start = offset - 1;
  while (start > 0 && isSimpleAtomToken(slot.children[start - 1])) {
    start -= 1;
  }
  const pulled = slot.children.splice(start, offset - start);
  return { pulled, newOffset: start };
}

export function insertToken(state: EditorState, text: string): EditorState {
  const next = cloneEditor(state);
  const slot = findSlotByPath(next.root, next.cursor.slotPath);
  if (!slot) return next;
  const idx = Math.max(0, Math.min(slot.children.length, next.cursor.offset));
  slot.children.splice(idx, 0, createToken(text));
  next.cursor = { slotPath: next.cursor.slotPath, offset: idx + 1 };
  return next;
}

export type TemplateInsertKind =
  | 'fraction'
  | 'mixedFraction'
  | 'sqrt'
  | 'cubeRoot'
  | 'nthRoot'
  | 'power'
  | 'square'
  | 'cube'
  | 'reciprocal'
  | 'pow10'
  | 'expE'
  | 'logBase'
  | 'integral'
  | 'derivative'
  | 'sum'
  | 'product'
  | 'abs';

export function insertTemplate(state: EditorState, kind: TemplateInsertKind): EditorState {
  const next = cloneEditor(state);
  const slot = findSlotByPath(next.root, next.cursor.slotPath);
  if (!slot) return next;
  let idx = Math.max(0, Math.min(slot.children.length, next.cursor.offset));

  if (kind === 'fraction') {
    const { pulled, newOffset } = pullPrecedingOperand(slot, idx);
    idx = newOffset;
    const num = createSlot(pulled);
    const den = createSlot([]);
    const node: MathNode = { id: nextId('f'), kind: 'fraction', numerator: num, denominator: den };
    slot.children.splice(idx, 0, node);
    const targetSlot = pulled.length > 0 ? den : num;
    next.cursor = { slotPath: [...next.cursor.slotPath, targetSlot.id], offset: 0 };
    return next;
  }

  if (kind === 'mixedFraction') {
    const whole = createSlot([]);
    const num = createSlot([]);
    const den = createSlot([]);
    const node: MathNode = { id: nextId('mf'), kind: 'mixedFraction', whole, numerator: num, denominator: den };
    slot.children.splice(idx, 0, node);
    next.cursor = { slotPath: [...next.cursor.slotPath, whole.id], offset: 0 };
    return next;
  }

  if (kind === 'sqrt') {
    const rad = createSlot([]);
    const node: MathNode = { id: nextId('sq'), kind: 'sqrt', radicand: rad };
    slot.children.splice(idx, 0, node);
    next.cursor = { slotPath: [...next.cursor.slotPath, rad.id], offset: 0 };
    return next;
  }

  if (kind === 'cubeRoot') {
    const deg = createSlot([createToken('3')]);
    const rad = createSlot([]);
    const node: MathNode = { id: nextId('nr'), kind: 'nthRoot', degree: deg, radicand: rad };
    slot.children.splice(idx, 0, node);
    next.cursor = { slotPath: [...next.cursor.slotPath, rad.id], offset: 0 };
    return next;
  }

  if (kind === 'nthRoot') {
    const deg = createSlot([]);
    const rad = createSlot([]);
    const node: MathNode = { id: nextId('nr'), kind: 'nthRoot', degree: deg, radicand: rad };
    slot.children.splice(idx, 0, node);
    next.cursor = { slotPath: [...next.cursor.slotPath, deg.id], offset: 0 };
    return next;
  }

  if (kind === 'power') {
    const exp = createSlot([]);
    const node: MathNode = { id: nextId('pw'), kind: 'power', exponent: exp };
    slot.children.splice(idx, 0, node);
    next.cursor = { slotPath: [...next.cursor.slotPath, exp.id], offset: 0 };
    return next;
  }

  if (kind === 'square' || kind === 'cube' || kind === 'reciprocal') {
    const expTokens =
      kind === 'square'
        ? [createToken('2')]
        : kind === 'cube'
          ? [createToken('3')]
          : [createToken('−'), createToken('1')];
    const node: MathNode = { id: nextId('pw'), kind: 'power', exponent: createSlot(expTokens) };
    slot.children.splice(idx, 0, node);
    next.cursor = { slotPath: next.cursor.slotPath, offset: idx + 1 };
    return next;
  }

  if (kind === 'pow10' || kind === 'expE') {
    const baseTokens =
      kind === 'pow10' ? [createToken('1'), createToken('0')] : [createToken('e')];
    const exp = createSlot([]);
    const powNode: MathNode = { id: nextId('pw'), kind: 'power', exponent: exp };
    slot.children.splice(idx, 0, ...baseTokens, powNode);
    next.cursor = { slotPath: [...next.cursor.slotPath, exp.id], offset: 0 };
    return next;
  }

  if (kind === 'logBase') {
    const base = createSlot([]);
    const arg = createSlot([]);
    const node: MathNode = { id: nextId('lg'), kind: 'logBase', base, argument: arg };
    slot.children.splice(idx, 0, node);
    next.cursor = { slotPath: [...next.cursor.slotPath, base.id], offset: 0 };
    return next;
  }

  if (kind === 'integral') {
    const lower = createSlot([]);
    const upper = createSlot([]);
    const integrand = createSlot([]);
    const node: MathNode = { id: nextId('in'), kind: 'integral', lower, upper, integrand };
    slot.children.splice(idx, 0, node);
    next.cursor = { slotPath: [...next.cursor.slotPath, integrand.id], offset: 0 };
    return next;
  }

  if (kind === 'derivative') {
    const expression = createSlot([]);
    const point = createSlot([]);
    const node: MathNode = { id: nextId('dv'), kind: 'derivative', expression, point };
    slot.children.splice(idx, 0, node);
    next.cursor = { slotPath: [...next.cursor.slotPath, expression.id], offset: 0 };
    return next;
  }

  if (kind === 'sum' || kind === 'product') {
    const lower = createSlot([]);
    const upper = createSlot([]);
    const body = createSlot([]);
    const node: MathNode = { id: nextId('sp'), kind, lower, upper, body };
    slot.children.splice(idx, 0, node);
    next.cursor = { slotPath: [...next.cursor.slotPath, body.id], offset: 0 };
    return next;
  }

  // abs
  const arg = createSlot([]);
  const node: MathNode = { id: nextId('ab'), kind: 'abs', argument: arg };
  slot.children.splice(idx, 0, node);
  next.cursor = { slotPath: [...next.cursor.slotPath, arg.id], offset: 0 };
  return next;
}

export function moveLeft(state: EditorState): EditorState {
  const next = cloneEditor(state);
  const { slotPath, offset } = next.cursor;
  const slot = findSlotByPath(next.root, slotPath);
  if (!slot) return next;

  if (offset > 0) {
    const prevNode = slot.children[offset - 1];
    const childSlots = getChildSlots(prevNode);
    if (childSlots.length > 0) {
      const lastChild = childSlots[childSlots.length - 1];
      next.cursor = {
        slotPath: [...slotPath, lastChild.id],
        offset: lastChild.children.length,
      };
      return next;
    }
    next.cursor = { slotPath, offset: offset - 1 };
    return next;
  }

  // At offset 0 of a child slot -> move to previous sibling slot or exit left of parent node
  const parentInfo = findParentOfSlot(next.root, slotPath);
  if (!parentInfo) {
    // Wrap to end of root (authentic Casio cursor wrap!)
    next.cursor = { slotPath: [next.root.id], offset: next.root.children.length };
    return next;
  }

  const slots = getChildSlots(parentInfo.node);
  if (parentInfo.slotIndexInNode > 0) {
    const prevSlot = slots[parentInfo.slotIndexInNode - 1];
    next.cursor = {
      slotPath: [...slotPath.slice(0, -1), prevSlot.id],
      offset: prevSlot.children.length,
    };
    return next;
  }

  next.cursor = {
    slotPath: slotPath.slice(0, -1),
    offset: parentInfo.nodeIndex,
  };
  return next;
}

export function moveRight(state: EditorState): EditorState {
  const next = cloneEditor(state);
  const { slotPath, offset } = next.cursor;
  const slot = findSlotByPath(next.root, slotPath);
  if (!slot) return next;

  if (offset < slot.children.length) {
    const nextNode = slot.children[offset];
    const childSlots = getChildSlots(nextNode);
    if (childSlots.length > 0) {
      const firstChild = childSlots[0];
      next.cursor = {
        slotPath: [...slotPath, firstChild.id],
        offset: 0,
      };
      return next;
    }
    next.cursor = { slotPath, offset: offset + 1 };
    return next;
  }

  // At end of child slot -> move to next sibling slot or exit right of parent node
  const parentInfo = findParentOfSlot(next.root, slotPath);
  if (!parentInfo) {
    // Wrap to start of root
    next.cursor = { slotPath: [next.root.id], offset: 0 };
    return next;
  }

  const slots = getChildSlots(parentInfo.node);
  if (parentInfo.slotIndexInNode < slots.length - 1) {
    const nextSlot = slots[parentInfo.slotIndexInNode + 1];
    next.cursor = {
      slotPath: [...slotPath.slice(0, -1), nextSlot.id],
      offset: 0,
    };
    return next;
  }

  next.cursor = {
    slotPath: slotPath.slice(0, -1),
    offset: parentInfo.nodeIndex + 1,
  };
  return next;
}

export function moveUp(state: EditorState): { state: EditorState; handled: boolean } {
  const next = cloneEditor(state);
  const { slotPath } = next.cursor;
  const parentInfo = findParentOfSlot(next.root, slotPath);
  if (!parentInfo) return { state: next, handled: false };

  const { node, slotIndexInNode } = parentInfo;
  const basePath = slotPath.slice(0, -1);

  if (node.kind === 'fraction' && slotIndexInNode === 1) {
    next.cursor = { slotPath: [...basePath, node.numerator.id], offset: node.numerator.children.length };
    return { state: next, handled: true };
  }
  if (node.kind === 'mixedFraction' && slotIndexInNode === 2) {
    next.cursor = { slotPath: [...basePath, node.numerator.id], offset: node.numerator.children.length };
    return { state: next, handled: true };
  }
  if ((node.kind === 'integral' || node.kind === 'sum' || node.kind === 'product') && slotIndexInNode === 1) {
    next.cursor = { slotPath: [...basePath, node.upper.id], offset: node.upper.children.length };
    return { state: next, handled: true };
  }
  if (node.kind === 'nthRoot' && slotIndexInNode === 1) {
    next.cursor = { slotPath: [...basePath, node.degree.id], offset: node.degree.children.length };
    return { state: next, handled: true };
  }
  return { state: next, handled: false };
}

export function moveDown(state: EditorState): { state: EditorState; handled: boolean } {
  const next = cloneEditor(state);
  const { slotPath } = next.cursor;
  const parentInfo = findParentOfSlot(next.root, slotPath);
  if (!parentInfo) return { state: next, handled: false };

  const { node, slotIndexInNode } = parentInfo;
  const basePath = slotPath.slice(0, -1);

  if (node.kind === 'fraction' && slotIndexInNode === 0) {
    next.cursor = { slotPath: [...basePath, node.denominator.id], offset: node.denominator.children.length };
    return { state: next, handled: true };
  }
  if (node.kind === 'mixedFraction' && slotIndexInNode === 1) {
    next.cursor = { slotPath: [...basePath, node.denominator.id], offset: node.denominator.children.length };
    return { state: next, handled: true };
  }
  if ((node.kind === 'integral' || node.kind === 'sum' || node.kind === 'product') && slotIndexInNode === 2) {
    next.cursor = { slotPath: [...basePath, node.lower.id], offset: node.lower.children.length };
    return { state: next, handled: true };
  }
  if (node.kind === 'power') {
    next.cursor = { slotPath: basePath, offset: parentInfo.nodeIndex + 1 };
    return { state: next, handled: true };
  }
  if (node.kind === 'nthRoot' && slotIndexInNode === 0) {
    next.cursor = { slotPath: [...basePath, node.radicand.id], offset: 0 };
    return { state: next, handled: true };
  }
  return { state: next, handled: false };
}

function unwrapNodeChildren(node: MathNode): MathNode[] {
  switch (node.kind) {
    case 'token':
      return [];
    case 'fraction':
      return [...node.numerator.children, ...node.denominator.children];
    case 'mixedFraction':
      return [...node.whole.children, ...node.numerator.children, ...node.denominator.children];
    case 'sqrt':
      return [...node.radicand.children];
    case 'nthRoot':
      return [...node.radicand.children];
    case 'power':
      return [...node.exponent.children];
    case 'logBase':
      return [...node.argument.children];
    case 'integral':
      return [...node.integrand.children];
    case 'derivative':
      return [...node.expression.children];
    case 'sum':
    case 'product':
      return [...node.body.children];
    case 'abs':
      return [...node.argument.children];
  }
}

/** Authentic ClassWiz DEL: deletes token, or unwraps compound templates preserving inner content. */
export function deleteBackward(state: EditorState): EditorState {
  const next = cloneEditor(state);
  const { slotPath, offset } = next.cursor;
  const slot = findSlotByPath(next.root, slotPath);
  if (!slot) return next;

  if (offset > 0) {
    const prev = slot.children[offset - 1];
    if (prev.kind === 'token') {
      slot.children.splice(offset - 1, 1);
      next.cursor = { slotPath, offset: offset - 1 };
      return next;
    }
    const slots = getChildSlots(prev);
    const hasInner = slots.some((s) => s.children.length > 0);
    if (!hasInner) {
      slot.children.splice(offset - 1, 1);
      next.cursor = { slotPath, offset: offset - 1 };
      return next;
    }
    // Step into the last slot to delete from its end, just like real ClassWiz!
    const lastSlot = slots[slots.length - 1];
    next.cursor = {
      slotPath: [...slotPath, lastSlot.id],
      offset: lastSlot.children.length,
    };
    return next;
  }

  // offset === 0 inside a child slot -> unwrap enclosing template preserving inner children
  const parentInfo = findParentOfSlot(next.root, slotPath);
  if (!parentInfo) return next;
  const unwrapped = unwrapNodeChildren(parentInfo.node);
  parentInfo.parentSlot.children.splice(parentInfo.nodeIndex, 1, ...unwrapped);
  next.cursor = {
    slotPath: slotPath.slice(0, -1),
    offset: parentInfo.nodeIndex,
  };
  return next;
}

export function slotToPlainText(slot: Slot): string {
  let out = '';
  for (const node of slot.children) {
    switch (node.kind) {
      case 'token':
        out += node.text;
        break;
      case 'fraction':
        out += `(${slotToPlainText(node.numerator)})/(${slotToPlainText(node.denominator)})`;
        break;
      case 'mixedFraction':
        out += `(${slotToPlainText(node.whole)}+(${slotToPlainText(node.numerator)})/(${slotToPlainText(node.denominator)}))`;
        break;
      case 'sqrt':
        out += `√(${slotToPlainText(node.radicand)})`;
        break;
      case 'nthRoot':
        out += `root(${slotToPlainText(node.degree)},${slotToPlainText(node.radicand)})`;
        break;
      case 'power':
        out += `^(${slotToPlainText(node.exponent)})`;
        break;
      case 'logBase':
        out += `log_${slotToPlainText(node.base)}(${slotToPlainText(node.argument)})`;
        break;
      case 'integral':
        out += `∫(${slotToPlainText(node.integrand)},${slotToPlainText(node.lower)},${slotToPlainText(node.upper)})`;
        break;
      case 'derivative':
        out += `d/dx(${slotToPlainText(node.expression)})|${slotToPlainText(node.point)}`;
        break;
      case 'sum':
        out += `Σ(${slotToPlainText(node.body)},${slotToPlainText(node.lower)},${slotToPlainText(node.upper)})`;
        break;
      case 'product':
        out += `Π(${slotToPlainText(node.body)},${slotToPlainText(node.lower)},${slotToPlainText(node.upper)})`;
        break;
      case 'abs':
        out += `|${slotToPlainText(node.argument)}|`;
        break;
    }
  }
  return out;
}
