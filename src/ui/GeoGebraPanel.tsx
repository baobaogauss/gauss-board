import { useState, type CSSProperties } from 'react';
import { Shapes, X } from 'lucide-react';
import { useLocale, tr } from '../core/i18n';

interface GeoGebraPanelProps {
  open: boolean;
  onClose: () => void;
}

type GeoGebraApp = 'geometry' | 'graphing' | '3d' | 'classic';

const GEOGEBRA_APPS: ReadonlyArray<{
  id: GeoGebraApp;
  label: string;
  labelEn: string;
  baseUrl: string;
}> = [
  {
    id: 'geometry',
    label: 'Hình học 2D',
    labelEn: '2D Geometry',
    baseUrl: 'https://www.geogebra.org/geometry',
  },
  {
    id: 'graphing',
    label: 'Đồ thị',
    labelEn: 'Graphing',
    baseUrl: 'https://www.geogebra.org/graphing',
  },
  {
    id: '3d',
    label: 'Hình không gian 3D',
    labelEn: '3D Calculator',
    baseUrl: 'https://www.geogebra.org/3d',
  },
  {
    id: 'classic',
    label: 'Classic',
    labelEn: 'Classic',
    baseUrl: 'https://www.geogebra.org/classic',
  },
];

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 100,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 12,
  boxSizing: 'border-box',
  background: 'rgba(15, 23, 42, 0.55)',
  backdropFilter: 'blur(3px)',
};

const panelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  minHeight: 0,
  maxWidth: 1600,
  overflow: 'hidden',
  background: '#ffffff',
  color: '#0f172a',
  border: '1px solid #e2e8f0',
  borderRadius: 14,
  boxShadow: '0 20px 60px rgba(15, 23, 42, 0.3)',
};

const toolbarStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  flexShrink: 0,
  gap: 10,
  padding: '12px 14px',
  background: '#ffffff',
  borderBottom: '1px solid #e2e8f0',
};

const toolbarRowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  gap: 10,
};

function tabStyle(active: boolean): CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '7px 12px',
    minHeight: 34,
    whiteSpace: 'nowrap',
    background: active ? '#dbeafe' : '#f8fafc',
    color: active ? '#1d4ed8' : '#475569',
    border: `1px solid ${active ? '#93c5fd' : '#e2e8f0'}`,
    borderRadius: 8,
    fontFamily: 'inherit',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  };
}

export function GeoGebraPanel({
  open,
  onClose,
}: GeoGebraPanelProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const [activeApp, setActiveApp] = useState<GeoGebraApp>('classic');

  if (!open) return null;

  const selectedApp =
    GEOGEBRA_APPS.find(({ id }) => id === activeApp) ??
    GEOGEBRA_APPS[3];
  const selectedAppLabel = locale === 'en' ? selectedApp.labelEn : selectedApp.label;
  const selectedAppUrl = `${selectedApp.baseUrl}?lang=${locale}`;

  return (
    <div className="geogebra-modal" style={overlayStyle}>
      <section
        className="geogebra-modal-panel"
        role="dialog"
        aria-modal="true"
        aria-label={t('GeoGebra Classic (Nhúng)', 'GeoGebra Classic (Embedded)')}
        style={panelStyle}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
          }
        }}
      >
        <header
          className="geogebra-modal-toolbar"
          style={toolbarStyle}
        >
          <div style={toolbarRowStyle}>
            <h2
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                margin: 0,
                fontSize: 16,
                fontWeight: 700,
              }}
            >
              <Shapes
                size={20}
                color="#2563eb"
                aria-hidden="true"
              />
              {t('GeoGebra Classic (Nhúng)', 'GeoGebra Classic (Embedded)')}
            </h2>

            <button
              type="button"
              onClick={onClose}
              aria-label={t('Đóng GeoGebra', 'Close GeoGebra')}
              style={{
                ...tabStyle(false),
                gap: 6,
                background: '#fff1f2',
                color: '#be123c',
                borderColor: '#fecdd3',
              }}
            >
              <X size={16} aria-hidden="true" />
              {t('Đóng', 'Close')}
            </button>
          </div>

          <div style={toolbarRowStyle}>
            <nav
              className="geogebra-modal-tabs"
              aria-label={t('Chọn ứng dụng GeoGebra', 'Select GeoGebra app')}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              {GEOGEBRA_APPS.map(({ id, label, labelEn }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={activeApp === id}
                  onClick={() => setActiveApp(id)}
                  style={tabStyle(activeApp === id)}
                >
                  {locale === 'en' ? labelEn : label}
                </button>
              ))}
            </nav>

            <p
              className="geogebra-modal-tip"
              style={{
                margin: 0,
                color: '#64748b',
                fontSize: 12,
                lineHeight: 1.5,
              }}
            >
              {locale === 'en' ? (
                <>
                  Tip: Press <strong>Win+Shift+S</strong> to capture, then paste{' '}
                  <strong>Ctrl+V</strong> directly onto the whiteboard
                </>
              ) : (
                <>
                  Mẹo: Bấm <strong>Win+Shift+S</strong> chụp hình rồi dán{' '}
                  <strong>Ctrl+V</strong> thẳng vào bảng trắng
                </>
              )}
            </p>
          </div>
        </header>

        <iframe
          key={`${selectedApp.id}-${locale}`}
          className="geogebra-modal-frame"
          title={`GeoGebra — ${selectedAppLabel}`}
          src={selectedAppUrl}
          allow="fullscreen"
          allowFullScreen
          style={{
            display: 'block',
            flex: '1 1 0',
            width: '100%',
            minHeight: 0,
            border: 0,
            background: '#ffffff',
          }}
        />
      </section>
    </div>
  );
}