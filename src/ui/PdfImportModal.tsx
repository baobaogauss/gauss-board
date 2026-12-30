import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { FileText, Sparkles, X } from 'lucide-react';
import { parsePageRange } from '../core/pdfService';
import type { PdfGapPattern, PdfImportPlacement } from '../core/types';
import { useLocale, tr } from '../core/i18n';

export interface PdfImportModalProps {
  open: boolean;
  fileName: string;
  numPages: number;
  recommendedPlacement: PdfImportPlacement;
  busy: boolean;
  progress: { current: number; total: number } | null;
  error: string | null;
  onConfirm: (options: {
    pageRangeSpec: string;
    placement: PdfImportPlacement;
    replaceIfBlank: boolean;
    gapPattern: PdfGapPattern;
    autoExpandQuestions: boolean;
    autoGapHeight: number;
  }) => void;
  onCancel: () => void;
}

const PLACEMENTS: {
  value: PdfImportPlacement;
  title: string;
  titleEn: string;
  desc: string;
  descEn: string;
}[] = [
  {
    value: 'full-width',
    title: 'Mở Full chiều ngang màn hình',
    titleEn: 'Full screen width',
    desc: 'Đề to rõ ngay, cuộn xuống & kéo giãn từng câu để viết giải',
    descEn: 'Large readable text right away; scroll & expand answer spaces',
  },
  {
    value: 'split-left',
    title: 'Chia đôi 50/50 — Đề Trái | Giải Phải',
    titleEn: 'Split 50/50 — PDF Left | Write Right',
    desc: 'Nửa trái hiển thị đề, nửa phải chừa rộng để viết bài giải',
    descEn: 'PDF fills left half; right half stays open for writing',
  },
  {
    value: 'split-right',
    title: 'Chia đôi 50/50 — Giải Trái | Đề Phải',
    titleEn: 'Split 50/50 — Write Left | PDF Right',
    desc: 'Nửa phải hiển thị đề, nửa trái chừa rộng để viết bài giải',
    descEn: 'PDF fills right half; left half stays open for writing',
  },
  {
    value: 'center-fit',
    title: 'Vừa gọn khung màn hình 16:9',
    titleEn: 'Fit whole page (16:9)',
    desc: 'Hiển thị trọn vẹn 1 trang giữa màn hình (phù hợp slide ngang)',
    descEn: 'Show entire page centered (best for landscape slides)',
  },
];

const GAP_PATTERNS: { value: PdfGapPattern; label: string; labelEn: string }[] = [
  { value: 'lined', label: 'Dòng kẻ ngang mờ', labelEn: 'Ruled lines' },
  { value: 'grid', label: 'Ô ly mờ', labelEn: 'Grid' },
  { value: 'dots', label: 'Chấm bi mờ', labelEn: 'Dots' },
  { value: 'blank', label: 'Trắng trơn', labelEn: 'Blank' },
];

const GAP_HEIGHT_PRESETS = [180, 260, 360] as const;

const backdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 92,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 20,
  boxSizing: 'border-box',
  background: 'rgba(2,6,23,0.72)',
  backdropFilter: 'blur(5px)',
};

const panelStyle: CSSProperties = {
  width: 580,
  maxWidth: '100%',
  maxHeight: 'calc(100vh - 36px)',
  overflowY: 'auto',
  boxSizing: 'border-box',
  padding: 22,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  borderRadius: 18,
  border: '1px solid rgba(148,163,184,0.24)',
  background: 'rgba(15,23,42,0.98)',
  boxShadow: '0 24px 80px rgba(0,0,0,0.5)',
  color: '#f8fafc',
};

const buttonStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  minHeight: 38,
  padding: '8px 15px',
  border: '1px solid rgba(148,163,184,0.24)',
  borderRadius: 9,
  background: '#1e293b',
  color: '#f8fafc',
  fontFamily: 'inherit',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const labelStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: '#e2e8f0',
};

