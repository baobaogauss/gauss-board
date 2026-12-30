import { useEffect, useId, useSyncExternalStore } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import { boardRecorder } from '../core/recorderService';
import { useLocale, tr } from '../core/i18n';
import type {
  RecordingQuality,
  RecordingRecoveryItem,
  WebcamCorner,
  WebcamShape,
  WebcamSize,
} from '../core/types';

interface RecorderPopoverProps {
  open: boolean;
  onClose: () => void;
  onStartRecording: () => void;
  onExportPdf?: () => void;
}

const QUALITY_OPTIONS: ReadonlyArray<{
  value: RecordingQuality;
  label: string;
  description: string;
  descriptionEn: string;
}> = [
  {
    value: '1080p',
    label: 'Full HD 1080p',
    description: 'Nét chuẩn YouTube',
    descriptionEn: 'Crisp YouTube quality',
  },
  {
    value: '720p',
    label: 'HD 720p',
    description: 'Nhẹ gửi Zalo',
    descriptionEn: 'Lighter file size',
  },
];

const SHAPE_OPTIONS: ReadonlyArray<{
  value: WebcamShape;
  label: string;
  labelEn: string;
}> = [
  { value: 'circle', label: 'Tròn', labelEn: 'Circle' },
  { value: 'rounded', label: 'Bo góc', labelEn: 'Rounded' },
];

const SIZE_OPTIONS: ReadonlyArray<{
  value: WebcamSize;
  label: string;
  labelEn: string;
}> = [
  { value: 'small', label: 'Nhỏ', labelEn: 'Small' },
  { value: 'medium', label: 'Vừa', labelEn: 'Medium' },
  { value: 'large', label: 'Lớn', labelEn: 'Large' },
];

const CORNER_OPTIONS: ReadonlyArray<{
  value: WebcamCorner;
  label: string;
  labelEn: string;
}> = [
  { value: 'top-left', label: 'Trên trái', labelEn: 'Top Left' },
  { value: 'top-right', label: 'Trên phải', labelEn: 'Top Right' },
  { value: 'bottom-left', label: 'Dưới trái', labelEn: 'Bottom Left' },
  { value: 'bottom-right', label: 'Dưới phải', labelEn: 'Bottom Right' },
];

