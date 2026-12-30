import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Globe,
  Laptop,
  LogIn,
  Maximize2,
  Monitor,
  Play,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  User,
  X,
} from 'lucide-react';
import {
  detectClientPlatform,
  fetchLiveDownloadsManifest,
  formatBytesCompact,
  GAUSS_BOARD_DOWNLOADS,
  trackPlatformDownload,
  type ClientPlatformId,
  type DownloadsManifest,
} from './downloadConfig';
import { initAccountStore, useAccount } from '../core/accountStore';
import { AccountModal } from '../ui/AccountModal';

type Lang = 'vi' | 'en';

interface LiveDemoItem {
  id: string;
  video: string;
  poster: string;
  labelVi: string;
  labelEn: string;
  tag: string;
}

interface FeatureTab {
  id: string;
  labelVi: string;
  labelEn: string;
  titleVi: string;
  titleEn: string;
  descVi: string;
  descEn: string;
  bulletsVi: string[];
  bulletsEn: string[];
  video?: string;
  image: string;
  altVi: string;
  altEn: string;
}

const MEDIA_V = '?v=20261229b';

const LIVE_WALL_DEMOS: LiveDemoItem[] = [
  {
    id: 'pdf-gaps',
    video: `/landing/demo_pdf_gaps.mp4${MEDIA_V}`,
    poster: `/landing/demo_pdf_gaps_poster.jpg${MEDIA_V}`,
    labelVi: '✂️ PDF Kéo giãn câu & Vở kẻ',
    labelEn: '✂️ PDF Question Stretcher',
    tag: 'LIVE',
  },
  {
    id: 'solid-3d',
    video: `/landing/demo_solid3d.mp4${MEDIA_V}`,
    poster: `/landing/demo_solid3d_poster.jpg${MEDIA_V}`,
    labelVi: '🧊 Khối 3D & Oxyz 360°',
    labelEn: '🧊 3D Solids & Oxyz 360°',
    tag: '60 FPS',
  },
  {
    id: 'ai-tutor',
    video: `/landing/demo_ai_tutor.mp4${MEDIA_V}`,
    poster: `/landing/demo_ai_tutor_poster.jpg${MEDIA_V}`,
    labelVi: '✒️ Trợ giảng AI viết từng dòng',
    labelEn: '✒️ AI Tutor Pen Reveal',
    tag: 'GDPT 2018',
  },
  {
    id: 'graphs-bbt',
    video: `/landing/demo_graphs_bbt.mp4${MEDIA_V}`,
    poster: `/landing/demo_graphs_bbt_poster.jpg${MEDIA_V}`,
    labelVi: '📈 Bảng Biến Thiên & Đồ thị',
    labelEn: '📈 Variation Table & Graph',
    tag: 'KaTeX',
  },
];