function PdfImportDialog({
  fileName,
  numPages,
  recommendedPlacement,
  busy,
  progress,
  error,
  onConfirm,
  onCancel,
}: Omit<PdfImportModalProps, 'open'>) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const [pageRangeSpec, setPageRangeSpec] = useState('');
  const [placement, setPlacement] = useState<PdfImportPlacement>(
    recommendedPlacement === 'left-exam' ? 'split-left' : recommendedPlacement,
  );
  const [replaceIfBlank, setReplaceIfBlank] = useState(true);
  const [gapPattern, setGapPattern] = useState<PdfGapPattern>('lined');
  const [autoExpandQuestions, setAutoExpandQuestions] = useState(false);
  const [autoGapHeight, setAutoGapHeight] = useState<number>(260);

  const parsed = useMemo(() => {
    try {
      return parsePageRange(pageRangeSpec, numPages);
    } catch {
      return [];
    }
  }, [pageRangeSpec, numPages]);

  const count = parsed.length;
  const canConfirm = !busy && count > 0;

  const progressPercent =
    progress && progress.total > 0
      ? Math.max(0, Math.min(100, (progress.current / progress.total) * 100))
      : 0;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onCancel();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [busy, onCancel]);

  return (
    <div
      className="pdf-import-modal-backdrop"
      style={backdropStyle}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <form
        className="pdf-import-modal glass-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-import-title"
        aria-busy={busy}
        style={panelStyle}
        onSubmit={(event) => {
          event.preventDefault();

          if (canConfirm) {
            onConfirm({
              pageRangeSpec: pageRangeSpec.trim(),
              placement,
              replaceIfBlank,
              gapPattern,
              autoExpandQuestions,
              autoGapHeight,
            });
          }
        }}
      >
        <header
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 12,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 42,
              height: 42,
              flexShrink: 0,
              background: 'rgba(37,99,235,0.16)',
              border: '1px solid rgba(59,130,246,0.3)',
              borderRadius: 12,
              color: '#60a5fa',
            }}
          >
            <FileText size={22} />
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <h2
              id="pdf-import-title"
              style={{ margin: 0, fontSize: 17, fontWeight: 700 }}
            >
              {t('Nhập đề bài PDF', 'Import Exam PDF')}
            </h2>

            <div
              title={fileName}
              style={{
                marginTop: 4,
                fontSize: 12.5,
                color: '#cbd5e1',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {fileName} · {t(`${numPages} trang`, `${numPages} ${numPages === 1 ? 'page' : 'pages'}`)}
            </div>
          </div>

          <button
            type="button"
            aria-label={t('Đóng hộp thoại', 'Close dialog')}
            disabled={busy}
            onClick={onCancel}
            style={{
              ...buttonStyle,
              minHeight: 32,
              padding: 7,
              opacity: busy ? 0.4 : 1,
              cursor: busy ? 'not-allowed' : 'pointer',
            }}
          >
            <X size={17} />
          </button>
        </header>

        <section style={sectionStyle}>
          <label htmlFor="pdf-range-input" style={labelStyle}>
            {t('Phạm vi trang', 'Page range')}
          </label>

          <input
            id="pdf-range-input"
            type="text"
            value={pageRangeSpec}
            placeholder={t('Để trống = tất cả, hoặc vd: 1-5, 8', 'Leave blank for all, or e.g. 1-5, 8')}
            disabled={busy}
            autoComplete="off"
            aria-describedby="pdf-range-preview"
            aria-invalid={count === 0}
            onChange={(event) => setPageRangeSpec(event.target.value)}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              padding: '9px 12px',
              borderRadius: 9,
              border:
                count === 0
                  ? '1px solid #ef4444'
                  : '1px solid rgba(148,163,184,0.24)',
              background: '#1e293b',
              color: '#f8fafc',
              fontFamily: 'inherit',
              fontSize: 13,
              opacity: busy ? 0.65 : 1,
            }}
          />

          <div
            id="pdf-range-preview"
            aria-live="polite"
            style={{
              padding: '7px 10px',
              borderRadius: 8,
              background:
                count > 0
                  ? 'rgba(37,99,235,0.12)'
                  : 'rgba(220,38,38,0.1)',
              color: count > 0 ? '#93c5fd' : '#fca5a5',
              fontSize: 12,
              lineHeight: 1.5,
              maxHeight: 64,
              overflowY: 'auto',
              overflowWrap: 'anywhere',
            }}
          >
            {count > 0 ? (
              <>
                {t('Sẽ nhập', 'Will import')}{' '}
                <strong>
                  {t(`${count} trang:`, `${count} ${count === 1 ? 'page' : 'pages'}:`)}
                </strong>{' '}
                {parsed.join(', ')}
              </>
            ) : (
              t(
                'Không có trang hợp lệ. Vui lòng kiểm tra lại phạm vi trang.',
                'No valid pages. Please check the page range.',
              )
            )}
          </div>
        </section>

        <fieldset
          disabled={busy}
          style={{
            ...sectionStyle,
            border: 0,
            padding: 0,
            margin: 0,
            minWidth: 0,
            opacity: busy ? 0.65 : 1,
          }}
        >
          <legend style={{ ...labelStyle, marginBottom: 8, padding: 0 }}>
            {t('Bố cục hiển thị trang PDF', 'PDF page layout')}
          </legend>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 8,
            }}
          >
            {PLACEMENTS.map((option) => {
              const selected = placement === option.value;
              const recommended =
                (recommendedPlacement === 'left-exam' ? 'split-left' : recommendedPlacement) ===
                option.value;

              return (
                <label
                  key={option.value}
                  id={`pdf-placement-${option.value}`}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 9,
                    padding: 10,
                    borderRadius: 10,
                    border: `1.5px solid ${
                      selected ? '#3b82f6' : 'rgba(148,163,184,0.22)'
                    }`,
                    background: selected
                      ? 'rgba(37,99,235,0.16)'
                      : '#1e293b',
                    cursor: busy ? 'not-allowed' : 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="pdf-placement"
                    value={option.value}
                    checked={selected}
                    onChange={() => setPlacement(option.value)}
                    style={{
                      margin: '3px 0 0',
                      flexShrink: 0,
                      accentColor: '#2563eb',
                    }}
                  />

                  <span
                    style={{
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 3,
                      fontSize: 12.5,
                      lineHeight: 1.4,
                    }}
                  >
                    <strong style={{ color: '#f8fafc', fontWeight: 700 }}>
                      {locale === 'en' ? option.titleEn : option.title}
                    </strong>
                    <span style={{ fontSize: 11.5, color: '#94a3b8' }}>
                      {locale === 'en' ? option.descEn : option.desc}
                    </span>

                    {recommended && (
                      <span
                        style={{
                          marginTop: 2,
                          padding: '1px 6px',
                          borderRadius: 5,
                          background: 'rgba(37,99,235,0.24)',
                          color: '#93c5fd',
                          fontSize: 10,
                          fontWeight: 600,
                        }}
                      >
                        {t('Khuyến nghị', 'Recommended')}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* Answer Space & Notebook Ruling Options */}
        <section
          style={{
            ...sectionStyle,
            padding: 12,
            borderRadius: 12,
            border: '1px solid rgba(59,130,246,0.26)',
            background: 'rgba(30,41,59,0.72)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Sparkles size={15} color="#60a5fa" />
            <span style={{ ...labelStyle, fontSize: 12.5 }}>
              {t('Kéo giãn câu hỏi & Khung vở viết lời giải', 'Question spacing & notebook ruling')}
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {GAP_PATTERNS.map((pat) => {
              const active = gapPattern === pat.value;
              return (
                <button
                  key={pat.value}
                  type="button"
                  id={`pdf-gap-pattern-${pat.value}`}
                  disabled={busy}
                  onClick={() => setGapPattern(pat.value)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 8,
                    border: `1px solid ${active ? '#60a5fa' : 'rgba(148,163,184,0.24)'}`,
                    background: active ? 'rgba(37,99,235,0.28)' : 'rgba(15,23,42,0.7)',
                    color: active ? '#ffffff' : '#cbd5e1',
                    fontFamily: 'inherit',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: busy ? 'not-allowed' : 'pointer',
                  }}
                >
                  {locale === 'en' ? pat.labelEn : pat.label}
                </button>
              );
            })}
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              marginTop: 2,
              fontSize: 12.5,
              color: '#e2e8f0',
              cursor: busy ? 'not-allowed' : 'pointer',
            }}
          >
            <input
              id="pdf-auto-expand-checkbox"
              type="checkbox"
              checked={autoExpandQuestions}
              disabled={busy}
              onChange={(e) => setAutoExpandQuestions(e.target.checked)}
              style={{
                margin: 0,
                width: 15,
                height: 15,
                accentColor: '#2563eb',
              }}
            />
            <span>
              {t(
                'Tự động tách & chừa ô vở dưới mỗi câu hỏi ngay khi nhập',
                'Auto-detect questions and insert answer spaces on import',
              )}
            </span>
          </label>

          {autoExpandQuestions && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
              <span style={{ fontSize: 12, color: '#94a3b8' }}>
                {t('Độ cao mỗi ô giải:', 'Gap height:')}
              </span>
              {GAP_HEIGHT_PRESETS.map((h) => (
                <button
                  key={h}
                  type="button"
                  disabled={busy}
                  onClick={() => setAutoGapHeight(h)}
                  style={{
                    padding: '3px 9px',
                    borderRadius: 7,
                    border: `1px solid ${autoGapHeight === h ? '#60a5fa' : 'rgba(148,163,184,0.24)'}`,
                    background: autoGapHeight === h ? '#2563eb' : '#0f172a',
                    color: '#f8fafc',
                    fontFamily: 'inherit',
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {h}px
                </button>
              ))}
            </div>
          )}
        </section>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            fontSize: 12.5,
            color: '#cbd5e1',
            lineHeight: 1.5,
            cursor: busy ? 'not-allowed' : 'pointer',
            opacity: busy ? 0.65 : 1,
          }}
        >
          <input
            type="checkbox"
            checked={replaceIfBlank}
            disabled={busy}
            onChange={(event) => setReplaceIfBlank(event.target.checked)}
            style={{
              margin: 0,
              flexShrink: 0,
              width: 15,
              height: 15,
              accentColor: '#2563eb',
            }}
          />
          {t('Thay trang đầu nếu bảng hiện tại đang trống', 'Replace first page if current board is blank')}
        </label>

        {busy && progress && (
          <section
            aria-live="polite"
            style={{
              ...sectionStyle,
              padding: 10,
              background: '#1e293b',
              border: '1px solid rgba(148,163,184,0.24)',
              borderRadius: 9,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 12,
                color: '#cbd5e1',
              }}
            >
              <span>
                {t(
                  `Đang nhập trang ${progress.current} / ${progress.total}...`,
                  `Importing page ${progress.current} / ${progress.total}...`,
                )}
              </span>
              <span>{Math.round(progressPercent)}%</span>
            </div>

            <div
              role="progressbar"
              aria-label={t('Tiến độ nhập PDF', 'PDF import progress')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progressPercent)}
              style={{
                height: 7,
                borderRadius: 99,
                background: '#334155',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${progressPercent}%`,
                  height: '100%',
                  borderRadius: 99,
                  background: '#2563eb',
                  transition: 'width 180ms ease',
                }}
              />
            </div>
          </section>
        )}

        {busy && !progress && (
          <div role="status" style={{ fontSize: 13, color: '#93c5fd' }}>
            {t('Đang chuẩn bị nhập PDF...', 'Preparing PDF import...')}
          </div>
        )}

        {error && (
          <div
            role="alert"
            style={{
              padding: 10,
              borderRadius: 9,
              border: '1px solid rgba(239,68,68,0.32)',
              background: 'rgba(220,38,38,0.12)',
              color: '#fca5a5',
              fontSize: 12.5,
              lineHeight: 1.5,
              overflowWrap: 'anywhere',
            }}
          >
            {error}
          </div>
        )}

        <footer
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 9,
            paddingTop: 12,
            borderTop: '1px solid rgba(148,163,184,0.24)',
          }}
        >
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            style={{
              ...buttonStyle,
              minWidth: 76,
              opacity: busy ? 0.45 : 1,
              cursor: busy ? 'not-allowed' : 'pointer',
            }}
          >
            {t('Hủy', 'Cancel')}
          </button>

          <button
            id="pdf-import-confirm-btn"
            type="submit"
            disabled={!canConfirm}
            style={{
              ...buttonStyle,
              minWidth: 140,
              background: '#2563eb',
              borderColor: '#2563eb',
              opacity: canConfirm ? 1 : 0.45,
              cursor: canConfirm ? 'pointer' : 'not-allowed',
            }}
          >
            <FileText size={16} />
            {t(`Nhập ${count} trang`, `Import ${count} ${count === 1 ? 'page' : 'pages'}`)}
          </button>
        </footer>
      </form>
    </div>
  );
}

export function PdfImportModal({ open, ...props }: PdfImportModalProps) {
  if (!open) return null;

  return (
    <PdfImportDialog
      key={`${props.fileName}:${props.numPages}:${props.recommendedPlacement}`}
      {...props}
    />
  );
}

export default PdfImportModal;