const styles = {
  popover: {
    position: 'fixed',
    top: 'calc(var(--teacher-toolbar-height, 56px) + 8px)',
    right: 12,
    zIndex: 55,
    width: 'min(340px, calc(100vw - 24px))',
    maxHeight: 'calc(100dvh - var(--teacher-toolbar-height, 56px) - 24px)',
    boxSizing: 'border-box',
    overflowY: 'auto',
    padding: 16,
    border: '1px solid rgba(148, 163, 184, 0.22)',
    borderRadius: 18,
    background: 'rgba(15, 23, 42, 0.97)',
    backdropFilter: 'blur(24px)',
    boxShadow: '0 20px 60px rgba(0, 0, 0, 0.42)',
    color: '#f1f5f9',
    fontSize: 13,
    lineHeight: 1.5,
  },

  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 12,
    borderBottom: '1px solid rgba(148, 163, 184, 0.15)',
  },

  title: {
    margin: 0,
    fontSize: 16,
    fontWeight: 700,
    letterSpacing: '-0.3px',
  },

  closeButton: {
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 28,
    height: 28,
    padding: 0,
    border: '1px solid rgba(148, 163, 184, 0.18)',
    borderRadius: 8,
    background: 'rgba(148, 163, 184, 0.08)',
    color: '#cbd5e1',
    fontSize: 19,
    lineHeight: 1,
    cursor: 'pointer',
  },

  fieldset: {
    minWidth: 0,
    margin: 0,
    padding: 0,
    border: 0,
  },

  section: {
    display: 'flex',
    flexDirection: 'column',
    gap: 9,
    padding: '13px 0',
    borderBottom: '1px solid rgba(148, 163, 184, 0.15)',
  },

  row: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },

  sectionTitle: {
    margin: 0,
    fontSize: 13,
    fontWeight: 650,
    color: '#e2e8f0',
  },

  muted: {
    color: '#94a3b8',
    fontSize: 11,
    lineHeight: 1.4,
  },

  label: {
    display: 'block',
    marginBottom: 5,
    color: '#cbd5e1',
    fontSize: 11,
    fontWeight: 500,
  },

  select: {
    width: '100%',
    minWidth: 0,
    boxSizing: 'border-box',
    padding: '8px 10px',
    border: '1px solid rgba(148, 163, 184, 0.22)',
    borderRadius: 8,
    background: '#1e293b',
    color: '#e2e8f0',
    font: 'inherit',
    fontSize: 12,
    colorScheme: 'dark',
  },

  twoColumns: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 6,
  },

  threeColumns: {
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    gap: 6,
  },

  meter: {
    display: 'grid',
    gridTemplateColumns: 'repeat(12, minmax(0, 1fr))',
    gap: 4,
    padding: 7,
    border: '1px solid rgba(148, 163, 184, 0.1)',
    borderRadius: 7,
    background: '#0f172a',
  },

  webcamControls: {
    display: 'flex',
    flexDirection: 'column',
    gap: 11,
    padding: 10,
    border: '1px solid rgba(148, 163, 184, 0.12)',
    borderRadius: 10,
    background: 'rgba(30, 41, 59, 0.6)',
  },

  recovery: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    marginTop: 13,
    padding: 11,
    border: '1px solid rgba(245, 158, 11, 0.32)',
    borderRadius: 11,
    background: 'rgba(245, 158, 11, 0.08)',
  },

  recoveryTitle: {
    margin: 0,
    color: '#fbbf24',
    fontSize: 12,
    fontWeight: 700,
  },

  recoveryItem: {
    display: 'flex',
    flexDirection: 'column',
    gap: 7,
    padding: 9,
    border: '1px solid rgba(245, 158, 11, 0.16)',
    borderRadius: 8,
    background: 'rgba(15, 23, 42, 0.55)',
  },

  recoveryFileName: {
    color: '#fde68a',
    fontSize: 12,
    fontWeight: 600,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },

  recoveryActions: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: 6,
  },

  startButton: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    width: '100%',
    marginTop: 14,
    padding: '12px 10px',
    border: '1px solid rgba(248, 113, 113, 0.4)',
    borderRadius: 10,
    background: 'linear-gradient(135deg, #ef4444, #dc2626)',
    boxShadow: '0 4px 16px rgba(220, 38, 38, 0.25)',
    color: '#ffffff',
    fontSize: 13,
    fontWeight: 700,
    cursor: 'pointer',
  },
} satisfies Record<string, CSSProperties>;

const dateFormatters = {
  vi: new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
  }),
  en: new Intl.DateTimeFormat('en-US', {
    dateStyle: 'short',
    timeStyle: 'short',
  }),
};

const sizeFormatters = {
  vi: new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }),
  en: new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }),
};

const subscribeRecorder = (listener: () => void) =>
  boardRecorder.subscribe(listener);

const getRecorderSnapshot = () => boardRecorder.getSnapshot();

function pillStyle(selected: boolean): CSSProperties {
  return {
    minWidth: 0,
    padding: '7px 6px',
    border: selected
      ? '1px solid rgba(56, 189, 248, 0.65)'
      : '1px solid rgba(148, 163, 184, 0.18)',
    borderRadius: 8,
    background: selected
      ? 'rgba(14, 165, 233, 0.15)'
      : 'rgba(148, 163, 184, 0.06)',
    color: selected ? '#7dd3fc' : '#cbd5e1',
    fontSize: 11,
    fontWeight: selected ? 650 : 500,
    textAlign: 'center',
    cursor: 'pointer',
    transition: 'background 150ms ease, border-color 150ms ease',
  };
}

interface ToggleProps {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}