const FEATURE_TABS: FeatureTab[] = [
  {
    id: 'pdf-gaps',
    labelVi: 'PDF Đề thi & Kéo giãn câu',
    labelEn: 'Exam PDF & Question Stretcher',
    titleVi: 'Nhập đề PDF Full màn hình & Kéo giãn câu hỏi chừa dòng kẻ vở mờ',
    titleEn: 'Full-Width Exam PDF Import & Non-Destructive Question Stretcher',
    descVi:
      'Chèn file PDF đề thi vào với 1 chạm Full chiều ngang hoặc Chia đôi 50/50 Trái–Phải, tự tách câu hỏi và kéo giãn khoảng trống có dòng kẻ vở mờ ngay dưới từng câu mà không cần cắt dán thủ công.',
    descEn:
      'Import exam PDFs at Full Width or 50/50 Split, auto-detect question boundaries, and stretch ruled notebook spaces directly below each question with zero manual cropping.',
    bulletsVi: [
      '4 bố cục tức thì: Full chiều ngang (1888px), Chia đôi Trái | Phải, Chia đôi Phải | Trái, Vừa khung 16:9.',
      'Kéo giãn không phá hủy, hút dính khe trắng thông minh, chọn nhanh Dòng kẻ ngang mờ / Ô ly / Chấm / Trắng.',
      'Tự động trượt lời giải bên dưới theo đúng cột PDF, giữ nguyên 100% nét viết nửa đối diện, xuất PDF trang dài sắc nét.',
    ],
    bulletsEn: [
      '4 instant layouts: Full Width (1888px), 50/50 Left|Right, 50/50 Right|Left, and 16:9 Center Fit.',
      'Non-destructive stretching with magnetic whitespace snapping and Ruled / Grid / Dots / Blank notebook styles.',
      'Column-scoped stroke shifting keeps opposite-half notes untouched; exports tall continuous searchable PDFs.',
    ],
    video: `/landing/demo_pdf_gaps.mp4${MEDIA_V}`,
    image: `/landing/shot_pdf_gaps.png${MEDIA_V}`,
    altVi: 'Nhập đề thi PDF chia đôi và kéo giãn khoảng trống dòng kẻ vở mờ',
    altEn: 'Split exam PDF import with ruled answer gap',
  },
  {
    id: 'graphs-bbt',
    labelVi: 'Đồ thị Sư phạm 60fps & BBT',
    labelEn: '60fps Graphs & Variation Tables',
    titleVi: 'Đồ thị Sư phạm 60fps đồng bộ Bảng Biến Thiên chuẩn SGK',
    titleEn: '60fps Pedagogical Graphs synced with Textbook Variation Tables',
    descVi:
      'Mọi đồ thị & Bảng biến thiên vẽ trong suốt trực tiếp lên mặt bảng bằng KaTeX sắc nét — giúp học sinh thấy rõ bản chất đạo hàm, cực trị và tích phân.',
    descEn:
      'Transparent graphs and variation tables render directly onto the board with crisp KaTeX — making derivatives, extrema, and integrals crystal clear.',
    bulletsVi: [
      '4 chế độ trực quan 60fps: Dựng điểm hội tụ đường cong, Tiếp tuyến 3 màu f\'(x) đồng bộ BBT, Tích phân Riemann, Biến đổi |f(x)| & f(|x|).',
      'Vạch sáng đồng bộ trực tiếp trên Bảng biến thiên khi điểm M chạy qua cực đại, cực tiểu, điểm uốn.',
      'Hỗ trợ Hệ BPT 2 ẩn (gạch miền loại chuẩn SGK Toán 10), Đồ thị tham số m và Trục số xét dấu.',
    ],
    bulletsEn: [
      '4 live 60fps modes: Point-to-curve convergence, 3-color tangent synced to Variation Table, Riemann Sums, and Graph Transforms.',
      'Handles non-differentiable corners (|x|), horizontal inflections (x³), and divergent integrals accurately.',
      'Includes 2-variable Inequality Systems, animated parameter-m sliders, and Sign Number Lines.',
    ],
    image: `/landing/shot_algebra.png${MEDIA_V}`,
    altVi: 'Đồ thị hàm số và Bảng biến thiên chuẩn SGK trong Gauss Board',
    altEn: 'Pedagogical function graph and variation table in Gauss Board',
  },
  {
    id: 'solid-3d',
    labelVi: 'Hình học 2D & 3D Thiết diện',
    labelEn: '2D GeoGebra & 3D Cross-Sections',
    titleVi: 'Hình học Không gian 3D 360° & 22 Công cụ 2D chuẩn GeoGebra',
    titleEn: '360° 3D Solid Geometry & 22 GeoGebra-Grade 2D Tools',
    descVi:
      'Xoay 10 khối hình SGK Toán 11–12 mượt mà 60fps tự động phân biệt nét đứt/nét liền, cắt thiết diện giải tích 3D, gắn hệ trục Oxyz và 1 chạm Rã khối 3D thành hình 2D.',
    descEn:
      'Orbit 10 textbook 3D solids at 60fps with automatic hidden-edge dashing, analytic 3D cross-sections, Oxyz axes, cutaway mode, and 1-click Explode to 2D.',
    bulletsVi: [
      '22 công cụ 2D động: Smart Snap điểm/giao điểm, Quỹ tích động, Ẩn/Hiện đường phụ giữ nguyên DAG, Thước/Ê-ke/Compa quay 60fps.',
      '3D Sub-Object: Chọn đổi tên từng đỉnh, đổi màu/nét đứt từng cạnh, đặt & trượt điểm trên cạnh theo tỷ lệ.',
      'Nhúng sẵn GeoGebra Classic 2D/3D tùy chọn ngay trong bảng.',
    ],
    bulletsEn: [
      '22 dynamic 2D tools: Smart Snap, animated Locus trails, GeoGebra-style Hide/Show preserving DAG, and interactive Ruler/Set-Square/Compass.',
      '3D Sub-Object editing: rename vertices, style individual edges, slide ratio points, and cut analytic 3D cross-sections.',
      'Built-in optional GeoGebra Classic 2D/3D panel whenever needed.',
    ],
    video: `/landing/demo_solid3d.mp4${MEDIA_V}`,
    image: `/landing/shot_solid3d.png${MEDIA_V}`,
    altVi: 'Hình học không gian 3D cắt thiết diện và gắn trục Oxyz',
    altEn: '3D solid geometry with cross-section and Oxyz axes',
  },
  {
    id: 'casio',
    labelVi: 'Máy tính FX-580 & 880',
    labelEn: 'GAUSS fx-580 & fx-880 Calc',
    titleVi: 'Giả lập 1:1 GAUSS fx-580VN X & fx-880BTG kèm Dải lịch sử phím',
    titleEn: '1:1 GAUSS fx-580VN X & fx-880BTG Scientific Calculators',
    descVi:
      'Màn hình LCD sắc nét đồng bộ thẳng lên TV Học sinh & Video 1080p, hiện rõ chuỗi phím vừa bấm và 1 chạm dán kết quả LaTeX thẳng lên bảng.',
    descEn:
      'Pixel-accurate LCD mirrors straight to Student TV & 1080p video, with live keystroke history strip and 1-click Paste as LaTeX.',
    bulletsVi: [
      'Lõi toán học chính xác không lỗi làm tròn: phân số tối giản, căn thức (√12 + √27 = 5√3), bội π, 13 cấp ưu tiên ClassWiz.',
      'Đủ 6 bộ giải THPT: PT/BPT bậc 2–4 (+ cực trị), Hệ PT 2–4 ẩn, Tích phân, Đạo hàm, SOLVE, TABLE, Số phức, Ma trận, Vectơ Oxyz.',
      'Bật tắt nhanh bằng phím K, kéo thả & phóng to tùy ý trên bảng.',
    ],
    bulletsEn: [
      'Exact symbolic kernel: BigInt rationals, radical simplification, exact π multiples, and ClassWiz 13-level precedence.',
      'Full high-school solvers: Polynomials (with extrema), Linear Systems, Integrals, Derivatives, SOLVE, TABLE, Complex, Matrix, Oxyz Vectors.',
      'Toggle with hotkey K, resize freely, and paste exact results onto the board as LaTeX.',
    ],
    image: `/landing/shot_casio.png${MEDIA_V}`,
    altVi: 'Máy tính khoa học giả lập GAUSS fx-580VN X',
    altEn: 'GAUSS fx-580VN X scientific calculator',
  },
  {
    id: 'ai-tutor',
    labelVi: 'Trợ giảng AI Sư phạm',
    labelEn: 'AI Math Tutor',
    titleVi: 'Trợ giảng AI Khóa Chương trình GDPT 2018 & Bút viết từng dòng',
    titleEn: 'Curriculum-Locked AI Math Tutor with Animated Handwriting Reveal',
    descVi:
      'Dán ảnh hoặc nhập đề bài — hệ thống tự số hóa LaTeX, dựng hình giải tích 10⁻¹⁰, tự kiểm chứng toán học và trình diễn từng bước giải kèm hiệu ứng hình học 60fps.',
    descEn:
      'Paste a photo or type a math problem — get clean KaTeX formatting, 10⁻¹⁰ analytic figure construction, automated math verification, and step-by-step animated solutions.',
    bulletsVi: [
      'Kiến trúc Lai 3 tầng tiết kiệm 80–95% chi phí: Giải Offline 0đ + Cache nội bộ + Gemini/OpenAI/Copy-Paste 0đ.',
      'Khóa chương trình 3 cấp Lớp (6–12) → Chương → Bài (KNTT 2026), tự cảnh báo nếu lời giải dùng kiến thức vượt cấp.',
      '3 cấp độ học sinh (Yếu · Trung bình · Giỏi), 2 kiểu chữ (LaTeX SGK & Chữ viết tay) + 6 hiệu ứng hình học 60fps.',
    ],
    bulletsEn: [
      '3-tier hybrid engine: Free Offline Symbolic Tutor + Local Cache + Gemini / OpenAI / Zero-cost Copy-Paste workflow.',
      'Curriculum compliance checker prevents out-of-grade theorems; 10⁻¹⁰ constraint solver guarantees exact geometric figures.',
      'Switch Weak / Standard / Honors explanations, LaTeX or Handwriting fonts, and 6 synchronized 60fps geometry highlights.',
    ],
    video: `/landing/demo_ai_tutor.mp4${MEDIA_V}`,
    image: `/landing/shot_ai_tutor.png${MEDIA_V}`,
    altVi: 'Trợ giảng AI tự động dựng hình và trình diễn lời giải',
    altEn: 'AI Math Tutor with synchronized geometry and step-by-step solution',
  },
  {
    id: 'themes-ink',
    labelVi: 'Ink Pro 200Hz & 4 Giao diện',
    labelEn: '200Hz Ink Pro & 4 Oil UI Themes',
    titleVi: 'Viết tay mượt như phấn thật & 4 Giao diện 1-Click Oil UI',
    titleEn: '200Hz Calligraphy Ink Pro & 4 One-Click Oil UI Themes',
    descVi:
      'Ink Engine Pro đọc trọn 200Hz+ của bảng vẽ XP-Pen / Wacom, khử móc câu trượt ngòi, bảo vệ góc nhọn không trễ pha và chuyển 4 giao diện chỉ trong 1 cú bấm.',
    descEn:
      'Ink Engine Pro captures full 200Hz+ coalesced stylus events for XP-Pen & Wacom tablets with zero-lag Savitzky-Golay smoothing and 4 studio themes.',
    bulletsVi: [
      '3 ngòi bút 1 chạm (Bút bi · Đều nét · Thanh đậm) + Hold-to-Shape tự nắn đoạn thẳng, đường tròn & nét đứt.',
      '10 nền bảng (Trắng, Bảng đen ô ly, Bảng xanh dịu mắt, Xanh navy, Kem giấy thi...) tự đảo màu mực thông minh.',
      '4 giao diện Oil UI: Classic Slate · Chalk & Slate Atelier · Swiss Drafting · Obsidian Optics.',
    ],
    bulletsEn: [
      '3 pen profiles (Ballpoint · Monoline · Fountain) + Hold-to-Shape straight lines/circles and dashed strokes.',
      '10 board backgrounds with automatic ink contrast inversion, plus infinite 60fps Pan & Zoom (25%–400%).',
      '4 curated Oil UI themes: Classic Slate · Chalk & Slate Atelier · Swiss Drafting · Obsidian Optics.',
    ],
    image: `/landing/shot_atelier.png${MEDIA_V}`,
    altVi: 'Giao diện Chalk & Slate Atelier và Ink Engine Pro',
    altEn: 'Chalk & Slate Atelier theme and Ink Engine Pro',
  },
  {
    id: 'tv-live',
    labelVi: '2 Màn hình TV & Gauss Live',
    labelEn: 'Dual-Screen TV & Gauss Live',
    titleVi: 'Chiếu 2 Màn hình TV Thông minh & Phòng Dạy Online 50–200+ HS',
    titleEn: 'Smart Dual-Screen TV Projector & Online Classroom for 200+ Students',
    descVi:
      'Dạy trực tiếp tại lớp với màn hình TV sạch 100% (F9/F10), hoặc bật Gauss Live sinh link & mã QR để 200+ học sinh vào lớp trên mọi trình duyệt.',
    descEn:
      'Teach in-person with a clean Student TV mirror (F9/F10) or launch Gauss Live with QR join for 200+ remote students in any browser.',
    bulletsVi: [
      'F9 Lá chắn tương tác Học sinh + tùy chọn mở ngăn kéo 2D/3D/FX-580 cho học sinh lên bảng thực hành.',
      'Gauss Live: Bảng Vector 4K siêu nhẹ + Mic/Cam WebRTC LiveKit + Trắc nghiệm THPT 2025 + Điểm danh CSV.',
      'Ghi hình bài giảng 1080p + Webcam AI xóa phông nền 100% offline & Xuất kèm PDF tìm kiếm được (Ctrl+F).',
    ],
    bulletsEn: [
      'F9 Student Interactive Shield with optional Teacher-controlled 2D/3D/FX-580 student math drawer.',
      'Gauss Live: 4K Vector Board sync + LiveKit WebRTC audio/video + Live Quizzes + Grant Pen + CSV Attendance.',
      '1080p Lecture Recorder with offline MediaPipe AI background removal and searchable PDF export.',
    ],
    image: `/landing/shot_student_tv.png${MEDIA_V}`,
    altVi: 'Màn hình TV Học sinh sạch gọn đồng bộ thời gian thực',
    altEn: 'Clean Student TV synchronized board view',
  },
];

