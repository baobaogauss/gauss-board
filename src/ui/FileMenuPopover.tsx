import { useEffect } from 'react';
import type { CSSProperties } from 'react';
import {
  FileDown,
  FilePlus2,
  FileUp,
  FolderOpen,
  Save,
  SaveAll,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useLocale, tr } from '../core/i18n';

export interface FileMenuPopoverProps {
  open: boolean;
  onClose: () => void;
  currentFileName: string | null;
  isDirty: boolean;
  busyLabel: string | null;
  onNewLesson: () => void;
  onOpenGboard: () => void;
  onSaveGboard: () => void;
  onSaveAsGboard: () => void;
  onImportPdf: () => void;
  onExportPdf: () => void;
}

interface MenuItemProps {
  id: string;
  icon: LucideIcon;
  label: string;
  shortcut?: string;
  disabled: boolean;
  onClick: () => void;
}

const popoverStyle: CSSProperties = {
  position: 'fixed',
  top: 58,
  left: 14,
  width: 290,
  maxWidth: 'calc(100vw - 28px)',
  maxHeight: 'calc(100vh - 72px)',
  overflowY: 'auto',
  boxSizing: 'border-box',
  zIndex: 75,
  padding: 8,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  border: '1px solid rgba(148,163,184,0.24)',
  borderRadius: 13,
  background: 'rgba(15,23,42,0.97)',
  backdropFilter: 'blur(16px)',
  boxShadow: '0 16px 48px rgba(0,0,0,0.38)',
  color: '#f8fafc',
};

const dividerStyle: CSSProperties = {
  height: 1,
  flexShrink: 0,
  margin: '3px 5px',
  border: 0,
  background: 'rgba(148,163,184,0.24)',
};

function MenuItem({
  id,
  icon: Icon,
  label,
  shortcut,
  disabled,
  onClick,
}: MenuItemProps) {
  return (
    <button
      id={id}
      type="button"
      disabled={disabled}
      onClick={onClick}
      style={{
        width: '100%',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        minHeight: 39,
        padding: '9px 10px',
        border: '1px solid transparent',
        borderRadius: 7,
        background: '#1e293b',
        color: '#f8fafc',
        fontFamily: 'inherit',
        fontSize: 12,
        fontWeight: 500,
        textAlign: 'left',
        opacity: disabled ? 0.45 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
      onMouseEnter={(event) => {
        if (!disabled) {
          event.currentTarget.style.background = '#334155';
          event.currentTarget.style.borderColor = 'rgba(148,163,184,0.24)';
        }
      }}
      onMouseLeave={(event) => {
        event.currentTarget.style.background = '#1e293b';
        event.currentTarget.style.borderColor = 'transparent';
      }}
    >
      <Icon
        size={16}
        strokeWidth={1.8}
        style={{ flexShrink: 0, color: '#93c5fd' }}
      />

      <span style={{ flex: 1, lineHeight: 1.4 }}>
        {label}
      </span>

      {shortcut && (
        <kbd
          style={{
            flexShrink: 0,
            color: '#94a3b8',
            fontFamily: 'inherit',
            fontSize: 10,
            fontWeight: 400,
            whiteSpace: 'nowrap',
          }}
        >
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

export function FileMenuPopover({
  open,
  onClose,
  currentFileName,
  isDirty,
  busyLabel,
  onNewLesson,
  onOpenGboard,
  onSaveGboard,
  onSaveAsGboard,
  onImportPdf,
  onExportPdf,
}: FileMenuPopoverProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const busy = busyLabel !== null;
  const fileName = currentFileName ?? t('Bài giảng chưa đặt tên', 'Untitled lesson');

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 74,
          background: 'rgba(2,6,23,0.12)',
        }}
      />

      <div
        className="file-menu-popover glass-panel"
        role="dialog"
        aria-label={t('Menu bài giảng', 'Lesson menu')}
        aria-busy={busy}
        style={popoverStyle}
      >
        <header
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 9,
            padding: '7px 5px 10px 8px',
          }}
        >
          <div
            style={{
              flex: 1,
              minWidth: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 6,
            }}
          >
            <span
              style={{
                color: '#94a3b8',
                fontSize: 11,
                fontWeight: 500,
              }}
            >
              {t('Bài giảng hiện tại', 'Current lesson')}
            </span>

            <span
              title={fileName}
              style={{
                display: 'block',
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontSize: 13,
                fontWeight: 600,
                color: '#f8fafc',
              }}
            >
              {fileName}
            </span>

            {isDirty && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '3px 7px',
                  borderRadius: 5,
                  border: '1px solid rgba(245,158,11,0.24)',
                  background: 'rgba(245,158,11,0.12)',
                  color: '#fbbf24',
                  fontSize: 10,
                  fontWeight: 600,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: '#fbbf24',
                  }}
                />
                {t('Chưa lưu', 'Unsaved')}
              </span>
            )}
          </div>

          <button
            type="button"
            aria-label={t('Đóng menu bài giảng', 'Close lesson menu')}
            title={t('Đóng', 'Close')}
            onClick={onClose}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              width: 28,
              height: 28,
              padding: 0,
              border: '1px solid rgba(148,163,184,0.24)',
              borderRadius: 7,
              background: '#1e293b',
              color: '#cbd5e1',
              cursor: 'pointer',
            }}
          >
            <X size={15} />
          </button>
        </header>

        <hr style={dividerStyle} />

        <MenuItem
          id="file-menu-save"
          icon={Save}
          label={t('Lưu bài giảng (.gboard)', 'Save lesson (.gboard)')}
          shortcut="Ctrl+S"
          disabled={busy}
          onClick={onSaveGboard}
        />

        <MenuItem
          id="file-menu-save-as"
          icon={SaveAll}
          label={t('Lưu thành file khác...', 'Save as...')}
          shortcut="Ctrl+Shift+S"
          disabled={busy}
          onClick={onSaveAsGboard}
        />

        <MenuItem
          id="file-menu-open"
          icon={FolderOpen}
          label={t('Mở bài giảng (.gboard)...', 'Open lesson (.gboard)...')}
          shortcut="Ctrl+O"
          disabled={busy}
          onClick={onOpenGboard}
        />

        <hr style={dividerStyle} />

        <MenuItem
          id="file-menu-import-pdf"
          icon={FileUp}
          label={t('Nhập đề bài PDF...', 'Import PDF...')}
          disabled={busy}
          onClick={onImportPdf}
        />

        <MenuItem
          id="file-menu-export-pdf"
          icon={FileDown}
          label={t('Xuất toàn bộ ra PDF...', 'Export all to PDF...')}
          disabled={busy}
          onClick={onExportPdf}
        />

        <hr style={dividerStyle} />

        <MenuItem
          id="file-menu-new"
          icon={FilePlus2}
          label={t('Bài giảng mới (Trắng)', 'New lesson (Blank)')}
          disabled={busy}
          onClick={onNewLesson}
        />

        {busyLabel !== null && (
          <div
            role="status"
            aria-live="polite"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              marginTop: 5,
              padding: '10px 9px',
              borderRadius: 8,
              border: '1px solid rgba(59,130,246,0.24)',
              background: 'rgba(37,99,235,0.12)',
              color: '#93c5fd',
              fontSize: 12,
              lineHeight: 1.5,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 8,
                height: 8,
                flexShrink: 0,
                borderRadius: '50%',
                background: '#60a5fa',
                boxShadow: '0 0 8px rgba(96,165,250,0.55)',
              }}
            />
            <span>{busyLabel}</span>
          </div>
        )}
      </div>
    </>
  );
}

export default FileMenuPopover;
