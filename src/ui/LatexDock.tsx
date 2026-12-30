import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Check, Plus, Sigma, Trash2, X } from 'lucide-react';
import { useLocale, tr } from '../core/i18n';
import { renderLatexPreviewHtml } from '../core/latexEngine';
import {
  getBackgroundBaseColor,
  isDarkBackground,
  type LatexBgMode,
  type LatexItem,
  type PageBackground,
} from '../core/types';

export interface LatexDockProps {
  open: boolean;
  onClose: () => void;
  zIndex?: number;
  onFocus?: () => void;
  editingNode: LatexItem | null;
  pageBackground: PageBackground;
  onInsert: (item: {
    tex: string;
    fontSize: number;
    color: string;
    bgMode: LatexBgMode;
  }) => void;
  onUpdate: (
    id: string,
    patch: {
      tex: string;
      fontSize: number;
      color: string;
      bgMode: LatexBgMode;
    },
  ) => void;
  onClearEditing: () => void;
}

interface MathTemplate {
  label: string;
  labelEn: string;
  tex: string;
}

const MATH_TEMPLATES = {
  'Đại số': [
    { label: 'Phân số', labelEn: 'Fraction', tex: String.raw`\frac{a}{b}` },
    { label: 'Căn bậc hai', labelEn: 'Square Root', tex: String.raw`\sqrt{x}` },
    { label: 'Căn bậc n', labelEn: 'nth Root', tex: String.raw`\sqrt[n]{x}` },
    { label: 'Lũy thừa', labelEn: 'Power', tex: String.raw`x^{2}` },
    { label: 'Chỉ số dưới', labelEn: 'Subscript', tex: String.raw`x_{1}` },
    {
      label: 'Hệ phương trình',
      labelEn: 'System of Eq.',
      tex: String.raw`\begin{cases} x + y = 5 \\ 2x - y = 1 \end{cases}`,
    },
    { label: 'Giá trị tuyệt đối', labelEn: 'Absolute Value', tex: String.raw`\left| x \right|` },
    { label: 'Logarit', labelEn: 'Logarithm', tex: String.raw`\log_{a} b` },
    { label: 'Tổ hợp', labelEn: 'Combination', tex: String.raw`C_{n}^{k}` },
    { label: 'Delta', labelEn: 'Discriminant Δ', tex: String.raw`\Delta = b^2 - 4ac` },
  ],
  'Giải tích': [
    { label: 'Giới hạn', labelEn: 'Limit', tex: String.raw`\lim_{x \to x_0} f(x)` },
    { label: 'Đạo hàm', labelEn: 'Derivative', tex: String.raw`f'(x) = ` },
    { label: 'Tích phân', labelEn: 'Definite Integral', tex: String.raw`\int_{a}^{b} f(x)\,dx` },
    { label: 'Nguyên hàm', labelEn: 'Indefinite Integral', tex: String.raw`\int f(x)\,dx` },
    { label: 'Tổng', labelEn: 'Summation', tex: String.raw`\sum_{k=1}^{n} a_k` },
    { label: 'Vi phân', labelEn: 'Differential', tex: String.raw`\dfrac{dy}{dx}` },
    { label: 'Giá trị lớn nhất', labelEn: 'Maximum', tex: String.raw`\max_{x \in [a;b]} f(x)` },
    { label: 'Hàm mũ', labelEn: 'Exponential', tex: String.raw`e^{x}` },
  ],
  'Hình học': [
    { label: 'Vectơ', labelEn: 'Vector', tex: String.raw`\overrightarrow{AB}` },
    {
      label: 'Tích vô hướng',
      labelEn: 'Dot Product',
      tex: String.raw`\overrightarrow{u} \cdot \overrightarrow{v}`,
    },
    { label: 'Góc vuông', labelEn: 'Right Angle', tex: String.raw`\widehat{ABC} = 90^\circ` },
    { label: 'Tam giác', labelEn: 'Triangle', tex: String.raw`\triangle ABC` },
    { label: 'Vuông góc', labelEn: 'Perpendicular', tex: String.raw`\perp` },
    { label: 'Song song', labelEn: 'Parallel', tex: String.raw`\parallel` },
    {
      label: 'Ma trận',
      labelEn: 'Matrix',
      tex: String.raw`\begin{pmatrix} a & b \\ c & d \end{pmatrix}`,
    },
    {
      label: 'Hệ thức lượng giác',
      labelEn: 'Trig Identity',
      tex: String.raw`\sin^2 x + \cos^2 x = 1`,
    },
  ],
  'Ký hiệu': [
    { label: '≤', labelEn: '≤', tex: String.raw`\le` },
    { label: '≥', labelEn: '≥', tex: String.raw`\ge` },
    { label: '≠', labelEn: '≠', tex: String.raw`\neq` },
    { label: '≈', labelEn: '≈', tex: String.raw`\approx` },
    { label: '⇔', labelEn: '⇔', tex: String.raw`\Leftrightarrow` },
    { label: '⇒', labelEn: '⇒', tex: String.raw`\Rightarrow` },
    { label: '∀', labelEn: '∀', tex: String.raw`\forall` },
    { label: '∃', labelEn: '∃', tex: String.raw`\exists` },
    { label: '∈', labelEn: '∈', tex: String.raw`\in` },
    { label: '⊂', labelEn: '⊂', tex: String.raw`\subset` },
    { label: '∪', labelEn: '∪', tex: String.raw`\cup` },
    { label: '∩', labelEn: '∩', tex: String.raw`\cap` },
    { label: '∞', labelEn: '∞', tex: String.raw`\infty` },
    { label: 'π', labelEn: 'π', tex: String.raw`\pi` },
    { label: 'α', labelEn: 'α', tex: String.raw`\alpha` },
    { label: 'β', labelEn: 'β', tex: String.raw`\beta` },
    { label: 'θ', labelEn: 'θ', tex: String.raw`\theta` },
  ],
} satisfies Record<string, MathTemplate[]>;

