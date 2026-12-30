import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ClipboardCopy,
  History,
  Monitor,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

import { calculatorStore } from '../core/casio/calculatorStore';
import { FX580_MANIFEST } from '../core/casio/models/fx580vnx.keymap';
import { FX880_MANIFEST } from '../core/casio/models/fx880btg.keymap';
import {
  blitLcdToCanvas,
  LCD_H,
  LCD_W,
  renderCalculatorLcd,
} from '../core/casio/lcdRenderer';
import type { PhysicalKeyDef } from '../core/casio/types';
import { useLocale, tr } from '../core/i18n';

export interface CasioPanelProps {
  onPasteLatex: (latex: string) => void;
  zIndex?: number;
  onFocus?: () => void;
}

const BASE_BODY_W = 336;

function keyBg(key: PhysicalKeyDef, glowing: boolean): string {
  if (glowing) return '#38bdf8';
  switch (key.variant) {
    case 'del-ac':
      return '#2563eb';
    case 'num':
      return '#f1f5f9';
    case 'op':
      return '#e2e8f0';
    case 'exe':
      return '#334155';
    case 'shift':
      return '#854d0e';
    case 'alpha':
      return '#831843';
    case 'ok':
    case 'home':
      return '#1d4ed8';
    case 'on':
      return '#334155';
    default:
      return '#1e293b';
  }
}

function keyFg(key: PhysicalKeyDef, glowing: boolean): string {
  if (glowing) return '#0f172a';
  if (key.variant === 'num' || key.variant === 'op') return '#0f172a';
  return '#f8fafc';
}

