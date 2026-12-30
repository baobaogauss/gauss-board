import { useState } from 'react';
import { Check, Copy, Crown, KeyRound, ShieldCheck, X } from 'lucide-react';
import { useLocale, tr } from '../core/i18n';
import {
  activateLicenseKey,
  deactivateLicenseKey,
  useLicense,
} from '../core/licenseStore';

export interface LicenseModalProps {
  open: boolean;
  lockedFeatureLabel?: string | null;
  onClose: () => void;
}

export function LicenseModal({
  open,
  lockedFeatureLabel,
  onClose,
}: LicenseModalProps) {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const lic = useLicense();

  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopyMachineId = async () => {
    try {
      await navigator.clipboard.writeText(lic.machineId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleActivate = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) {
      setError(
        t(
          'Vui lòng dán mã kích hoạt GAUSS-PRO-... vào ô trên.',
          'Please paste your GAUSS-PRO-... license key above.',
        ),
      );
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await activateLicenseKey(trimmed);
      if (res.isPro) {
        setKeyInput('');
        setError(null);
      } else {
        setError(
          res.error ??
            t('Mã kích hoạt không hợp lệ.', 'Invalid license key.'),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivate = async () => {
    setBusy(true);
    setError(null);
    try {
      await deactivateLicenseKey();
    } finally {
      setBusy(false);
    }
  };

  const expiryText = lic.isPro
    ? lic.expiresAt
      ? t(
          `Còn ${lic.daysLeft ?? 0} ngày (đến ${new Date(lic.expiresAt).toLocaleDateString('vi-VN')})`,
          `${lic.daysLeft ?? 0} days remaining (until ${new Date(lic.expiresAt).toLocaleDateString('en-US')})`,
        )
      : t('Bản quyền Vĩnh viễn (Lifetime)', 'Lifetime License')
    : t('Phiên bản Miễn phí (Free)', 'Free Edition');

  const proFeatures = [
    t('Hình học Không gian 3D · Cắt Thiết diện · Hệ trục Oxyz · Rã 2D', '3D Solid Geometry · Cross-Sections · Oxyz Axes · Explode to 2D'),
    t('Đại số Pro (Bảng biến thiên, Đồ thị tham số m, Hệ BPT) & LaTeX', 'Algebra Pro (Variation Table, Parametric Graphs, Inequalities) & LaTeX'),
    t('Máy tính khoa học GAUSS fx-580VN X / fx-880BTG & Toán Học sinh', 'GAUSS fx-580VN X / fx-880BTG Scientific Calculator & Student Math'),
    t('Trợ giảng AI · Phòng dạy Online Gauss Live · Video 1080p · Nhập/Xuất PDF', 'AI Math Tutor · Gauss Live Online · 1080p Recording · PDF Import/Export'),
  ];

  return (
    <div
      id="license-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('Bản quyền Gauss Board Pro', 'Gauss Board Pro License')}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 130,
        display: 'grid',
        placeItems: 'center',
        padding: 16,
        background: 'rgba(2, 6, 23, 0.68)',
        backdropFilter: 'blur(6px)',
      }}
    >
      <div
        id="license-modal-card"
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          width: 'min(490px, 100%)',
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: 16,
          background: '#0f172a',
          border: '1px solid rgba(148, 163, 184, 0.28)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55)',
          color: '#f8fafc',
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: lic.isPro
                  ? 'linear-gradient(135deg, #10b981, #059669)'
                  : 'linear-gradient(135deg, #f59e0b, #ea580c)',
                display: 'grid',
                placeItems: 'center',
                color: '#fff',
              }}
            >
              {lic.isPro ? <ShieldCheck size={20} /> : <Crown size={20} />}
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                {lic.isPro
                  ? t('Gauss Board Pro — Đã kích hoạt', 'Gauss Board Pro — Activated')
                  : t('Kích hoạt Gauss Board Pro', 'Activate Gauss Board Pro')}
              </h2>
              <div style={{ fontSize: 12, color: lic.isPro ? '#6ee7b7' : '#fbbf24' }}>
                {expiryText}
                {lic.customerName ? ` · ${lic.customerName}` : ''}
              </div>
            </div>
          </div>

          <button
            id="license-modal-close"
            type="button"
            onClick={onClose}
            aria-label={t('Đóng', 'Close')}
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              border: '1px solid rgba(148,163,184,0.28)',
              background: '#1e293b',
              color: '#cbd5e1',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <X size={16} />
          </button>
        </header>

        {lockedFeatureLabel && !lic.isPro && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              background: 'rgba(245, 158, 11, 0.14)',
              border: '1px solid rgba(245, 158, 11, 0.42)',
              color: '#fde68a',
              fontSize: 12.5,
              lineHeight: 1.45,
            }}
          >
            <strong>{lockedFeatureLabel}</strong>{' '}
            {t(
              'là tính năng thuộc bản Pro. Gửi Mã Máy bên dưới cho tác giả để nhận Mã Kích Hoạt riêng cho máy tính này.',
              'is a Pro feature. Send your Machine ID below to receive a hardware-locked activation key for this PC.',
            )}
          </div>
        )}

        {/* Machine ID Box */}
        <div
          style={{
            padding: 12,
            borderRadius: 10,
            background: '#1e293b',
            border: '1px solid rgba(148,163,184,0.22)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 600 }}>
            {t(
              '1. Mã Máy của bạn (gửi mã này khi mua bản quyền — khóa riêng cho máy này):',
              '1. Your Machine ID (send this when purchasing — key locks to this PC):',
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <code
              id="license-machine-id"
              style={{
                flex: 1,
                padding: '8px 10px',
                borderRadius: 8,
                background: '#0b1120',
                border: '1px solid rgba(96, 165, 250, 0.35)',
                color: '#7dd3fc',
                fontFamily: 'Consolas, monospace',
                fontSize: 14,
                fontWeight: 700,
                letterSpacing: '0.06em',
              }}
            >
              {lic.machineId}
            </code>
            <button
              id="license-copy-mid-btn"
              type="button"
              onClick={() => void handleCopyMachineId()}
              style={{
                height: 36,
                padding: '0 12px',
                borderRadius: 8,
                border: '1px solid rgba(148,163,184,0.3)',
                background: copied ? '#059669' : '#2563eb',
                color: '#ffffff',
                fontSize: 12,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? t('Đã copy', 'Copied') : t('Copy Mã', 'Copy ID')}
            </button>
          </div>
        </div>

        {/* Key Input Box */}
        {!lic.isPro ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label
              htmlFor="license-key-input"
              style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 600 }}
            >
              {t('2. Dán Mã Kích Hoạt (GAUSS-PRO-...):', '2. Paste Activation Key (GAUSS-PRO-...):')}
            </label>
            <textarea
              id="license-key-input"
              rows={3}
              value={keyInput}
              onChange={(e) => setKeyInput(e.currentTarget.value)}
              placeholder="GAUSS-PRO-..."
              style={{
                width: '100%',
                padding: '9px 10px',
                borderRadius: 8,
                border: '1px solid rgba(148,163,184,0.32)',
                background: '#0b1120',
                color: '#f8fafc',
                fontFamily: 'Consolas, monospace',
                fontSize: 12,
                resize: 'vertical',
              }}
            />

            {error && (
              <div
                id="license-error-msg"
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(248, 113, 113, 0.45)',
                  color: '#fecaca',
                  fontSize: 12,
                }}
              >
                {error}
              </div>
            )}

            <button
              id="license-activate-btn"
              type="button"
              disabled={busy}
              onClick={() => void handleActivate()}
              style={{
                height: 40,
                borderRadius: 9,
                border: 0,
                background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                color: '#ffffff',
                fontSize: 13.5,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              <KeyRound size={16} />
              {busy
                ? t('Đang xác thực chữ ký...', 'Verifying signature...')
                : t('Kích hoạt bản quyền Pro', 'Activate Pro License')}
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, color: '#94a3b8' }}>
              {t(
                'Đã mở khóa 100% tính năng Pro (hoạt động offline hoàn toàn).',
                '100% of Pro features unlocked (works completely offline).',
              )}
            </span>
            <button
              id="license-deactivate-btn"
              type="button"
              disabled={busy}
              onClick={() => void handleDeactivate()}
              style={{
                padding: '6px 11px',
                borderRadius: 8,
                border: '1px solid rgba(248, 113, 113, 0.4)',
                background: 'rgba(127, 29, 29, 0.35)',
                color: '#fecaca',
                fontSize: 11.5,
                fontWeight: 600,
              }}
            >
              {t('Gỡ bản quyền', 'Remove Key')}
            </button>
          </div>
        )}

        {/* Feature Summary */}
        <div
          style={{
            padding: 12,
            borderRadius: 10,
            background: 'rgba(30, 41, 59, 0.6)',
            border: '1px solid rgba(148,163,184,0.16)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ fontSize: 11.5, fontWeight: 700, color: '#cbd5e1' }}>
            {t('Tính năng mở khóa trong Gauss Board Pro:', 'Included in Gauss Board Pro:')}
          </div>
          {proFeatures.map((feat) => (
            <div key={feat} style={{ display: 'flex', alignItems: 'flex-start', gap: 7, fontSize: 12, color: '#cbd5e1' }}>
              <Check size={14} color="#34d399" style={{ marginTop: 2, flexShrink: 0 }} />
              <span>{feat}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default LicenseModal;