export function LandingApp() {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      return localStorage.getItem('gauss_board_web_locale') === 'en' ? 'en' : 'vi';
    } catch {
      return 'vi';
    }
  });
  const account = useAccount();
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalMode, setAccountModalMode] = useState<'login' | 'register'>('login');
  const [detectedOs, setDetectedOs] = useState<ClientPlatformId>('other');
  const [manifest, setManifest] = useState<DownloadsManifest | null>(null);
  const [copiedSha, setCopiedSha] = useState<string | null>(null);

  const [activeTabId, setActiveTabId] = useState<string>(FEATURE_TABS[0].id);
  const [pendingDownload, setPendingDownload] = useState<{
    platform: string;
    fileName: string;
    sha256?: string;
  } | null>(null);
  const [lightbox, setLightbox] = useState<{
    kind: 'video' | 'image';
    src: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    setDetectedOs(detectClientPlatform());
    void initAccountStore();
    void fetchLiveDownloadsManifest().then((m) => {
      if (m) setManifest(m);
    });
  }, []);

  const t = (vi: string, en: string) => (lang === 'en' ? en : vi);

  const handleSetLang = (next: Lang) => {
    setLang(next);
    try {
      localStorage.setItem('gauss_board_web_locale', next);
    } catch {
      // ignore
    }
  };

  const getReleaseInfo = (
    key: 'win-x64-portable' | 'mac-arm64-dmg' | 'mac-x64-dmg' | 'linux-x64-appimage',
  ) => {
    const live = manifest?.platforms?.[key];
    const fallback =
      key === 'win-x64-portable'
        ? GAUSS_BOARD_DOWNLOADS.windows
        : key === 'mac-arm64-dmg'
          ? GAUSS_BOARD_DOWNLOADS.macAppleSilicon
          : key === 'mac-x64-dmg'
            ? GAUSS_BOARD_DOWNLOADS.macIntel
            : GAUSS_BOARD_DOWNLOADS.linux;
    return {
      version: live?.version || manifest?.version || GAUSS_BOARD_DOWNLOADS.version,
      fileName: live?.fileName || fallback.fileName,
      url: live?.url || fallback.url,
      sha256: live?.sha256 || fallback.sha256,
      sizeBytes: live?.sizeBytes || fallback.sizeBytes,
      downloads: live?.downloads ?? 0,
    };
  };

  const winInfo = getReleaseInfo('win-x64-portable');
  const macArmInfo = getReleaseInfo('mac-arm64-dmg');
  const macIntelInfo = getReleaseInfo('mac-x64-dmg');
  const linuxInfo = getReleaseInfo('linux-x64-appimage');

  const handleDownloadClick = (
    platformKey: string,
    url: string,
    platform: string,
    fileName: string,
    sha256?: string,
  ) => {
    if (url && url.trim().length > 0 && url.trim().startsWith('https://')) {
      trackPlatformDownload(platformKey);
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    setPendingDownload({ platform, fileName, sha256 });
  };

  const handleCopySha = async (sha: string) => {
    try {
      await navigator.clipboard.writeText(sha);
      setCopiedSha(sha);
      window.setTimeout(() => setCopiedSha(null), 1800);
    } catch {
      // ignore
    }
  };

  const activeTab =
    FEATURE_TABS.find((item) => item.id === activeTabId) ?? FEATURE_TABS[0];

  const isMobileOs = detectedOs === 'ipad-ios' || detectedOs === 'android';
  const isMacOs = detectedOs === 'macos-arm64' || detectedOs === 'macos-x64';
  const isWinOs = detectedOs === 'windows';
  const userShortName = account.user
    ? account.user.fullName.trim().split(/\s+/).slice(-1)[0] || account.user.fullName
    : '';

  return (
    <div>
      {/* Sticky Navigation */}
      <nav className="gb-nav" aria-label="Main navigation">
        <div className="gb-container gb-nav-inner">
          <a href="#top" className="gb-brand">
            <span className="gb-brand-mark" aria-hidden="true">
              G
            </span>
            <span>Gauss Board</span>
          </a>

          <div className="gb-nav-links">
            <a href="#gallery">{t('Hình ảnh & Video', 'Videos & Gallery')}</a>
            <a href="#features">{t('Chi tiết tính năng', 'Features')}</a>
            <a href="#downloads">{t('Tải Windows / Mac', 'Windows & Mac')}</a>
            <a href="#compare">{t('Web vs Desktop', 'Web vs Desktop')}</a>
            <a href="#faq">FAQ</a>
          </div>

          <div className="gb-nav-actions">
            <div className="gb-lang-toggle" role="group" aria-label="Language">
              <button
                type="button"
                id="landing-lang-vi"
                className={`gb-lang-btn ${lang === 'vi' ? 'active' : ''}`}
                onClick={() => handleSetLang('vi')}
              >
                VI
              </button>
              <button
                type="button"
                id="landing-lang-en"
                className={`gb-lang-btn ${lang === 'en' ? 'active' : ''}`}
                onClick={() => handleSetLang('en')}
              >
                EN
              </button>
            </div>

            <button
              id="nav-account-btn"
              type="button"
              className="gb-btn gb-btn-secondary gb-nav-account-btn"
              onClick={() => {
                setAccountModalMode(account.user ? 'login' : 'login');
                setAccountModalOpen(true);
              }}
            >
              {account.user ? <User size={15} /> : <LogIn size={15} />}
              <span className="gb-nav-account-label">
                {account.user ? userShortName : t('Đăng nhập', 'Sign In')}
              </span>
            </button>

            <a
              id="nav-open-app-btn"
              href={GAUSS_BOARD_DOWNLOADS.webAppUrl}
              className="gb-btn gb-btn-primary"
            >
              <span className="gb-nav-launch-full">{t('Mở Bảng Ngay', 'Launch App')}</span>
              <span className="gb-nav-launch-short">{t('Mở Bảng', 'Open')}</span>
              <ArrowRight size={15} />
            </a>
          </div>
        </div>
      </nav>

      {/* Hero: Direction 03 Split Live 2x2 Video Wall on Direction 02 Swiss Paper Palette */}
      <header id="top" className="gb-hero">
        <div className="gb-container gb-hero-grid">
          <div>
            <div className="gb-kicker">
              <Sparkles size={13} />
              <span>
                {t(
                  `v${GAUSS_BOARD_DOWNLOADS.version} · WEB · WINDOWS · MACOS`,
                  `v${GAUSS_BOARD_DOWNLOADS.version} · WEB · WINDOWS · MACOS`,
                )}
              </span>
            </div>

            <h1>
              {t('Bảng Dạy Toán ', 'Interactive Math Studio — ')}
              <em>{t('Chạy Thật Ngay Trước Mắt', 'Watch Every Tool Live')}</em>
            </h1>

            <p className="gb-hero-sub">
              {t(
                '4 video bên cạnh được quay trực tiếp 100% từ Gauss Board: kéo giãn câu hỏi PDF chừa dòng kẻ vở mờ, xoay khối 3D Oxyz 60fps, ngòi bút AI viết từng dòng giải toán và Bảng biến thiên + Đồ thị trong suốt chuẩn SGK.',
                'All 4 looping videos on the right are captured directly from Gauss Board: non-destructive PDF question stretching with notebook rules, 60fps 3D Oxyz orbit, AI handwriting reveal, and textbook variation tables.',
              )}
            </p>

            <div className="gb-hero-actions">
              <a
                id="hero-launch-web-btn"
                href={GAUSS_BOARD_DOWNLOADS.webAppUrl}
                className="gb-btn gb-btn-primary gb-btn-lg"
                style={{ width: '100%' }}
              >
                <Globe size={18} />
                <span>{t('Mở Gauss Board Web Miễn Phí (/app)', 'Open Gauss Board Web Free (/app)')}</span>
                <ArrowRight size={17} />
              </a>

              <div className="gb-os-quick-row">
                <a href="#downloads" className="gb-btn gb-btn-secondary">
                  <Monitor size={16} />
                  <span>{t('Tải Windows (.exe)', 'Windows (.exe)')}</span>
                </a>
                <a href="#downloads" className="gb-btn gb-btn-secondary">
                  <Laptop size={16} />
                  <span>{t('Tải macOS (.dmg)', 'macOS (.dmg)')}</span>
                </a>
              </div>
            </div>

            <div className="gb-hero-meta">
              <span>
                <Check size={14} color="#047857" />
                {t('Mở ngay hoặc đăng ký tài khoản đồng bộ Web & App', 'Instant access or sync Web & Desktop account')}
              </span>
              <span>
                <Check size={14} color="#047857" />
                {t('Tối ưu XP-Pen, Wacom, iPad & Điện thoại', 'XP-Pen, Wacom, iPad & Phone ready')}
              </span>
              <span>
                <Check size={14} color="#047857" />
                {t('Đề PDF xử lý 100% tại máy', 'PDFs stay 100% local')}
              </span>
            </div>

            <div className="gb-hero-account-bar">
              {account.user ? (
                <button
                  type="button"
                  id="hero-account-manage-btn"
                  className="gb-link-inline"
                  onClick={() => setAccountModalOpen(true)}
                >
                  <ShieldCheck size={15} color="#047857" />
                  <span>
                    {t(
                      `Đang đăng nhập: ${account.user.fullName} (${account.user.email}) · Quản lý tài khoản`,
                      `Signed in as ${account.user.fullName} (${account.user.email}) · Manage account`,
                    )}
                  </span>
                </button>
              ) : (
                <div className="gb-hero-auth-inline">
                  <span>{t('Đồng bộ hồ sơ giữa Web, Windows & macOS:', 'Sync profile across Web, Windows & macOS:')}</span>
                  <button
                    type="button"
                    id="hero-register-btn"
                    className="gb-link-inline"
                    onClick={() => {
                      setAccountModalMode('register');
                      setAccountModalOpen(true);
                    }}
                  >
                    {t('Tạo tài khoản miễn phí', 'Create free account')}
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    id="hero-login-btn"
                    className="gb-link-inline"
                    onClick={() => {
                      setAccountModalMode('login');
                      setAccountModalOpen(true);
                    }}
                  >
                    {t('Đăng nhập', 'Sign in')}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 2x2 LIVE LOOPING VIDEO WALL */}
          <div className="gb-live-wall">
            {LIVE_WALL_DEMOS.map((item) => (
              <div
                key={item.id}
                className="gb-wall-card"
                role="button"
                tabIndex={0}
                title={t('Bấm để xem phóng to', 'Click to expand')}
                onClick={() =>
                  setLightbox({
                    kind: 'video',
                    src: item.video,
                    title: lang === 'en' ? item.labelEn : item.labelVi,
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setLightbox({
                      kind: 'video',
                      src: item.video,
                      title: lang === 'en' ? item.labelEn : item.labelVi,
                    });
                  }
                }}
              >
                <video
                  autoPlay
                  muted
                  loop
                  playsInline
                  poster={item.poster}
                >
                  <source src={item.video} type="video/mp4" />
                </video>
                <div className="gb-wall-caption">
                  <span>{lang === 'en' ? item.labelEn : item.labelVi}</span>
                  <span className="gb-live-pill">{item.tag}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </header>

      {/* Stats Strip */}
      <section className="gb-stats-strip" aria-label="Highlights">
        <div className="gb-container gb-stats-grid">
          <div className="gb-stat-item">
            <div className="gb-stat-val">200Hz+</div>
            <div className="gb-stat-lbl">{t('Ink Engine Pro không trễ pha', 'Zero-lag Ink Engine Pro')}</div>
          </div>
          <div className="gb-stat-item">
            <div className="gb-stat-val">2D · 3D · 60fps</div>
            <div className="gb-stat-lbl">{t('GeoGebra 2D & 10 khối 3D SGK', '22 2D Tools & 10 3D Solids')}</div>
          </div>
          <div className="gb-stat-item">
            <div className="gb-stat-val">fx-580 / 880</div>
            <div className="gb-stat-lbl">{t('Giả lập máy tính chuẩn 1:1', 'Exact 1:1 Scientific Calc')}</div>
          </div>
          <div className="gb-stat-item">
            <div className="gb-stat-val">PDF + Vở kẻ</div>
            <div className="gb-stat-lbl">{t('Kéo giãn câu hỏi 1 chạm', '1-Click Question Stretcher')}</div>
          </div>
          <div className="gb-stat-item">
            <div className="gb-stat-val">200+ HS</div>
            <div className="gb-stat-lbl">{t('Gauss Live Vector 4K + LiveKit', 'Gauss Live 4K Classroom')}</div>
          </div>
        </div>
      </section>

      {/* Visual Real-App Screenshot & Video Bento Gallery */}
      <section id="gallery" className="gb-section">
        <div className="gb-container">
          <div className="gb-section-head">
            <div className="gb-section-eyebrow">{t('HÌNH ẢNH THỰC TẾ TRONG LỚP HỌC', 'REAL CLASSROOM VISUALS')}</div>
            <h2>
              {t(
                'Nhìn tận mắt toàn bộ công cụ Toán học trên Gauss Board',
                'See every Math teaching module in real screenshots',
              )}
            </h2>
            <p>
              {t(
                'Bấm vào bất kỳ hình ảnh nào bên dưới để phóng to toàn màn hình.',
                'Click any screenshot below to inspect it full-screen.',
              )}
            </p>
          </div>

          <div className="gb-gallery-grid">
            {[
              {
                span: 'span-6',
                src: `/landing/shot_pdf_gaps.png${MEDIA_V}`,
                viTitle: 'Nhập PDF Chia đôi 50/50 & Kéo giãn câu chừa dòng kẻ vở mờ',
                enTitle: '50/50 Split Exam PDF & Ruled Notebook Question Stretcher',
                viDesc: 'Chèn đề A4 tự mở Full chiều ngang hoặc Chia đôi Trái–Phải, kéo mở khung vở kẻ ngang mờ ngay dưới câu hỏi, viết giải mượt mà và xuất PDF trang dài.',
                enDesc: 'Import A4 exams at Full Width or 50/50 Split, stretch faint notebook lines under any question, and export tall searchable PDFs.',
              },
              {
                span: 'span-6',
                src: `/landing/shot_algebra.png${MEDIA_V}`,
                viTitle: 'Bộ Đồ thị Sư phạm 60fps & Bảng Biến Thiên trong suốt',
                enTitle: '60fps Pedagogical Graphs & Transparent Variation Tables',
                viDesc: 'Dựng điểm hội tụ, tiếp tuyến 3 màu f\'(x) đồng bộ vạch sáng BBT, Tích phân Riemann, Hệ BPT 2 ẩn và Biến đổi đồ thị động.',
                enDesc: 'Point-to-curve convergence, 3-color tangent synced with Variation Tables, Riemann Sums, 2D Inequalities & live transforms.',
              },
              {
                span: 'span-4',
                src: `/landing/shot_casio.png${MEDIA_V}`,
                viTitle: 'Máy tính giả lập 1:1 GAUSS fx-580VN X & 880BTG',
                enTitle: '1:1 GAUSS fx-580VN X & fx-880BTG Calculator',
                viDesc: 'Lõi toán chính xác phân số/căn thức/π, hiện lịch sử phím bấm, đồng bộ TV & dán kết quả LaTeX.',
                enDesc: 'Exact symbolic kernel, live keystroke history strip, Student TV mirror & 1-click LaTeX paste.',
              },
              {
                span: 'span-4',
                src: `/landing/shot_solid3d.png${MEDIA_V}`,
                viTitle: 'Hình học 3D 360° · Thiết diện · Trục Oxyz · Rã 2D',
                enTitle: '360° 3D Geometry · Cross-Sections · Oxyz · Explode 2D',
                viDesc: '10 khối SGK 11–12 xoay mượt tự động nét đứt/liền, 22 công cụ 2D chuẩn GeoGebra & Thước/Compa.',
                enDesc: '10 textbook 3D solids with automatic hidden-edge dashing, 22 GeoGebra-grade 2D tools & instruments.',
              },
              {
                span: 'span-4',
                src: `/landing/shot_ai_tutor.png${MEDIA_V}`,
                viTitle: 'Trợ giảng AI Khóa chương trình GDPT 2018',
                enTitle: 'Curriculum-Locked AI Math Tutor',
                viDesc: 'Dựng hình giải tích 10⁻¹⁰, tự kiểm chứng toán học, 3 cấp độ học sinh & ngòi bút viết từng dòng.',
                enDesc: '10⁻¹⁰ analytic geometry solver, automated math verifier, 3 student tiers & handwriting reveal.',
              },
              {
                span: 'span-6',
                src: `/landing/shot_atelier.png${MEDIA_V}`,
                viTitle: 'Ink Engine Pro 200Hz & 4 Giao diện Oil UI 1-Click',
                enTitle: '200Hz Ink Engine Pro & 4 One-Click Oil UI Themes',
                viDesc: 'Tối ưu bảng vẽ XP-Pen/Wacom không trễ pha, 10 nền bảng tự đảo mực (Trắng, Bảng xanh, Bảng đen, Kem giấy thi...) và 4 giao diện chuyên nghiệp.',
                enDesc: 'Zero-lag stylus engine for XP-Pen/Wacom, 10 adaptive board backgrounds & 4 one-click studio themes.',
              },
              {
                span: 'span-6',
                src: `/landing/shot_student_tv.png${MEDIA_V}`,
                viTitle: 'Chiếu 2 Màn hình TV Sạch (F9/F10) & Gauss Live 200+ HS',
                enTitle: 'Clean Dual-Screen Student TV & Gauss Live 200+ Students',
                viDesc: 'Màn hình TV học sinh sạch 100% không thanh công cụ, Lá chắn tương tác F9, Ghi hình 1080p + Webcam AI xóa phông & Phòng học Online Vector 4K.',
                enDesc: '100% clean Student TV mirror, F9 interactive shield, 1080p AI-cutout recording & 4K Online Classroom.',
              },
            ].map((shot, idx) => (
              <div
                key={idx}
                className={`gb-shot-card ${shot.span}`}
                role="button"
                tabIndex={0}
                onClick={() =>
                  setLightbox({
                    kind: 'image',
                    src: shot.src,
                    title: lang === 'en' ? shot.enTitle : shot.viTitle,
                  })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setLightbox({
                      kind: 'image',
                      src: shot.src,
                      title: lang === 'en' ? shot.enTitle : shot.viTitle,
                    });
                  }
                }}
              >
                <div className="gb-shot-frame">
                  <img
                    src={shot.src}
                    alt={lang === 'en' ? shot.enTitle : shot.viTitle}
                    loading="lazy"
                  />
                </div>
                <div className="gb-shot-body">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <h3>{lang === 'en' ? shot.enTitle : shot.viTitle}</h3>
                    <Maximize2 size={14} color="#64748b" style={{ flexShrink: 0 }} />
                  </div>
                  <p>{lang === 'en' ? shot.enDesc : shot.viDesc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Interactive Detailed Feature Tabs */}
      <section id="features" className="gb-section" style={{ paddingTop: 12 }}>
        <div className="gb-container">
          <div className="gb-section-head">
            <div className="gb-section-eyebrow">{t('CHI TIẾT TỪNG PHÂN HỆ', 'MODULE DEEP DIVE')}</div>
            <h2>{t('Khám phá sâu 7 phân hệ cốt lõi', 'Explore all 7 core teaching modules')}</h2>
          </div>

          <div className="gb-feature-tabs" role="tablist">
            {FEATURE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`feature-tab-${tab.id}`}
                aria-selected={activeTab.id === tab.id}
                className={`gb-tab-btn ${activeTab.id === tab.id ? 'active' : ''}`}
                onClick={() => setActiveTabId(tab.id)}
              >
                {lang === 'en' ? tab.labelEn : tab.labelVi}
              </button>
            ))}
          </div>

          <div className="gb-spotlight-card" role="tabpanel">
            <div className="gb-spotlight-info">
              <h3>{lang === 'en' ? activeTab.titleEn : activeTab.titleVi}</h3>
              <p>{lang === 'en' ? activeTab.descEn : activeTab.descVi}</p>
              <ul className="gb-check-list">
                {(lang === 'en' ? activeTab.bulletsEn : activeTab.bulletsVi).map((b, i) => (
                  <li key={i}>
                    <CheckCircle2 size={16} color="#047857" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
              <a href={GAUSS_BOARD_DOWNLOADS.webAppUrl} className="gb-btn gb-btn-primary">
                <span>{t('Mở bảng trải nghiệm ngay', 'Try live on the board')}</span>
                <ArrowRight size={15} />
              </a>
            </div>

            <div className="gb-spotlight-media">
              {activeTab.video ? (
                <video
                  key={activeTab.video}
                  autoPlay
                  muted
                  loop
                  playsInline
                  poster={activeTab.image}
                >
                  <source src={activeTab.video} type="video/mp4" />
                </video>
              ) : (
                <img
                  src={activeTab.image}
                  alt={lang === 'en' ? activeTab.altEn : activeTab.altVi}
                  loading="lazy"
                />
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Full 65s Cinematic Promo Video Box */}
      <section className="gb-section" style={{ paddingTop: 12 }}>
        <div className="gb-container">
          <div className="gb-promo-box">
            <div>
              <div className="gb-section-eyebrow">{t('VIDEO GIỚI THIỆU TỔNG QUAN', 'FULL 65s PRODUCT TOUR')}</div>
              <h2 style={{ margin: '0 0 12px', fontSize: 28, lineHeight: 1.2 }}>
                {t('65 giây xem trọn sức mạnh Gauss Board', '65 seconds of Gauss Board in action')}
              </h2>
              <p style={{ margin: '0 0 20px', fontSize: 14.5, lineHeight: 1.65, color: '#475569' }}>
                {t(
                  'Video tổng hợp toàn bộ quy trình 1 tiết dạy Toán thực tế: viết tay, vẽ 2D/3D, đồ thị, bấm máy FX-580, chiếu TV 2 màn hình và phòng học trực tuyến.',
                  'Watch a complete real Math lesson workflow: handwriting, 2D/3D geometry, graphs, FX-580 calculator, dual-screen TV, and online teaching.',
                )}
              </p>
              <a href={GAUSS_BOARD_DOWNLOADS.webAppUrl} className="gb-btn gb-btn-ink">
                <Play size={15} />
                <span>{t('Mở bảng thực hành ngay', 'Launch Board Now')}</span>
              </a>
            </div>
            <div className="gb-promo-video">
              <video controls preload="none" poster="/landing/promo-poster.jpg?v=20261229v2" playsInline>
                <source src="/landing/promo-vi-web.mp4?v=20261229v2" type="video/mp4" />
              </video>
            </div>
          </div>
        </div>
      </section>

      {/* Multi-Platform Download Section (Web + Windows + macOS) */}
      <section id="downloads" className="gb-section" style={{ paddingTop: 12 }}>
        <div className="gb-container">
          <div className="gb-section-head">
            <div className="gb-section-eyebrow">{t('ĐA NỀN TẢNG MỌI HỆ ĐIỀU HÀNH', 'CROSS-PLATFORM DOWNLOADS')}</div>
            <h2>
              {t(
                'Sử dụng trên Windows, macOS và mọi trình duyệt',
                'Available on Windows, macOS, and every modern browser',
              )}
            </h2>
            <p>
              {t(
                'Dùng ngay trên trình duyệt không cần cài đặt, hoặc tải bản Desktop Offline tối ưu cho lớp học chuyên sâu.',
                'Launch the Web App instantly for free, or download the native Desktop app for offline teaching.',
              )}
            </p>
          </div>

          <div className="gb-download-grid">
            <div className={`gb-dl-card ${isMobileOs || (!isWinOs && !isMacOs) ? 'featured' : ''}`}>
              <div className="gb-dl-os">
                {isMobileOs ? <Smartphone size={28} color="#1d4ed8" /> : <Globe size={28} color="#1d4ed8" />}
                <span className="gb-dl-badge">
                  {isMobileOs
                    ? t('Đề xuất cho thiết bị của bạn', 'Recommended for your device')
                    : t('Chạy ngay · Mọi HĐH', 'Instant · Any OS')}
                </span>
              </div>
              <h3>Gauss Board Web &amp; PWA</h3>
              <p>
                {t(
                  'Chạy mượt trên Chrome, Edge, Safari, iPadOS, iOS, Android & Chromebook. Đầy đủ PDF Kéo giãn câu, 2D/3D, Đồ thị 60fps, FX-580/880, Lưu/Mở .gboard & cài lên màn hình chính (PWA).',
                  'Runs smoothly on Chrome, Edge, Safari, iPadOS, iOS, Android & Chromebook. Full Exam PDF Stretcher, 2D/3D, 60fps Graphs, FX-580/880, .gboard files & Add to Home Screen PWA.',
                )}
              </p>
              <div className="gb-dl-actions">
                <a
                  id="dl-open-web-btn"
                  href={GAUSS_BOARD_DOWNLOADS.webAppUrl}
                  className="gb-btn gb-btn-primary"
                >
                  <Globe size={16} />
                  <span>{t('Mở Bảng Web Ngay (/app)', 'Launch Web App (/app)')}</span>
                </a>
                <button
                  type="button"
                  id="dl-account-cta-btn"
                  className="gb-btn gb-btn-secondary"
                  onClick={() => {
                    setAccountModalMode(account.user ? 'login' : 'register');
                    setAccountModalOpen(true);
                  }}
                >
                  <User size={15} />
                  <span>
                    {account.user
                      ? t('Quản lý Tài khoản', 'Manage Account')
                      : t('Đăng ký Tài khoản Đồng bộ', 'Create Sync Account')}
                  </span>
                </button>
              </div>
            </div>

            <div className={`gb-dl-card ${isWinOs ? 'featured' : ''}`}>
              <div className="gb-dl-os">
                <Monitor size={28} color="#047857" />
                <span className="gb-dl-badge">
                  {isWinOs
                    ? t('Đề xuất cho Windows của bạn', 'Recommended for your PC')
                    : `Windows 10 / 11 · v${winInfo.version}`}
                </span>
              </div>
              <h3>{t('Bản Cài Đặt Windows', 'Gauss Board for Windows')}</h3>
              <p>
                {t(
                  `${formatBytesCompact(winInfo.sizeBytes) || '~104 MB'} · Chạy ngay không cần cài đặt. Ghi hình 1080p ghi thẳng đĩa, 2 màn hình TV F9/F10 native mixed-DPI, VieNeu TTS offline & Bản quyền Pro.`,
                  `${formatBytesCompact(winInfo.sizeBytes) || '~104 MB'} · Portable zero-install. 1080p disk-streaming recorder, native mixed-DPI dual-screen TV F9/F10, offline VieNeu TTS & Pro license.`,
                )}
              </p>
              {winInfo.sha256 && (
                <div className="gb-sha-row">
                  <code>SHA-256: {winInfo.sha256.slice(0, 16)}…</code>
                  <button
                    type="button"
                    className="gb-sha-copy"
                    onClick={() => void handleCopySha(winInfo.sha256)}
                  >
                    {copiedSha === winInfo.sha256 ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedSha === winInfo.sha256 ? t('Đã copy', 'Copied') : 'Copy'}</span>
                  </button>
                </div>
              )}
              <div className="gb-dl-actions">
                <button
                  type="button"
                  id="dl-windows-btn"
                  className="gb-btn gb-btn-emerald"
                  onClick={() =>
                    handleDownloadClick(
                      'win-x64-portable',
                      winInfo.url,
                      'Windows 10 / 11 (64-bit Portable .exe)',
                      winInfo.fileName,
                      winInfo.sha256,
                    )
                  }
                >
                  <Download size={16} />
                  <span>
                    {winInfo.url
                      ? t(`Tải cho Windows (.exe · v${winInfo.version})`, `Download Windows (.exe · v${winInfo.version})`)
                      : t('Tải cho Windows (.exe)', 'Download for Windows (.exe)')}
                  </span>
                </button>
              </div>
            </div>

            <div className={`gb-dl-card ${isMacOs ? 'featured' : ''}`}>
              <div className="gb-dl-os">
                <Laptop size={28} color="#0f172a" />
                <span className="gb-dl-badge">
                  {isMacOs
                    ? t('Đề xuất cho máy Mac của bạn', 'Recommended for your Mac')
                    : `macOS 12+ · v${macArmInfo.version}`}
                </span>
              </div>
              <h3>{t('Bản Cài Đặt macOS & Linux', 'Gauss Board for macOS & Linux')}</h3>
              <p>
                {t(
                  'Bản native riêng cho Apple Silicon (M1–M4) và Intel (x64) với Retina HiDPI, menu Cmd+C/V chuẩn Mac, bảng vẽ XP-Pen/Wacom và trình chiếu AirPlay / HDMI.',
                  'Native Apple Silicon (M1–M4) and Intel (x64) DMG builds with Retina HiDPI, native macOS Cmd shortcuts, XP-Pen/Wacom support & AirPlay/HDMI projection.',
                )}
              </p>
              <div className="gb-dl-actions">
                <button
                  type="button"
                  id="dl-mac-arm-btn"
                  className="gb-btn gb-btn-ink"
                  onClick={() =>
                    handleDownloadClick(
                      'mac-arm64-dmg',
                      macArmInfo.url,
                      'macOS Apple Silicon (M1–M4 .dmg)',
                      macArmInfo.fileName,
                      macArmInfo.sha256,
                    )
                  }
                >
                  <Download size={16} />
                  <span>{t('Tải macOS Apple Silicon (M1–M4 .dmg)', 'Download macOS Apple Silicon (.dmg)')}</span>
                </button>
                <button
                  type="button"
                  id="dl-mac-intel-btn"
                  className="gb-btn gb-btn-secondary"
                  onClick={() =>
                    handleDownloadClick(
                      'mac-x64-dmg',
                      macIntelInfo.url,
                      'macOS Intel (x64 .dmg)',
                      macIntelInfo.fileName,
                      macIntelInfo.sha256,
                    )
                  }
                >
                  <Download size={16} />
                  <span>{t('Tải macOS Intel (x64 .dmg)', 'Download macOS Intel (.dmg)')}</span>
                </button>
                <button
                  type="button"
                  id="dl-linux-btn"
                  className="gb-btn gb-btn-secondary"
                  onClick={() =>
                    handleDownloadClick(
                      'linux-x64-appimage',
                      linuxInfo.url,
                      'Linux (x86_64 AppImage)',
                      linuxInfo.fileName,
                      linuxInfo.sha256,
                    )
                  }
                >
                  <Terminal size={15} />
                  <span>{t('Tải Linux (.AppImage)', 'Download Linux (.AppImage)')}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="gb-os-compat-note">
            <ShieldCheck size={16} color="#047857" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>{t('Hướng dẫn tương thích nhanh theo hệ điều hành: ', 'Quick OS Compatibility Notes: ')}</strong>
              {t(
                'Windows: nếu SmartScreen hiện cảnh báo lần đầu, đối chiếu mã SHA-256 ở trên rồi chọn "More info → Run anyway". macOS: kéo Gauss Board vào Applications (lần đầu chuột phải → Open nếu chưa notarized). iPad / Điện thoại: mở ngay /app và chọn Chia sẻ → Thêm vào Màn hình chính để chạy toàn màn hình như App.',
                'Windows: verify the SHA-256 above if SmartScreen prompts, then choose More info → Run anyway. macOS: drag Gauss Board to Applications (Control-click → Open on first launch). iPad / Phone: open /app and use Share → Add to Home Screen for full-screen PWA mode.',
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Comparison Table */}
      <section id="compare" className="gb-section" style={{ paddingTop: 12 }}>
        <div className="gb-container">
          <div className="gb-section-head">
            <div className="gb-section-eyebrow">{t('SO SÁNH PHIÊN BẢN', 'COMPARE EDITIONS')}</div>
            <h2>{t('Web App Miễn Phí vs Desktop Pro Offline', 'Free Web App vs Offline Desktop Pro')}</h2>
          </div>

          <div className="gb-compare-wrap">
            <table className="gb-compare-table">
              <thead>
                <tr>
                  <th>{t('Tính năng', 'Feature')}</th>
                  <th>{t('Web App (/app)', 'Web App (/app)')}</th>
                  <th>{t('Desktop Windows / macOS', 'Desktop Windows / macOS')}</th>
                </tr>
              </thead>
              <tbody>
                {[
                  [
                    t('Ink Engine Pro 200Hz, 10 nền bảng & 4 giao diện Oil UI', '200Hz Ink Engine Pro, 10 backgrounds & 4 Oil UI themes'),
                    t('Đầy đủ', 'Full'),
                    t('Đầy đủ + Offline 100%', 'Full + 100% Offline'),
                  ],
                  [
                    t('Nhập PDF Full-Width / Chia đôi 50-50 & Kéo giãn câu hỏi', 'Full-Width / 50-50 Exam PDF & Question Stretcher'),
                    t('Đầy đủ (xử lý tại máy)', 'Full (100% local)'),
                    t('Đầy đủ (xử lý tại máy)', 'Full (100% local)'),
                  ],
                  [
                    t('Đồ thị Sư phạm 60fps, BBT, 2D GeoGebra, 3D & FX-580/880', '60fps Graphs, BBT, 2D/3D Geometry & FX-580/880'),
                    t('Đầy đủ', 'Full'),
                    t('Đầy đủ', 'Full'),
                  ],
                  [
                    t('Chiếu 2 Màn hình TV / Máy chiếu', 'Dual-Screen TV / Projector'),
                    t('Tab phụ đồng bộ thời gian thực', 'Synced secondary browser tab'),
                    t('Cửa sổ Native toàn màn hình + F9/F10', 'Native fullscreen window + F9/F10'),
                  ],
                  [
                    t('Ghi hình Bài giảng 1080p & Webcam AI xóa phông', '1080p Recording & AI Webcam Cutout'),
                    t('Ghi & tải xuống qua trình duyệt', 'Browser MediaRecorder download'),
                    t('Disk Streaming 0 RAM + Crash Recovery', 'Zero-RAM Disk Streaming + Recovery'),
                  ],
                  [
                    t('Giọng đọc AI VieNeu TTS & Phòng LAN 0 đồng', 'Offline VieNeu TTS & Zero-cost LAN Live'),
                    t('Web Speech + Gauss Live VPS', 'Web Speech + Gauss Live VPS'),
                    t('VieNeu TTS Offline + LAN Server tích hợp', 'Offline VieNeu TTS + Built-in LAN Server'),
                  ],
                ].map(([feat, webVal, deskVal], idx) => (
                  <tr key={idx}>
                    <td>
                      <strong style={{ color: '#0f172a' }}>{feat}</strong>
                    </td>
                    <td>{webVal}</td>
                    <td style={{ color: '#047857', fontWeight: 700 }}>{deskVal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="gb-section" style={{ paddingTop: 12 }}>
        <div className="gb-container">
          <div className="gb-section-head">
            <div className="gb-section-eyebrow">FAQ</div>
            <h2>{t('Câu hỏi thường gặp', 'Frequently Asked Questions')}</h2>
          </div>

          <div className="gb-faq-grid">
            {[
              {
                qVi: 'File PDF đề thi nhập lên Web App có bị tải lên máy chủ không?',
                qEn: 'Are my exam PDFs uploaded to any server in the Web App?',
                aVi: 'Tuyệt đối không. Toàn bộ quá trình đọc PDF, tự tách câu hỏi, kéo giãn ô vở và xuất PDF đều chạy 100% cục bộ ngay trên trình duyệt máy của bạn.',
                aEn: 'Never. PDF parsing, question detection, answer-space stretching, and PDF export run 100% locally inside your browser.',
              },
              {
                qVi: 'Bảng vẽ XP-Pen, Wacom hay bút Apple Pencil có dùng mượt trên Web không?',
                qEn: 'Do XP-Pen, Wacom, and Apple Pencil work smoothly on the Web App?',
                aVi: 'Có! Gauss Board Web sử dụng Pointer Events 200Hz+ (getCoalescedEvents) và bộ lọc làm đẹp chữ Ink Engine Pro giống hệt bản Desktop.',
                aEn: 'Yes! Gauss Board Web uses 200Hz+ Pointer Events (getCoalescedEvents) and the exact same Ink Engine Pro smoothing pipeline.',
              },
              {
                qVi: 'Tệp bài giảng .gboard lưu từ Web có mở được trên Windows/Mac không?',
                qEn: 'Are .gboard files saved on Web compatible with Windows/macOS Desktop?',
                aVi: 'Tương thích 100% hai chiều. Tệp .gboard nén Gzip chuẩn thống nhất giúp bạn soạn trên Mac/Web và mang lên lớp dạy bằng máy Windows dễ dàng.',
                aEn: '100% two-way compatible. Both Web and Desktop read and write the exact same Gzip-compressed .gboard format.',
              },
              {
                qVi: 'Làm sao cài Gauss Board lên màn hình chính trên macOS hoặc iPad?',
                qEn: 'How do I install Gauss Board to my Dock on macOS or iPad?',
                aVi: 'Trên Safari (macOS/iPad) chọn Chia sẻ → Thêm vào Dock / Màn hình chính; trên Chrome/Edge bấm biểu tượng Cài đặt ứng dụng ngay trên thanh địa chỉ.',
                aEn: 'In Safari (macOS/iPad), click Share → Add to Dock / Home Screen; in Chrome/Edge, click the Install App icon in the address bar.',
              },
            ].map((item, idx) => (
              <div key={idx} className="gb-faq-item">
                <h4>{lang === 'en' ? item.qEn : item.qVi}</h4>
                <p>{lang === 'en' ? item.aEn : item.aVi}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="gb-footer">
        <div className="gb-container gb-footer-inner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="gb-brand-mark" style={{ width: 26, height: 26, fontSize: 13 }}>
              G
            </span>
            <span>
              © {new Date().getFullYear()} <strong>Gauss Education</strong> ·{' '}
              <a href={GAUSS_BOARD_DOWNLOADS.domain} style={{ color: '#1d4ed8', fontWeight: 700 }}>
                gaussboard.baobaoedu.com
              </a>
            </span>
          </div>
          <div className="gb-footer-links">
            <a href={GAUSS_BOARD_DOWNLOADS.webAppUrl}>{t('Mở Web App', 'Web App')}</a>
            <a href="#gallery">{t('Hình ảnh & Video', 'Gallery')}</a>
            <a href="#downloads">{t('Tải Windows / Mac', 'Downloads')}</a>
            <a href="#faq">FAQ</a>
          </div>
        </div>
      </footer>

      <AccountModal
        open={accountModalOpen}
        initialMode={accountModalMode}
        locale={lang}
        variant="light"
        onClose={() => setAccountModalOpen(false)}
      />

      {/* Media Lightbox Modal */}
      {lightbox && (
        <div
          className="gb-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightbox(null);
          }}
        >
          <div className="gb-lightbox">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ fontSize: 15 }}>{lightbox.title}</strong>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setLightbox(null)}
                style={{
                  background: '#f1f5f9',
                  border: 0,
                  borderRadius: 8,
                  padding: 6,
                  cursor: 'pointer',
                  display: 'inline-flex',
                }}
              >
                <X size={18} color="#0f172a" />
              </button>
            </div>
            {lightbox.kind === 'video' ? (
              <video autoPlay controls loop playsInline>
                <source src={lightbox.src} type="video/mp4" />
              </video>
            ) : (
              <img src={lightbox.src} alt={lightbox.title} />
            )}
          </div>
        </div>
      )}

      {/* Pending Installer Link Modal */}
      {pendingDownload && (
        <div
          className="gb-modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDownload(null);
          }}
        >
          <div className="gb-modal">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 18 }}>
                {t(`Tải ${pendingDownload.platform}`, `Download ${pendingDownload.platform}`)}
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setPendingDownload(null)}
                style={{
                  background: '#f1f5f9',
                  border: 0,
                  borderRadius: 8,
                  padding: 6,
                  cursor: 'pointer',
                  display: 'inline-flex',
                }}
              >
                <X size={18} color="#0f172a" />
              </button>
            </div>
            <p style={{ margin: '0 0 16px', fontSize: 14, lineHeight: 1.6, color: '#475569' }}>
              {t(
                `Gói cài đặt ${pendingDownload.fileName} đang được cập nhật đường dẫn tải trực tiếp. Trong lúc chờ, bạn có thể mở ngay Gauss Board Web App (đầy đủ 95% tính năng) hoặc cài trực tiếp vào Dock / Màn hình chính!`,
                `Direct download link for ${pendingDownload.fileName} is being published. Meanwhile, you can launch the full Gauss Board Web App right away or install it to your Dock / Desktop!`,
              )}
            </p>
            <div className="gb-modal-actions">
              <button
                type="button"
                className="gb-btn gb-btn-secondary"
                onClick={() => setPendingDownload(null)}
              >
                {t('Đóng', 'Close')}
              </button>
              <a href={GAUSS_BOARD_DOWNLOADS.webAppUrl} className="gb-btn gb-btn-primary">
                <span>{t('Mở Bảng Web Ngay', 'Open Web App Now')}</span>
                <ArrowRight size={15} />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default LandingApp;
