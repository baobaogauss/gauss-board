import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  LogIn,
  LogOut,
  Mail,
  Monitor,
  ShieldCheck,
  Smartphone,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import {
  changeAccountPassword,
  loginAccount,
  logoutAccount,
  logoutAllDevices,
  registerAccount,
  updateAccountProfile,
  useAccount,
} from '../core/accountStore';
import type { GaussAccountUser } from '../core/types';

export interface AccountModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  locale: 'vi' | 'en';
  variant?: 'dark' | 'light';
  isDesktopPro?: boolean;
  onOpenLicenseModal?: () => void;
  onAuthSuccess?: (user: GaussAccountUser) => void;
  onClose: () => void;
}

export function AccountModal({
  open,
  initialMode = 'login',
  locale,
  variant = 'dark',
  isDesktopPro = false,
  onOpenLicenseModal,
  onAuthSuccess,
  onClose,
}: AccountModalProps) {
  const account = useAccount();
  const t = (vi: string, en: string) => (locale === 'en' ? en : vi);

  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'teacher' | 'student'>('teacher');
  const [school, setSchool] = useState('');

  // Logged-in tabs
  const [profileTab, setProfileTab] = useState<'profile' | 'security'>('profile');
  const [editName, setEditName] = useState('');
  const [editSchool, setEditSchool] = useState('');
  const [editRole, setEditRole] = useState<'teacher' | 'student'>('teacher');
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
      setNotice(null);
      if (account.user) {
        setEditName(account.user.fullName);
        setEditSchool(account.user.school);
        setEditRole(account.user.role);
      }
    }
  }, [open, initialMode, account.user]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isLight = variant === 'light';
  const c = isLight
    ? {
        backdrop: 'rgba(15, 23, 42, 0.72)',
        cardBg: '#ffffff',
        cardBorder: 'rgba(15, 23, 42, 0.14)',
        text: '#0f172a',
        muted: '#475569',
        inputBg: '#f8fafc',
        inputBorder: 'rgba(15, 23, 42, 0.18)',
        surface: '#f1f5f9',
        primary: '#1d4ed8',
        primaryText: '#ffffff',
      }
    : {
        backdrop: 'rgba(2, 6, 23, 0.74)',
        cardBg: '#0f172a',
        cardBorder: 'rgba(148, 163, 184, 0.28)',
        text: '#f8fafc',
        muted: '#94a3b8',
        inputBg: '#0b1120',
        inputBorder: 'rgba(148, 163, 184, 0.32)',
        surface: '#1e293b',
        primary: '#2563eb',
        primaryText: '#ffffff',
      };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !password) {
      setError(t('Vui lòng nhập đầy đủ Email và Mật khẩu.', 'Please enter both Email and Password.'));
      return;
    }

    if (mode === 'register') {
      if (fullName.trim().length < 2) {
        setError(t('Vui lòng nhập Họ và tên (tối thiểu 2 ký tự).', 'Please enter your full name (min 2 chars).'));
        return;
      }
      if (password.length < 8) {
        setError(t('Mật khẩu phải có ít nhất 8 ký tự.', 'Password must be at least 8 characters.'));
        return;
      }
      if (password !== confirmPass) {
        setError(t('Mật khẩu xác nhận không khớp.', 'Passwords do not match.'));
        return;
      }
    }

    setBusy(true);
    try {
      const res =
        mode === 'register'
          ? await registerAccount({
              email: email.trim(),
              password,
              fullName: fullName.trim(),
              role,
              school: school.trim(),
              locale,
            })
          : await loginAccount({
              email: email.trim(),
              password,
            });

      if (res.ok && res.user) {
        setPassword('');
        setConfirmPass('');
        setNotice(
          mode === 'register'
            ? t('Tạo tài khoản thành công! Đã đồng bộ sẵn cho cả Web & App.', 'Account created! Synced for Web & Desktop.')
            : t('Đăng nhập thành công!', 'Signed in successfully!'),
        );
        onAuthSuccess?.(res.user);
      } else {
        setError(res.error ?? t('Đăng nhập thất bại.', 'Authentication failed.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateAccountProfile({
        fullName: editName.trim(),
        school: editSchool.trim(),
        role: editRole,
        locale,
      });
      if (res.ok) {
        setNotice(t('Đã lưu hồ sơ tài khoản.', 'Account profile saved.'));
      } else {
        setError(res.error ?? t('Không thể cập nhật hồ sơ.', 'Failed to update profile.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleChangePass = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (newPass.length < 8) {
      setError(t('Mật khẩu mới phải có ít nhất 8 ký tự.', 'New password must be at least 8 characters.'));
      return;
    }
    setBusy(true);
    try {
      const res = await changeAccountPassword({
        currentPassword: curPass,
        newPassword: newPass,
      });
      if (res.ok) {
        setCurPass('');
        setNewPass('');
        setNotice(
          t(
            'Đã đổi mật khẩu & đăng xuất các thiết bị khác để bảo mật.',
            'Password updated & other devices signed out.',
          ),
        );
      } else {
        setError(res.error ?? t('Không thể đổi mật khẩu.', 'Password update failed.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    minHeight: 42,
    padding: '9px 12px',
    borderRadius: 10,
    border: `1px solid ${c.inputBorder}`,
    background: c.inputBg,
    color: c.text,
    fontSize: 14,
    outline: 'none',
    boxSizing: 'border-box',
  };

  const user = account.user;
  const initials = user
    ? user.fullName
        .split(/\s+/)
        .slice(-2)
        .map((w) => w[0]?.toUpperCase() ?? '')
        .join('') || 'G'
    : 'G';

  return (
    <div
      id="account-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t('Tài khoản Gauss Board', 'Gauss Board Account')}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 140,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom))',
        background: c.backdrop,
        backdropFilter: 'blur(6px)',
        overflowY: 'auto',
      }}
    >
      <div
        id="account-modal-card"
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          width: 'min(468px, 100%)',
          maxHeight: 'calc(100dvh - 28px)',
          overflowY: 'auto',
          borderRadius: 18,
          background: c.cardBg,
          border: `1px solid ${c.cardBorder}`,
          boxShadow: '0 24px 68px rgba(0, 0, 0, 0.42)',
          color: c.text,
          padding: 22,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          margin: 'auto',
        }}
      >
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 11,
                flexShrink: 0,
                background: user
                  ? 'linear-gradient(135deg, #1d4ed8, #047857)'
                  : 'linear-gradient(135deg, #1d4ed8, #2563eb)',
                color: '#ffffff',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 800,
                fontSize: 15,
              }}
            >
              {user ? initials : <User size={20} />}
            </div>
            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 16.5, fontWeight: 800, lineHeight: 1.25 }}>
                {user
                  ? user.fullName
                  : mode === 'register'
                    ? t('Tạo tài khoản Gauss Board', 'Create Gauss Board Account')
                    : t('Đăng nhập Gauss Board', 'Sign in to Gauss Board')}
              </h2>
              <div style={{ fontSize: 12, color: c.muted, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user
                  ? user.email
                  : t(
                      '1 tài khoản dùng chung cho cả Web, Windows & macOS',
                      'One account for Web App, Windows & macOS',
                    )}
              </div>
            </div>
          </div>

          <button
            id="account-modal-close"
            type="button"
            onClick={onClose}
            aria-label={t('Đóng', 'Close')}
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              flexShrink: 0,
              border: `1px solid ${c.cardBorder}`,
              background: c.surface,
              color: c.text,
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </header>

        {error && (
          <div
            id="account-error-banner"
            style={{
              padding: '9px 12px',
              borderRadius: 10,
              background: isLight ? '#fef2f2' : 'rgba(239, 68, 68, 0.16)',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              color: isLight ? '#b91c1c' : '#fecaca',
              fontSize: 12.5,
              lineHeight: 1.45,
            }}
          >
            {error}
          </div>
        )}

        {notice && (
          <div
            id="account-notice-banner"
            style={{
              padding: '9px 12px',
              borderRadius: 10,
              background: isLight ? '#ecfdf5' : 'rgba(16, 185, 129, 0.16)',
              border: '1px solid rgba(16, 185, 129, 0.45)',
              color: isLight ? '#047857' : '#a7f3d0',
              fontSize: 12.5,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Check size={15} style={{ flexShrink: 0 }} />
            <span>{notice}</span>
          </div>
        )}

        {!user ? (
          <>
            <div
              role="tablist"
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 6,
                padding: 4,
                borderRadius: 11,
                background: c.surface,
                border: `1px solid ${c.cardBorder}`,
              }}
            >
              <button
                id="account-tab-login"
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                style={{
                  minHeight: 38,
                  borderRadius: 8,
                  border: 0,
                  background: mode === 'login' ? c.primary : 'transparent',
                  color: mode === 'login' ? c.primaryText : c.muted,
                  fontWeight: 700,
                  fontSize: 13,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <LogIn size={15} />
                {t('Đăng nhập', 'Sign In')}
              </button>
              <button
                id="account-tab-register"
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                style={{
                  minHeight: 38,
                  borderRadius: 8,
                  border: 0,
                  background: mode === 'register' ? c.primary : 'transparent',
                  color: mode === 'register' ? c.primaryText : c.muted,
                  fontWeight: 700,
                  fontSize: 13,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <UserPlus size={15} />
                {t('Đăng ký miễn phí', 'Create Account')}
              </button>
            </div>

            <form onSubmit={(e) => void handleAuthSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              {mode === 'register' && (
                <>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
                    <span>{t('Họ và tên *', 'Full name *')}</span>
                    <input
                      id="account-fullname-input"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.currentTarget.value)}
                      placeholder={t('VD: Thầy Nguyễn Minh Khoa', 'e.g. Dr. Alex Nguyen')}
                      style={inputStyle}
                    />
                  </label>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
                      <span>{t('Vai trò', 'Role')}</span>
                      <select
                        id="account-role-select"
                        value={role}
                        onChange={(e) => setRole(e.currentTarget.value === 'student' ? 'student' : 'teacher')}
                        style={inputStyle}
                      >
                        <option value="teacher">{t('Giáo viên / Gia sư', 'Teacher / Tutor')}</option>
                        <option value="student">{t('Học sinh / Sinh viên', 'Student')}</option>
                      </select>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
                      <span>{t('Trường / Trung tâm', 'School (optional)')}</span>
                      <input
                        id="account-school-input"
                        type="text"
                        value={school}
                        onChange={(e) => setSchool(e.currentTarget.value)}
                        placeholder={t('Tùy chọn', 'Optional')}
                        style={inputStyle}
                      />
                    </label>
                  </div>
                </>
              )}

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
                <span>{t('Email *', 'Email *')}</span>
                <div style={{ position: 'relative' }}>
                  <Mail
                    size={15}
                    style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: c.muted }}
                  />
                  <input
                    id="account-email-input"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.currentTarget.value)}
                    placeholder="giaovien@truonghoc.edu.vn"
                    style={{ ...inputStyle, paddingLeft: 34 }}
                  />
                </div>
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
                <span>{t('Mật khẩu * (tối thiểu 8 ký tự)', 'Password * (min 8 chars)')}</span>
                <div style={{ position: 'relative' }}>
                  <input
                    id="account-password-input"
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.currentTarget.value)}
                    placeholder="••••••••"
                    style={{ ...inputStyle, paddingRight: 40 }}
                  />
                  <button
                    type="button"
                    aria-label={showPass ? t('Ẩn mật khẩu', 'Hide password') : t('Hiện mật khẩu', 'Show password')}
                    onClick={() => setShowPass((v) => !v)}
                    style={{
                      position: 'absolute',
                      right: 6,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      width: 30,
                      height: 30,
                      border: 0,
                      background: 'transparent',
                      color: c.muted,
                      display: 'grid',
                      placeItems: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>

              {mode === 'register' && (
                <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12.5, fontWeight: 600 }}>
                  <span>{t('Xác nhận mật khẩu *', 'Confirm password *')}</span>
                  <input
                    id="account-confirm-password-input"
                    type={showPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmPass}
                    onChange={(e) => setConfirmPass(e.currentTarget.value)}
                    placeholder="••••••••"
                    style={inputStyle}
                  />
                </label>
              )}

              <button
                id="account-submit-btn"
                type="submit"
                disabled={busy}
                style={{
                  marginTop: 4,
                  minHeight: 44,
                  borderRadius: 11,
                  border: 0,
                  background: c.primary,
                  color: c.primaryText,
                  fontWeight: 700,
                  fontSize: 14,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  cursor: busy ? 'wait' : 'pointer',
                  opacity: busy ? 0.7 : 1,
                }}
              >
                {mode === 'register' ? <UserPlus size={16} /> : <LogIn size={16} />}
                {busy
                  ? t('Đang xử lý...', 'Please wait...')
                  : mode === 'register'
                    ? t('Tạo tài khoản ngay', 'Create Free Account')
                    : t('Đăng nhập', 'Sign In')}
              </button>

              <div style={{ fontSize: 11.5, color: c.muted, textAlign: 'center', lineHeight: 1.5 }}>
                {t(
                  'Mật khẩu được băm PBKDF2-SHA256 kèm khóa bảo mật riêng. Bản quyền Offline Lifetime Pro trên máy tính vẫn hoạt động độc lập ngay cả khi không có mạng.',
                  'Passwords are protected with salted PBKDF2-SHA256. Desktop Offline Lifetime Pro licenses remain active even offline.',
                )}
              </div>
            </form>
          </>
        ) : (
          <>
            {/* Status Chips */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 700,
                  background: isLight ? '#eff6ff' : 'rgba(59, 130, 246, 0.2)',
                  color: isLight ? '#1d4ed8' : '#93c5fd',
                }}
              >
                {user.role === 'teacher' ? t('👨‍🏫 Giáo viên', '👨‍🏫 Teacher') : t('🎓 Học sinh', '🎓 Student')}
              </span>
              {(isDesktopPro || user.plan === 'pro') && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                    background: isLight ? '#ecfdf5' : 'rgba(16, 185, 129, 0.2)',
                    color: isLight ? '#047857' : '#6ee7b7',
                  }}
                >
                  <ShieldCheck size={13} />
                  {t('Gauss Board Pro', 'Gauss Board Pro')}
                </span>
              )}
              {account.offline && (
                <span
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                    background: 'rgba(245, 158, 11, 0.2)',
                    color: '#f59e0b',
                  }}
                >
                  {t('Ngoại tuyến (Offline)', 'Offline Mode')}
                </span>
              )}
            </div>

            {/* Profile vs Security Tabs */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 6,
                padding: 4,
                borderRadius: 10,
                background: c.surface,
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setProfileTab('profile');
                  setError(null);
                  setNotice(null);
                }}
                style={{
                  minHeight: 36,
                  borderRadius: 8,
                  border: 0,
                  background: profileTab === 'profile' ? c.primary : 'transparent',
                  color: profileTab === 'profile' ? '#fff' : c.muted,
                  fontWeight: 700,
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                {t('Hồ sơ & Thiết bị', 'Profile & Devices')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setProfileTab('security');
                  setError(null);
                  setNotice(null);
                }}
                style={{
                  minHeight: 36,
                  borderRadius: 8,
                  border: 0,
                  background: profileTab === 'security' ? c.primary : 'transparent',
                  color: profileTab === 'security' ? '#fff' : c.muted,
                  fontWeight: 700,
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                {t('Bảo mật & Mật khẩu', 'Security & Password')}
              </button>
            </div>

            {profileTab === 'profile' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <form onSubmit={(e) => void handleSaveProfile(e)} style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600 }}>
                    <span>{t('Họ và tên', 'Full name')}</span>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.currentTarget.value)}
                      style={inputStyle}
                    />
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600 }}>
                      <span>{t('Vai trò', 'Role')}</span>
                      <select
                        value={editRole}
                        onChange={(e) => setEditRole(e.currentTarget.value === 'student' ? 'student' : 'teacher')}
                        style={inputStyle}
                      >
                        <option value="teacher">{t('Giáo viên', 'Teacher')}</option>
                        <option value="student">{t('Học sinh', 'Student')}</option>
                      </select>
                    </label>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600 }}>
                      <span>{t('Trường / Trung tâm', 'School')}</span>
                      <input
                        type="text"
                        value={editSchool}
                        onChange={(e) => setEditSchool(e.currentTarget.value)}
                        style={inputStyle}
                      />
                    </label>
                  </div>
                  <button
                    id="account-save-profile-btn"
                    type="submit"
                    disabled={busy}
                    style={{
                      minHeight: 40,
                      borderRadius: 10,
                      border: 0,
                      background: c.primary,
                      color: '#fff',
                      fontWeight: 700,
                      fontSize: 13,
                      cursor: 'pointer',
                    }}
                  >
                    {t('Lưu thay đổi hồ sơ', 'Save Profile')}
                  </button>
                </form>

                {account.sessions.length > 0 && (
                  <div
                    style={{
                      padding: 11,
                      borderRadius: 11,
                      background: c.surface,
                      border: `1px solid ${c.cardBorder}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                    }}
                  >
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: c.muted }}>
                      {t('Thiết bị đang đăng nhập', 'Active Devices')} ({account.sessions.length})
                    </div>
                    {account.sessions.slice(0, 4).map((s) => {
                      const Icon =
                        s.platform === 'mobile'
                          ? Smartphone
                          : s.platform === 'macos'
                            ? Laptop
                            : Monitor;
                      return (
                        <div
                          key={s.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            fontSize: 12,
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                            <Icon size={14} color={c.muted} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {s.deviceName || s.platform}
                            </span>
                          </span>
                          {s.isCurrent && (
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: '#10b981', flexShrink: 0 }}>
                              {t('Thiết bị này', 'This device')}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {onOpenLicenseModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenLicenseModal();
                    }}
                    style={{
                      minHeight: 38,
                      borderRadius: 10,
                      border: `1px solid ${c.cardBorder}`,
                      background: c.surface,
                      color: c.text,
                      fontWeight: 600,
                      fontSize: 12.5,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 7,
                      cursor: 'pointer',
                    }}
                  >
                    <Crown size={15} color="#f59e0b" />
                    {t('Quản lý Mã Máy & Bản quyền Offline Pro', 'Manage Machine ID & Offline Pro License')}
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={(e) => void handleChangePass(e)} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600 }}>
                  <span>{t('Mật khẩu hiện tại', 'Current password')}</span>
                  <input
                    type="password"
                    required
                    value={curPass}
                    onChange={(e) => setCurPass(e.currentTarget.value)}
                    style={inputStyle}
                  />
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600 }}>
                  <span>{t('Mật khẩu mới (tối thiểu 8 ký tự)', 'New password (min 8 chars)')}</span>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPass}
                    onChange={(e) => setNewPass(e.currentTarget.value)}
                    style={inputStyle}
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  style={{
                    minHeight: 40,
                    borderRadius: 10,
                    border: 0,
                    background: c.primary,
                    color: '#fff',
                    fontWeight: 700,
                    fontSize: 13,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 7,
                    cursor: 'pointer',
                  }}
                >
                  <KeyRound size={15} />
                  {t('Đổi mật khẩu', 'Update Password')}
                </button>
              </form>
            )}

            {/* Footer Logout Actions */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 6, borderTop: `1px solid ${c.cardBorder}` }}>
              <button
                id="account-logout-btn"
                type="button"
                onClick={() => void logoutAccount()}
                style={{
                  flex: 1,
                  minWidth: 130,
                  minHeight: 40,
                  borderRadius: 10,
                  border: `1px solid ${c.cardBorder}`,
                  background: c.surface,
                  color: c.text,
                  fontWeight: 700,
                  fontSize: 12.5,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <LogOut size={15} />
                {t('Đăng xuất', 'Sign Out')}
              </button>
              <button
                id="account-logout-all-btn"
                type="button"
                onClick={() => void logoutAllDevices()}
                style={{
                  flex: 1,
                  minWidth: 150,
                  minHeight: 40,
                  borderRadius: 10,
                  border: '1px solid rgba(239, 68, 68, 0.42)',
                  background: isLight ? '#fef2f2' : 'rgba(127, 29, 29, 0.35)',
                  color: isLight ? '#b91c1c' : '#fecaca',
                  fontWeight: 700,
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                {t('Đăng xuất mọi thiết bị', 'Sign Out All Devices')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default AccountModal;