export function CasioPanel({ onPasteLatex, zIndex = 65, onFocus }: CasioPanelProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const snap = useSyncExternalStore(
    calculatorStore.subscribe,
    calculatorStore.getSnapshot,
  );
  const lcdCanvasRef = useRef<HTMLCanvasElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [cursorOn, setCursorOn] = useState(true);
  const [glowKeyId, setGlowKeyId] = useState<string | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  // Authentic LCD cursor blink (530ms)
  useEffect(() => {
    if (!snap.visible) return;
    const id = window.setInterval(() => setCursorOn((v) => !v), 530);
    return () => window.clearInterval(id);
  }, [snap.visible]);

  // Brief key-press glow halo on Teacher panel
  useEffect(() => {
    if (!snap.state.lastPressedKeyId) return;
    setGlowKeyId(snap.state.lastPressedKeyId);
    const t = window.setTimeout(() => setGlowKeyId(null), 320);
    return () => window.clearTimeout(t);
  }, [snap.state.revision, snap.state.lastPressedKeyId]);

  // Render crisp 192×63 dot-matrix framebuffer to LCD canvas
  useEffect(() => {
    if (!snap.visible) return;
    const canvas = lcdCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const frame = renderCalculatorLcd(snap.state, cursorOn);
    blitLcdToCanvas(ctx, frame.pixels, snap.state.model, 0, 0, canvas.width, canvas.height);
  }, [snap.visible, snap.state, cursorOn]);

  if (!snap.visible) return null;

  const manifest =
    snap.state.model === 'fx880btg' ? FX880_MANIFEST : FX580_MANIFEST;
  const theme = manifest.bodyTheme;
  const scale = snap.scale;

  // Convert logical 1920×1080 placement to viewport CSS pixels cleanly, clamping on phones
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1920;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 1080;
  const isCompactPhone = vw <= 820 || (vh <= 500 && vw <= 960);
  const uiScale = Math.min(vw / 1920, vh / 1080);
  const maxCompactW = Math.max(260, vw - 16);
  const effectiveScale = isCompactPhone
    ? Math.min(scale, maxCompactW / BASE_BODY_W)
    : scale;
  const panelCssW = Math.round(BASE_BODY_W * effectiveScale);
  const leftPx = isCompactPhone
    ? Math.max(8, Math.round((vw - panelCssW) / 2))
    : Math.max(8, Math.min(vw - panelCssW - 8, Math.round(snap.x * uiScale)));
  const topPx = Math.max(
    58,
    Math.min(vh - 180, Math.round(snap.y * uiScale)),
  );

  // Group keys by row 1..9
  const rows: PhysicalKeyDef[][] = [];
  for (let r = 1; r <= 9; r += 1) {
    rows.push(
      manifest.keys
        .filter((k) => k.row === r)
        .sort((a, b) => a.col - b.col),
    );
  }

  const handleHeaderPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isCompactPhone) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: snap.x,
      startY: snap.y,
    };
  };

  const handleHeaderPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const inv = uiScale > 0.05 ? 1 / uiScale : 1;
    const nx = Math.max(20, Math.min(1880 - 340 * scale, d.startX + (e.clientX - d.startClientX) * inv));
    const ny = Math.max(60, Math.min(1040 - 300 * scale, d.startY + (e.clientY - d.startClientY) * inv));
    calculatorStore.setPlacement(nx, ny);
  };

  const handleHeaderPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const key = e.key;
    const matched = manifest.keys.find((k) => k.pcKeys?.includes(key));
    if (matched) {
      e.preventDefault();
      e.stopPropagation();
      calculatorStore.pressKey(matched.id);
    }
  };

  const handlePasteToBoard = () => {
    const tex = calculatorStore.getActiveLatex();
    if (tex) {
      onPasteLatex(tex);
    }
  };

  const ctrlBtnStyle: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    height: 24,
    padding: '0 6px',
    borderRadius: 6,
    border: '1px solid rgba(148, 163, 184, 0.24)',
    background: 'rgba(30, 41, 59, 0.85)',
    color: '#cbd5e1',
    fontSize: 11,
    fontWeight: 600,
    cursor: 'pointer',
  };

  const recentTrail = snap.state.keyTrail.slice(-9);

  return (
    <div
      ref={panelRef}
      id="gauss-casio-panel"
      tabIndex={0}
      role="dialog"
      aria-label={t(
        `Máy tính khoa học ${manifest.brandBadge} ${manifest.modelBadge}`,
        `Scientific calculator ${manifest.brandBadge} ${manifest.modelBadge}`,
      )}
      onKeyDown={handleKeyDown}
      onPointerDown={(e) => {
        e.stopPropagation();
        onFocus?.();
      }}
      style={{
        position: 'fixed',
        left: leftPx,
        ...(isCompactPhone
          ? {
              top: 'auto',
              bottom: 'calc(56px + env(safe-area-inset-bottom))',
              maxHeight: 'min(64dvh, calc(var(--gb-vvh, 100dvh) - 116px))',
              overflowY: 'auto',
            }
          : { top: topPx }),
        width: panelCssW,
        zIndex,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        outline: 'none',
        userSelect: 'none',
      }}
    >
      {/* OUTER GAUSS BOARD CONTROL BEZEL (Strictly outside authentic calculator body!) */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 4,
          padding: '5px 7px',
          borderRadius: 11,
          background: 'rgba(15, 23, 42, 0.94)',
          border: '1px solid rgba(96, 165, 250, 0.35)',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.32)',
          cursor: 'grab',
        }}
      >
        <div style={{ display: 'flex', gap: 3 }}>
          <button
            type="button"
            id="casio-model-580"
            aria-pressed={snap.state.model === 'fx580vnx'}
            onClick={() => calculatorStore.setModel('fx580vnx')}
            style={{
              ...ctrlBtnStyle,
              background: snap.state.model === 'fx580vnx' ? '#2563eb' : 'rgba(30, 41, 59, 0.7)',
              color: snap.state.model === 'fx580vnx' ? '#ffffff' : '#94a3b8',
              borderColor: snap.state.model === 'fx580vnx' ? '#60a5fa' : 'rgba(148,163,184,0.2)',
            }}
          >
            fx-580
          </button>
          <button
            type="button"
            id="casio-model-880"
            aria-pressed={snap.state.model === 'fx880btg'}
            onClick={() => calculatorStore.setModel('fx880btg')}
            style={{
              ...ctrlBtnStyle,
              background: snap.state.model === 'fx880btg' ? '#2563eb' : 'rgba(30, 41, 59, 0.7)',
              color: snap.state.model === 'fx880btg' ? '#ffffff' : '#94a3b8',
              borderColor: snap.state.model === 'fx880btg' ? '#60a5fa' : 'rgba(148,163,184,0.2)',
            }}
          >
            fx-880
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          <button
            type="button"
            id="casio-paste-latex-btn"
            title={t('Dán công thức / kết quả LaTeX thẳng lên bảng', 'Paste LaTeX formula / result onto board')}
            onClick={handlePasteToBoard}
            style={{
              ...ctrlBtnStyle,
              background: 'rgba(16, 185, 129, 0.2)',
              borderColor: 'rgba(52, 211, 153, 0.45)',
              color: '#6ee7b7',
            }}
          >
            <ClipboardCopy size={12} />
            <span>{t('Dán', 'Paste')}</span>
          </button>

          <button
            type="button"
            id="casio-tv-toggle"
            title={t('Đồng bộ máy tính lên TV Học sinh & Video Ghi hình', 'Sync calculator to Student TV & Recording')}
            aria-pressed={snap.showOnTv}
            onClick={() => calculatorStore.setShowOnTv(!snap.showOnTv)}
            style={{
              ...ctrlBtnStyle,
              background: snap.showOnTv ? 'rgba(59, 130, 246, 0.25)' : 'rgba(30, 41, 59, 0.6)',
              color: snap.showOnTv ? '#93c5fd' : '#64748b',
            }}
          >
            <Monitor size={12} />
          </button>

          <button
            type="button"
            id="casio-trail-toggle"
            title={t('Bật/tắt dải lịch sử phím thầy vừa bấm', 'Toggle keystroke history strip')}
            aria-pressed={snap.showTrail}
            onClick={() => calculatorStore.setShowTrail(!snap.showTrail)}
            style={{
              ...ctrlBtnStyle,
              background: snap.showTrail ? 'rgba(250, 204, 21, 0.18)' : 'rgba(30, 41, 59, 0.6)',
              color: snap.showTrail ? '#fde047' : '#64748b',
            }}
          >
            <History size={12} />
          </button>

          <button
            type="button"
            title={t('Thu nhỏ máy tính', 'Zoom out calculator')}
            onClick={() => calculatorStore.setScale(scale - 0.1)}
            style={{ ...ctrlBtnStyle, padding: '0 4px' }}
          >
            <ZoomOut size={12} />
          </button>
          <button
            type="button"
            title={t('Phóng to máy tính', 'Zoom in calculator')}
            onClick={() => calculatorStore.setScale(scale + 0.1)}
            style={{ ...ctrlBtnStyle, padding: '0 4px' }}
          >
            <ZoomIn size={12} />
          </button>

          <button
            type="button"
            id="casio-close-btn"
            title={t('Đóng máy tính (phím K)', 'Close calculator (K)')}
            onClick={() => calculatorStore.setVisible(false)}
            style={{
              ...ctrlBtnStyle,
              padding: '0 4px',
              background: 'rgba(239, 68, 68, 0.16)',
              borderColor: 'rgba(248, 113, 113, 0.35)',
              color: '#fca5a5',
            }}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* AUTHENTIC CALCULATOR BODY (GAUSS fx-580VN X / GAUSS fx-880BTG) */}
      <div
        style={{
          padding: `${Math.round(11 * scale)}px ${Math.round(12 * scale)}px ${Math.round(13 * scale)}px`,
          borderRadius: Math.round(18 * scale),
          background: theme.shellBg,
          border: `1.5px solid ${theme.shellBorder}`,
          boxShadow: '0 18px 46px rgba(0, 0, 0, 0.45)',
          display: 'flex',
          flexDirection: 'column',
          gap: Math.round(8 * scale),
        }}
      >
        {/* Top Faceplate */}
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            paddingInline: 2,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span
              style={{
                fontSize: Math.round(13 * scale),
                fontWeight: 900,
                letterSpacing: '0.08em',
                color: '#f8fafc',
              }}
            >
              {manifest.brandBadge}
            </span>
            <span
              style={{
                fontSize: Math.round(8 * scale),
                fontWeight: 700,
                letterSpacing: '0.06em',
                color: '#94a3b8',
              }}
            >
              {manifest.subtitleBadge}
            </span>
          </div>
          <span
            style={{
              fontSize: Math.round(13 * scale),
              fontWeight: 800,
              fontStyle: 'italic',
              color: '#93c5fd',
            }}
          >
            {manifest.modelBadge}
          </span>
        </div>

        {/* Crisp 192×63 Dot-Matrix LCD Screen */}
        <div
          style={{
            padding: Math.round(6 * scale),
            borderRadius: Math.round(9 * scale),
            background: theme.bezelBg,
            border: '1px solid rgba(148, 163, 184, 0.25)',
            boxShadow: 'inset 0 2px 6px rgba(0, 0, 0, 0.5)',
          }}
        >
          <canvas
            ref={lcdCanvasRef}
            id="casio-lcd-canvas"
            width={LCD_W * 4}
            height={LCD_H * 4}
            style={{
              display: 'block',
              width: '100%',
              aspectRatio: `${LCD_W} / ${LCD_H}`,
              borderRadius: 4,
              background: theme.lcdBg,
            }}
          />
        </div>

        {/* Authentic 9-Row Hardware Keypad */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: Math.round(7 * scale),
            marginTop: Math.round(4 * scale),
          }}
        >
          {rows.map((rowKeys, rowIdx) => {
            const cols = rowIdx < 5 ? 6 : 5;
            const isNumpad = rowIdx >= 5;
            return (
              <div
                key={rowIdx}
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  gap: Math.round(5 * scale),
                }}
              >
                {rowKeys.map((key) => {
                  const glowing = glowKeyId === key.id;
                  const modifierActive =
                    (key.id === 'SHIFT' && snap.state.modifier === 'shift') ||
                    (key.id === 'ALPHA' && snap.state.modifier === 'alpha') ||
                    (key.id === 'STO' && snap.state.modifier === 'sto');

                  return (
                    <div
                      key={key.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        gap: 1,
                      }}
                    >
                      {/* SHIFT (yellow) & ALPHA (pink/sky) secondary legends */}
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          minHeight: Math.round(10 * scale),
                          paddingInline: 1,
                          fontSize: Math.round(8 * scale),
                          fontWeight: 700,
                          lineHeight: 1,
                          overflow: 'hidden',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <span style={{ color: theme.shiftColor }}>
                          {key.shift ?? ''}
                        </span>
                        <span style={{ color: theme.alphaColor }}>
                          {key.alpha ?? ''}
                        </span>
                      </div>

                      <button
                        type="button"
                        id={`casio-key-${key.id}`}
                        data-key-id={key.id}
                        title={[
                          key.primary,
                          key.shift ? `SHIFT: ${key.shift}` : '',
                          key.alpha ? `ALPHA: ${key.alpha}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        onClick={() => calculatorStore.pressKey(key.id)}
                        style={{
                          height: Math.round((isNumpad ? 30 : 25) * scale),
                          padding: 0,
                          borderRadius: Math.round((isNumpad ? 7 : 6) * scale),
                          border:
                            glowing || modifierActive
                              ? '1.5px solid #facc15'
                              : '1px solid rgba(148, 163, 184, 0.24)',
                          background: keyBg(key, glowing),
                          color: keyFg(key, glowing),
                          fontFamily: 'inherit',
                          fontSize: Math.round((isNumpad ? 13 : 10.5) * scale),
                          fontWeight: 700,
                          cursor: 'pointer',
                          boxShadow: glowing
                            ? '0 0 10px rgba(56, 189, 248, 0.85)'
                            : '0 2px 0 rgba(0, 0, 0, 0.4)',
                          transition: 'transform 60ms ease, box-shadow 80ms ease',
                          transform: glowing ? 'translateY(1px)' : 'none',
                        }}
                      >
                        {key.primary}
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* LIVE KEYSTROKE TRAIL STRIP (For students to copy exact exam keystroke sequences!) */}
      {snap.showTrail && (
        <div
          id="casio-keystroke-trail"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            padding: '6px 8px',
            borderRadius: 11,
            background: 'rgba(15, 23, 42, 0.94)',
            border: '1px solid rgba(96, 165, 250, 0.35)',
            boxShadow: '0 8px 22px rgba(0, 0, 0, 0.32)',
            minHeight: 30,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 3,
              flex: 1,
              minWidth: 0,
            }}
          >
            {recentTrail.length === 0 ? (
              <span style={{ fontSize: 11, color: '#64748b' }}>
                {t('Dải phím bấm sẽ hiện tại đây...', 'Keystroke trail will appear here...')}
              </span>
            ) : (
              recentTrail.map((entry, idx) => (
                <span
                  key={entry.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                  }}
                >
                  <span
                    style={{
                      padding: '2px 5px',
                      borderRadius: 5,
                      fontSize: 10.5,
                      fontWeight: 700,
                      background:
                        entry.modifier === 'shift'
                          ? 'rgba(250, 204, 21, 0.2)'
                          : entry.modifier === 'alpha'
                            ? 'rgba(244, 114, 182, 0.2)'
                            : 'rgba(59, 130, 246, 0.22)',
                      color:
                        entry.modifier === 'shift'
                          ? '#fde047'
                          : entry.modifier === 'alpha'
                            ? '#f9a8d4'
                            : '#e0f2fe',
                    }}
                  >
                    {entry.label}
                  </span>
                  {idx < recentTrail.length - 1 && (
                    <span style={{ color: '#64748b', fontSize: 10 }}>→</span>
                  )}
                </span>
              ))
            )}
          </div>
          {recentTrail.length > 0 && (
            <button
              type="button"
              title={t('Xóa dải lịch sử phím', 'Clear keystroke trail')}
              onClick={() => calculatorStore.clearTrail()}
              style={{
                ...ctrlBtnStyle,
                height: 22,
                padding: '0 5px',
                color: '#94a3b8',
              }}
            >
              <Trash2 size={11} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default CasioPanel;