type MathCategory = keyof typeof MATH_TEMPLATES;

const CATEGORY_LABELS_EN: Record<MathCategory, string> = {
  'Đại số': 'Algebra',
  'Giải tích': 'Calculus',
  'Hình học': 'Geometry',
  'Ký hiệu': 'Symbols',
};

const CATEGORIES = Object.keys(MATH_TEMPLATES) as MathCategory[];

const QUICK_COLORS = [
  { label: 'Đen', labelEn: 'Black', value: '#0f172a' },
  { label: 'Trắng', labelEn: 'White', value: '#f8fafc' },
  { label: 'Xanh dương', labelEn: 'Blue', value: '#1d4ed8' },
  { label: 'Đỏ', labelEn: 'Red', value: '#dc2626' },
  { label: 'Xanh lá', labelEn: 'Green', value: '#15803d' },
  { label: 'Cam', labelEn: 'Orange', value: '#d97706' },
  { label: 'Tím', labelEn: 'Purple', value: '#7c3aed' },
];

const panelStyle: CSSProperties = {
  position: 'fixed',
  top: 58,
  right: 12,
  width: 390,
  maxWidth: 'calc(100vw - 24px)',
  maxHeight: 'calc(100vh - 76px)',
  overflowY: 'auto',
  zIndex: 60,
  boxSizing: 'border-box',
  padding: '14px 16px 0',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  background: 'rgba(15,23,42,0.96)',
  backdropFilter: 'blur(16px)',
  border: '1px solid rgba(148,163,184,0.24)',
  borderRadius: 16,
  boxShadow: '0 16px 48px rgba(0,0,0,0.32)',
  color: '#f8fafc',
};

const buttonStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 7,
  padding: '8px 10px',
  minHeight: 34,
  border: '1px solid rgba(148,163,184,0.24)',
  borderRadius: 8,
  background: '#1e293b',
  color: '#f8fafc',
  fontFamily: 'inherit',
  fontSize: 12,
  fontWeight: 500,
  cursor: 'pointer',
};

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 9,
};

const labelStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 600,
  color: '#e2e8f0',
};

function selectedButtonStyle(selected: boolean): CSSProperties {
  return {
    ...buttonStyle,
    background: selected ? '#2563eb' : '#1e293b',
    borderColor: selected ? '#3b82f6' : 'rgba(148,163,184,0.24)',
  };
}

