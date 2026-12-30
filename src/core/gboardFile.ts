import type {
  BoardDocument,
  BoardPage,
  GboardFilePayload,
  MathInstrumentsState,
  PageBackground,
} from './types';
import { tr } from './i18n';

export const GBOARD_APP_VERSION = '0.5.0';

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isPageBackground(value: unknown): value is PageBackground {
  return (
    value === 'white' ||
    value === 'chalkboard' ||
    value === 'grid' ||
    value === 'dots' ||
    value === 'dark-grid' ||
    value === 'green-grid' ||
    value === 'navy-grid' ||
    value === 'cream-grid' ||
    value === 'mint-grid' ||
    value === 'sky-grid'
  );
}

function arrayOrEmpty<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function sanitizePage(value: unknown): BoardPage {
  const page: Record<string, unknown> = isRecord(value) ? value : {};

  return {
    id:
      typeof page.id === 'string' && page.id.trim().length > 0
        ? page.id
        : `page-${crypto.randomUUID()}`,
    background: isPageBackground(page.background)
      ? page.background
      : 'white',
    strokes: arrayOrEmpty<BoardPage['strokes'][number]>(page.strokes),
    images: arrayOrEmpty<BoardPage['images'][number]>(page.images),
    geometryObjects: arrayOrEmpty<BoardPage['geometryObjects'][number]>(
      page.geometryObjects,
    ),
    latexNodes: arrayOrEmpty<BoardPage['latexNodes'][number]>(
      page.latexNodes,
    ),
  };
}

function isInstrument(
  value: unknown,
  numericFields: string[],
): boolean {
  if (!isRecord(value) || typeof value.visible !== 'boolean') {
    return false;
  }

  return numericFields.every((field) => {
    const fieldValue = value[field];
    return typeof fieldValue === 'number' && Number.isFinite(fieldValue);
  });
}

function isMathInstrumentsState(
  value: unknown,
): value is MathInstrumentsState {
  return (
    isRecord(value) &&
    isInstrument(value.ruler, ['x', 'y', 'angle', 'length']) &&
    isInstrument(value.setSquare, ['x', 'y', 'angle', 'legA', 'legB']) &&
    isInstrument(value.protractor, ['x', 'y', 'angle', 'radius']) &&
    isInstrument(value.compass, ['cx', 'cy', 'angle', 'radius'])
  );
}

export function serializeGboardFile(
  document: BoardDocument,
  instruments?: MathInstrumentsState,
  title?: string,
): string {
  const payload: GboardFilePayload = {
    format: 'gauss-board',
    schemaVersion: 1,
    appVersion: GBOARD_APP_VERSION,
    savedAt: new Date().toISOString(),
    document,
  };

  if (title !== undefined) {
    payload.title = title;
  }

  if (instruments !== undefined) {
    payload.instruments = instruments;
  }

  return JSON.stringify(payload);
}

export function parseGboardFile(json: string): {
  document: BoardDocument;
  instruments?: MathInstrumentsState;
  title?: string;
} {
  let parsed: unknown;

  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error(
      tr(
        'Tệp Gauss Board chứa dữ liệu JSON không hợp lệ.',
        'Gauss Board file contains invalid JSON data.',
      ),
    );
  }

  if (!isRecord(parsed) || parsed.format !== 'gauss-board') {
    throw new Error(
      tr(
        'Định dạng tệp Gauss Board không được hỗ trợ.',
        'Unsupported Gauss Board file format.',
      ),
    );
  }

  const rawDocument = parsed.document;

  if (
    !isRecord(rawDocument) ||
    !Array.isArray(rawDocument.pages) ||
    rawDocument.pages.length === 0
  ) {
    throw new Error(
      tr(
        'Tệp Gauss Board không chứa danh sách trang hợp lệ.',
        'Gauss Board file does not contain a valid page list.',
      ),
    );
  }

  const pages = rawDocument.pages.map(sanitizePage);

  const rawIndex = rawDocument.activePageIndex;
  const requestedIndex =
    typeof rawIndex === 'number' && Number.isFinite(rawIndex)
      ? Math.trunc(rawIndex)
      : 0;

  const activePageIndex = Math.max(
    0,
    Math.min(pages.length - 1, requestedIndex),
  );

  const version =
    typeof rawDocument.version === 'number' &&
    Number.isFinite(rawDocument.version)
      ? rawDocument.version
      : 1;

  const result: {
    document: BoardDocument;
    instruments?: MathInstrumentsState;
    title?: string;
  } = {
    document: {
      version,
      activePageIndex,
      pages,
    },
  };

  if (isMathInstrumentsState(parsed.instruments)) {
    result.instruments = parsed.instruments;
  }

  if (typeof parsed.title === 'string') {
    result.title = parsed.title;
  }

  return result;
}