function Toggle({ checked, label, onChange }: ToggleProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);

  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      title={checked ? t('Tắt', 'Turn off') : t('Bật', 'Turn on')}
      onClick={() => onChange(!checked)}
      style={{
        position: 'relative',
        flexShrink: 0,
        width: 36,
        height: 20,
        padding: 0,
        border: '1px solid transparent',
        borderRadius: 999,
        background: checked ? '#0ea5e9' : '#475569',
        cursor: 'pointer',
        transition: 'background 150ms ease',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 2,
          left: 3,
          width: 14,
          height: 14,
          borderRadius: '50%',
          background: '#ffffff',
          boxShadow: '0 1px 4px rgba(0, 0, 0, 0.2)',
          transform: checked ? 'translateX(15px)' : 'translateX(0)',
          transition: 'transform 150ms ease',
        }}
      />
    </button>
  );
}

interface ChoiceGroupProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; labelEn: string }>;
  onChange: (value: T) => void;
  columns?: 2 | 3;
  renderOption?: (option: { value: T; label: string }) => ReactNode;
}

function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  columns = 2,
  renderOption,
}: ChoiceGroupProps<T>) {
  const locale = useLocale();

  return (
    <div>
      <div style={styles.label}>{label}</div>

      <div
        role="group"
        aria-label={label}
        style={columns === 3 ? styles.threeColumns : styles.twoColumns}
      >
        {options.map((option) => {
          const resolvedLabel = locale === 'en' ? option.labelEn : option.label;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={value === option.value}
              style={pillStyle(value === option.value)}
              onClick={() => onChange(option.value)}
            >
              {renderOption
                ? renderOption({ value: option.value, label: resolvedLabel })
                : resolvedLabel}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AudioMeter({ level }: { level: number }) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);

  const normalizedLevel = Number.isFinite(level)
    ? Math.max(0, Math.min(1, level))
    : 0;

  const activeSegments = Math.ceil(normalizedLevel * 12);

  return (
    <div>
      <div style={{ ...styles.row, marginBottom: 5 }}>
        <span style={styles.muted}>{t('Mức tín hiệu trực tiếp', 'Live signal level')}</span>

        <span style={styles.muted}>
          {Math.round(normalizedLevel * 100)}%
        </span>
      </div>

      <div
        role="meter"
        aria-label={t('Mức âm lượng micro', 'Microphone input level')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(normalizedLevel * 100)}
        style={styles.meter}
      >
        {Array.from({ length: 12 }, (_, index) => {
          const active = index < activeSegments;

          const color =
            index < 7
              ? '#22c55e'
              : index < 10
                ? '#eab308'
                : '#ef4444';

          return (
            <span
              key={index}
              aria-hidden="true"
              style={{
                height: 15,
                borderRadius: 3,
                background: active ? color : '#263448',
                boxShadow: active ? `0 0 6px ${color}55` : 'none',
                transition: 'background 80ms linear',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

function CornerPreview({ corner }: { corner: WebcamCorner }) {
  const isTop = corner.startsWith('top-');
  const isLeft = corner.endsWith('-left');

  return (
    <span
      aria-hidden="true"
      style={{
        position: 'relative',
        display: 'block',
        width: 27,
        height: 16,
        border: '1px solid currentColor',
        borderRadius: 3,
        opacity: 0.85,
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: isTop ? 2 : undefined,
          bottom: isTop ? undefined : 2,
          left: isLeft ? 2 : undefined,
          right: isLeft ? undefined : 2,
          width: 7,
          height: 6,
          borderRadius: 2,
          background: 'currentColor',
        }}
      />
    </span>
  );
}

function RecoveryItem({ item }: { item: RecordingRecoveryItem }) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const modifiedAt = new Date(item.modifiedAt);
  const sizeMB = sizeFormatters[locale].format(item.sizeBytes / (1024 * 1024));

  return (
    <div style={styles.recoveryItem}>
      <div style={styles.recoveryFileName} title={item.fileName}>
        {item.fileName}
      </div>

      <div style={{ ...styles.muted, color: '#d6c59c' }}>
        {sizeMB} MB ·{' '}
        <time dateTime={modifiedAt.toISOString()}>
          {dateFormatters[locale].format(modifiedAt)}
        </time>
      </div>

      <div style={styles.recoveryActions}>
        <button
          type="button"
          aria-label={t(`Xóa ${item.fileName}`, `Delete ${item.fileName}`)}
          onClick={() => void boardRecorder.discardRecovered(item)}
          style={{
            ...pillStyle(false),
            padding: '5px 10px',
            color: '#fca5a5',
            background: 'rgba(239, 68, 68, 0.09)',
            borderColor: 'rgba(239, 68, 68, 0.25)',
          }}
        >
          {t('Xóa', 'Delete')}
        </button>

        <button
          type="button"
          aria-label={t(`Lưu lại ${item.fileName}`, `Save ${item.fileName}`)}
          onClick={() => void boardRecorder.saveRecovered(item)}
          style={{
            ...pillStyle(false),
            padding: '5px 12px',
            color: '#fcd34d',
            fontWeight: 650,
            background: 'rgba(245, 158, 11, 0.14)',
            borderColor: 'rgba(245, 158, 11, 0.35)',
          }}
        >
          {t('Lưu lại', 'Save')}
        </button>
      </div>
    </div>
  );
}

export function RecorderPopover({
  open,
  onClose,
  onStartRecording,
  onExportPdf,
}: RecorderPopoverProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const titleId = useId();

  const rec = useSyncExternalStore(
    subscribeRecorder,
    getRecorderSnapshot,
    getRecorderSnapshot,
  );

  const isIdle = rec.status === 'idle';

  useEffect(() => {
    if (!open) return;

    void boardRecorder.refreshDevices();
    void boardRecorder.refreshRecoverable();
  }, [open]);

  useEffect(() => {
    if (!open) return;

    if (isIdle) {
      void boardRecorder.startMicPreview();
      void boardRecorder.startWebcamPreview();
    }

    return () => {
      void boardRecorder.stopMicPreview();
      void boardRecorder.stopWebcamPreview();
    };
  }, [open, isIdle]);

  if (!open) return null;

  const handleStartRecording = (): void => {
    if (!isIdle) return;

    onStartRecording();
    onClose();
  };

  return (
    <aside
      className="recorder-popover glass-panel"
      role="dialog"
      aria-labelledby={titleId}
      style={styles.popover}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header style={styles.header}>
        <h2 id={titleId} style={styles.title}>
          {t('Cài đặt Ghi hình Pro', 'Pro Recording Settings')}
        </h2>

        <button
          type="button"
          aria-label={t('Đóng cài đặt ghi hình', 'Close recording settings')}
          title={t('Đóng', 'Close')}
          style={styles.closeButton}
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <fieldset
        disabled={!isIdle}
        style={{
          ...styles.fieldset,
          opacity: isIdle ? 1 : 0.6,
        }}
      >
        <section style={styles.section}>
          <div>
            <h3 style={styles.sectionTitle}>{t('Chất lượng xuất', 'Export quality')}</h3>

            <span style={styles.muted}>
              {t('Độc lập với kích thước cửa sổ', 'Independent of window size')}
            </span>
          </div>

          <div
            role="group"
            aria-label={t('Chất lượng xuất video', 'Video export quality')}
            style={styles.twoColumns}
          >
            {QUALITY_OPTIONS.map((option) => {
              const selected = rec.quality === option.value;

              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => boardRecorder.setQuality(option.value)}
                  style={{
                    ...pillStyle(selected),
                    padding: '10px 5px',
                    borderRadius: 12,
                  }}
                >
                  <span
                    style={{
                      display: 'block',
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    {option.label}
                  </span>

                  <span
                    style={{
                      display: 'block',
                      marginTop: 3,
                      fontSize: 10,
                      fontWeight: 400,
                      color: selected ? '#bae6fd' : '#94a3b8',
                    }}
                  >
                    {locale === 'en' ? option.descriptionEn : option.description}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section style={styles.section}>
          <div style={styles.row}>
            <h3 style={styles.sectionTitle}>{t('Âm thanh Micro', 'Microphone audio')}</h3>

            <Toggle
              label={t('Âm thanh micro', 'Microphone audio')}
              checked={rec.micEnabled}
              onChange={(enabled) => boardRecorder.setMicEnabled(enabled)}
            />
          </div>

          <label>
            <span style={styles.label}>{t('Thiết bị micro', 'Microphone device')}</span>

            <select
              value={rec.selectedMicId ?? ''}
              disabled={!rec.micEnabled}
              style={styles.select}
              onChange={(event) =>
                boardRecorder.setSelectedMicId(event.currentTarget.value)
              }
            >
              <option value="">{t('Micro mặc định', 'Default microphone')}</option>

              {rec.mics
                .filter((device) => device.deviceId !== '')
                .map((device, index) => (
                  <option
                    key={device.deviceId}
                    value={device.deviceId}
                  >
                    {device.label || t(`Micro ${index + 1}`, `Microphone ${index + 1}`)}
                  </option>
                ))}
            </select>
          </label>

          <AudioMeter level={rec.micEnabled ? rec.audioLevel : 0} />

          <span style={styles.muted}>
            {rec.micEnabled
              ? t('Hãy nói thử để kiểm tra tín hiệu micro.', 'Speak to test the microphone signal.')
              : t('Micro đang tắt.', 'Microphone is muted.')}
          </span>
        </section>

        <section style={styles.section}>
          <div style={styles.row}>
            <h3 style={styles.sectionTitle}>
              {t('Webcam góc màn hình (PiP)', 'Corner Webcam (PiP)')}
            </h3>

            <Toggle
              label={t('Webcam góc màn hình', 'Corner webcam')}
              checked={rec.webcamEnabled}
              onChange={(enabled) =>
                boardRecorder.setWebcamEnabled(enabled)
              }
            />
          </div>

          <label>
            <span style={styles.label}>{t('Thiết bị camera', 'Camera device')}</span>

            <select
              value={rec.selectedCamId ?? ''}
              disabled={!rec.webcamEnabled}
              style={styles.select}
              onChange={(event) =>
                boardRecorder.setSelectedCamId(event.currentTarget.value)
              }
            >
              <option value="">{t('Camera mặc định', 'Default camera')}</option>

              {rec.cams
                .filter((device) => device.deviceId !== '')
                .map((device, index) => (
                  <option
                    key={device.deviceId}
                    value={device.deviceId}
                  >
                    {device.label || `Camera ${index + 1}`}
                  </option>
                ))}
            </select>
          </label>

          {rec.webcamEnabled && (
            <div style={styles.webcamControls}>
              <div style={styles.row}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 650, color: '#e2e8f0' }}>
                    {t('Xóa phông nền (AI)', 'Background removal (AI)')}
                  </div>
                  <div style={styles.muted}>
                    {rec.webcamBgRemoval
                      ? rec.webcamBgStatus === 'loading'
                        ? t('Đang khởi tạo AI tách nền offline...', 'Initializing offline AI cutout...')
                        : rec.webcamBgStatus === 'error'
                          ? t('Không tải được AI tách nền — dùng khung thường.', 'Failed to load AI cutout — using standard frame.')
                          : t('Chỉ hiện hình giáo viên, ẩn nền sau.', 'Shows teacher only, hides background.')
                      : t('Tách người trong suốt, không còn khung nền.', 'Transparent person cutout with no frame.')}
                  </div>
                </div>
                <Toggle
                  label={t('Xóa phông nền webcam bằng AI', 'AI webcam background removal')}
                  checked={rec.webcamBgRemoval}
                  onChange={(enabled) =>
                    boardRecorder.setWebcamBgRemoval(enabled)
                  }
                />
              </div>

              {!rec.webcamBgRemoval && (
                <ChoiceGroup
                  label={t('Hình dáng', 'Shape')}
                  value={rec.webcamShape}
                  options={SHAPE_OPTIONS}
                  onChange={(shape) => boardRecorder.setWebcamShape(shape)}
                  renderOption={(option) => (
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          width: 13,
                          height: 13,
                          border: '1.5px solid currentColor',
                          borderRadius:
                            option.value === 'circle' ? '50%' : 3,
                        }}
                      />

                      {option.label}
                    </span>
                  )}
                />
              )}

              <ChoiceGroup
                label={t('Kích cỡ', 'Size')}
                value={rec.webcamSize}
                options={SIZE_OPTIONS}
                columns={3}
                onChange={(size) => boardRecorder.setWebcamSize(size)}
              />

              <ChoiceGroup
                label={t('Vị trí góc', 'Corner position')}
                value={rec.webcamCorner}
                options={CORNER_OPTIONS}
                onChange={(corner) => boardRecorder.setWebcamCorner(corner)}
                renderOption={(option) => (
                  <span
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 5,
                    }}
                  >
                    <CornerPreview corner={option.value} />
                    {option.label}
                  </span>
                )}
              />
            </div>
          )}
        </section>
      </fieldset>

      {rec.recoverable.length > 0 && (
        <section
          aria-label={t('Khôi phục bản quay chưa lưu', 'Recover unsaved recordings')}
          style={styles.recovery}
        >
          <h3 style={styles.recoveryTitle}>
            {t(
              `⚠ Phục hồi bản quay chưa lưu (${rec.recoverable.length})`,
              `⚠ Recover unsaved recordings (${rec.recoverable.length})`,
            )}
          </h3>

          <span style={{ ...styles.muted, color: '#d6c59c' }}>
            {t(
              'Có bản ghi từ phiên trước chưa được lưu. Bạn có thể lưu lại hoặc xóa bản ghi bên dưới.',
              'Unsaved recordings from a previous session were found. Save or discard them below.',
            )}
          </span>

          {rec.recoverable.map((item) => (
            <RecoveryItem key={item.filePath} item={item} />
          ))}
        </section>
      )}

      {rec.error && (
        <div
          role="alert"
          style={{
            marginTop: 12,
            padding: '8px 10px',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            borderRadius: 8,
            background: 'rgba(239, 68, 68, 0.1)',
            color: '#fca5a5',
            fontSize: 11,
            overflowWrap: 'anywhere',
          }}
        >
          {rec.error}
        </div>
      )}

      {rec.notice && (
        <div
          role="status"
          style={{
            marginTop: 10,
            color: '#86efac',
            fontSize: 11,
            overflowWrap: 'anywhere',
          }}
        >
          {rec.notice}
        </div>
      )}

      {isIdle && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
          <button
            type="button"
            style={{ ...styles.startButton, marginTop: 0 }}
            onClick={handleStartRecording}
          >
            <span
              aria-hidden="true"
              style={{
                width: 9,
                height: 9,
                flexShrink: 0,
                borderRadius: '50%',
                background: '#ffffff',
                boxShadow: '0 0 0 3px rgba(255, 255, 255, 0.15)',
              }}
            />

            {t(`Bắt đầu Ghi hình (${rec.quality})`, `Start Recording (${rec.quality})`)}
          </button>

          {onExportPdf && (
            <button
              type="button"
              id="recorder-export-pdf-btn"
              onClick={() => {
                onClose();
                onExportPdf();
              }}
              style={{
                ...pillStyle(false),
                width: '100%',
                padding: '9px 10px',
                borderRadius: 10,
                borderColor: 'rgba(56, 189, 248, 0.42)',
                background: 'rgba(14, 165, 233, 0.14)',
                color: '#7dd3fc',
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              {t('📄 Xuất kèm Bài giảng PDF (gửi học sinh)', '📄 Also Export Lesson PDF (for students)')}
            </button>
          )}
        </div>
      )}
    </aside>
  );
}

export default RecorderPopover;