export function LatexDock({
  open,
  onClose,
  zIndex = 60,
  onFocus,
  editingNode,
  pageBackground,
  onInsert,
  onUpdate,
  onClearEditing,
}: LatexDockProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const [tex, setTex] = useState(editingNode?.tex ?? '');
  const [fontSize, setFontSize] = useState(editingNode?.fontSize ?? 44);
  const isChalkboard = isDarkBackground(pageBackground);
  const [color, setColor] = useState(
    editingNode?.color ??
      (isChalkboard ? '#f8fafc' : '#0f172a'),
  );
  const [bgMode, setBgMode] = useState<LatexBgMode>(
    editingNode?.bgMode ?? 'none',
  );
  const [category, setCategory] = useState<MathCategory>('Đại số');

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editingNode) {
      setTex(editingNode.tex);
      setFontSize(editingNode.fontSize);
      setColor(editingNode.color);
      setBgMode(editingNode.bgMode ?? 'none');
    } else {
      setTex('');
      setBgMode('none');
      setColor(isDarkBackground(pageBackground) ? '#f8fafc' : '#0f172a');
    }
  }, [editingNode, pageBackground]);

  const preview = useMemo(() => renderLatexPreviewHtml(tex), [tex]);
  const canSubmit = Boolean(tex.trim()) && preview.ok;

  function submit() {
    if (!canSubmit) return;

    const item = { tex: tex.trim(), fontSize, color, bgMode };

    if (editingNode) {
      onUpdate(editingNode.id, item);
    } else {
      onInsert(item);
    }
  }

  function insertTemplate(snippet: string) {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? tex.length;
    const end = textarea?.selectionEnd ?? start;
    const nextTex = tex.slice(0, start) + snippet + tex.slice(end);
    const cursorPosition = start + snippet.length;

    setTex(nextTex);

    requestAnimationFrame(() => {
      const input = textareaRef.current;
      input?.focus();
      input?.setSelectionRange(cursorPosition, cursorPosition);
    });
  }

  function createNew() {
    onClearEditing();
    setTex('');
    setBgMode('none');
    textareaRef.current?.focus();
  }

  if (!open) return null;

  return (
    <aside
      className="latex-dock glass-panel"
      aria-label={t('Soạn công thức LaTeX', 'LaTeX Equation Editor')}
      onPointerDown={(e) => {
        e.stopPropagation();
        onFocus?.();
      }}
      style={{ ...panelStyle, zIndex }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <Sigma size={22} color="#60a5fa" />

          <div>
            <div style={{ fontSize: 16, fontWeight: 700 }}>
              {t('Công thức LaTeX', 'LaTeX Equation')}
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 3 }}>
              {editingNode
                ? t('Chỉnh sửa công thức', 'Edit equation')
                : t('Soạn công thức toán học', 'Compose math equation')}
            </div>
          </div>
        </div>

        <button
          type="button"
          aria-label={t('Đóng trình soạn công thức', 'Close equation editor')}
          title={t('Đóng', 'Close')}
          onClick={onClose}
          style={{ ...buttonStyle, padding: 7 }}
        >
          <X size={17} />
        </button>
      </header>

      <section style={sectionStyle}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <label htmlFor="latex-tex-input" style={labelStyle}>
            {t('Mã LaTeX', 'LaTeX Code')}
          </label>

          <button
            type="button"
            aria-label={t('Xóa nội dung công thức', 'Clear equation input')}
            title={t('Xóa nội dung', 'Clear')}
            onClick={() => {
              setTex('');
              textareaRef.current?.focus();
            }}
            disabled={!tex}
            style={{
              ...buttonStyle,
              minHeight: 26,
              padding: '4px 7px',
              color: '#94a3b8',
              opacity: tex ? 1 : 0.4,
              cursor: tex ? 'pointer' : 'default',
            }}
          >
            <Trash2 size={13} />
            {t('Xóa', 'Clear')}
          </button>
        </div>

        <textarea
          ref={textareaRef}
          id="latex-tex-input"
          rows={3}
          value={tex}
          placeholder={t(
            String.raw`Ví dụ: \int_{0}^{1} x^2\,dx = \frac{1}{3}`,
            String.raw`Example: \int_{0}^{1} x^2\,dx = \frac{1}{3}`,
          )}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setTex(event.target.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
          }}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            resize: 'vertical',
            minHeight: 86,
            padding: 11,
            background: '#1e293b',
            border: '1px solid rgba(148,163,184,0.24)',
            borderRadius: 9,
            color: '#f8fafc',
            fontFamily: 'Consolas, Monaco, monospace',
            fontSize: 13,
            lineHeight: 1.6,
          }}
        />
      </section>

      <section style={sectionStyle}>
        <span style={labelStyle}>{t('Xem trước', 'Preview')}</span>

        <div
          className="latex-preview-box"
          aria-live="polite"
          style={{
            minHeight: 94,
            padding: '16px 12px',
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            borderRadius: 10,
            border: '1px solid rgba(148,163,184,0.24)',
            background: getBackgroundBaseColor(pageBackground),
            color,
            overflowX: 'auto',
          }}
        >
          {!tex.trim() ? (
            <span
              style={{
                margin: 'auto',
                color: isChalkboard ? '#a7c5b1' : '#64748b',
                fontSize: 13,
              }}
            >
              {t('Công thức sẽ hiển thị tại đây', 'Equation preview will appear here')}
            </span>
          ) : preview.ok ? (
            <div
              style={{
                flexShrink: 0,
                margin: 'auto',
                padding: bgMode === 'soft' ? '8px 14px' : 0,
                borderRadius: bgMode === 'soft' ? 12 : 0,
                background:
                  bgMode === 'soft'
                    ? isChalkboard
                      ? 'rgba(255,255,255,0.12)'
                      : '#e2e8f0'
                    : 'transparent',
                color,
                fontSize,
                lineHeight: 1.5,
              }}
              dangerouslySetInnerHTML={{ __html: preview.html }}
            />
          ) : (
            <div
              role="alert"
              style={{
                color: isChalkboard ? '#fca5a5' : '#dc2626',
                fontSize: 13,
                lineHeight: 1.5,
              }}
            >
              {t(
                'Công thức LaTeX chưa hợp lệ. Vui lòng kiểm tra lại cú pháp.',
                'Invalid LaTeX expression. Please check the syntax.',
              )}
            </div>
          )}
        </div>
      </section>

      <section style={sectionStyle}>
        <span style={labelStyle}>{t('Mẫu công thức nhanh', 'Quick Templates')}</span>

        <div
          role="group"
          aria-label={t('Danh mục công thức', 'Equation categories')}
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: 5,
          }}
        >
          {CATEGORIES.map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={category === item}
              onClick={() => setCategory(item)}
              style={{
                ...selectedButtonStyle(category === item),
                padding: '7px 4px',
                whiteSpace: 'nowrap',
              }}
            >
              {locale === 'en' ? CATEGORY_LABELS_EN[item] : item}
            </button>
          ))}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns:
              category === 'Ký hiệu'
                ? 'repeat(6, minmax(0, 1fr))'
                : 'repeat(2, minmax(0, 1fr))',
            gap: 6,
          }}
        >
          {MATH_TEMPLATES[category].map((template) => (
            <button
              key={template.tex}
              type="button"
              title={template.tex}
              onClick={() => insertTemplate(template.tex)}
              style={{
                ...buttonStyle,
                justifyContent: category === 'Ký hiệu' ? 'center' : 'flex-start',
                padding: '8px 9px',
                fontSize: category === 'Ký hiệu' ? 17 : 12,
              }}
            >
              {locale === 'en' ? template.labelEn : template.label}
            </button>
          ))}
        </div>
      </section>

      <section style={sectionStyle}>
        <span style={labelStyle}>{t('Màu chữ', 'Text Color')}</span>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 9,
          }}
        >
          {QUICK_COLORS.map(({ label, labelEn, value }) => {
            const selected = color.toLowerCase() === value.toLowerCase();
            const colorLabel = locale === 'en' ? labelEn : label;

            return (
              <button
                key={value}
                type="button"
                title={colorLabel}
                aria-label={colorLabel}
                aria-pressed={selected}
                onClick={() => setColor(value)}
                style={{
                  width: 30,
                  height: 30,
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 8,
                  background: value,
                  border: '1px solid rgba(148,163,184,0.5)',
                  outline: selected ? '2px solid #60a5fa' : 'none',
                  outlineOffset: 2,
                  cursor: 'pointer',
                  color: value === '#f8fafc' ? '#0f172a' : '#ffffff',
                }}
              >
                {selected && <Check size={15} strokeWidth={2.5} />}
              </button>
            );
          })}

          <input
            type="color"
            aria-label={t('Chọn màu tùy chỉnh', 'Pick custom color')}
            title={t('Màu tùy chỉnh', 'Custom color')}
            value={color}
            onChange={(event) => setColor(event.target.value)}
            style={{
              width: 32,
              height: 32,
              padding: 2,
              borderRadius: 8,
              border: '1px solid rgba(148,163,184,0.24)',
              background: '#1e293b',
              cursor: 'pointer',
            }}
          />
        </div>
      </section>

      <section style={sectionStyle}>
        <label htmlFor="latex-font-size" style={labelStyle}>
          {t(`Cỡ chữ: ${fontSize}px`, `Font Size: ${fontSize}px`)}
        </label>

        <input
          id="latex-font-size"
          type="range"
          min={24}
          max={96}
          step={2}
          value={fontSize}
          onChange={(event) => setFontSize(Number(event.target.value))}
          style={{
            width: '100%',
            margin: 0,
            accentColor: '#2563eb',
            cursor: 'pointer',
          }}
        />

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            color: '#94a3b8',
            fontSize: 11,
          }}
        >
          <span>24px</span>
          <span>96px</span>
        </div>
      </section>

      <section style={sectionStyle}>
        <span style={labelStyle}>{t('Nền công thức', 'Background')}</span>

        <div
          role="group"
          aria-label={t('Kiểu nền công thức', 'Equation background style')}
          style={{ display: 'flex', gap: 7 }}
        >
          <button
            type="button"
            aria-pressed={bgMode === 'none'}
            onClick={() => setBgMode('none')}
            style={{ ...selectedButtonStyle(bgMode === 'none'), flex: 1 }}
          >
            {t('Trong suốt', 'Transparent')}
          </button>

          <button
            type="button"
            aria-pressed={bgMode === 'soft'}
            onClick={() => setBgMode('soft')}
            style={{ ...selectedButtonStyle(bgMode === 'soft'), flex: 1 }}
          >
            {t('Khung nền', 'Soft Card')}
          </button>
        </div>
      </section>

      <footer
        style={{
          position: 'sticky',
          bottom: 0,
          zIndex: 2,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          margin: '0 -16px',
          padding: '10px 16px 12px',
          background: 'rgba(15,23,42,0.98)',
          borderTop: '1px solid rgba(148,163,184,0.24)',
        }}
      >
        <div style={{ display: 'flex', gap: 8 }}>
          {editingNode && (
            <button type="button" onClick={createNew} style={buttonStyle}>
              <Plus size={16} />
              {t('Tạo mới', 'New')}
            </button>
          )}

          <button
            id="latex-submit-btn"
            type="button"
            disabled={!canSubmit}
            onClick={submit}
            style={{
              ...buttonStyle,
              flex: 1,
              minHeight: 42,
              background: '#2563eb',
              borderColor: '#2563eb',
              fontSize: 13,
              fontWeight: 600,
              opacity: canSubmit ? 1 : 0.45,
              cursor: canSubmit ? 'pointer' : 'not-allowed',
            }}
          >
            {editingNode ? <Check size={17} /> : <Plus size={17} />}
            {editingNode
              ? t('Cập nhật công thức', 'Update Equation')
              : t('Chèn lên bảng', 'Insert on Board')}
          </button>
        </div>

        <div
          style={{
            textAlign: 'center',
            color: '#94a3b8',
            fontSize: 11,
          }}
        >
          {editingNode
            ? t('Ctrl+Enter để cập nhật', 'Ctrl+Enter to update')
            : t('Ctrl+Enter để chèn công thức', 'Ctrl+Enter to insert')}
        </div>
      </footer>
    </aside>
  );
}

export default LatexDock;
