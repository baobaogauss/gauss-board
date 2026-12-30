import { useEffect, useRef, useSyncExternalStore } from 'react';

import { boardRecorder } from '../core/recorderService';
import type { WebcamSize } from '../core/types';
import { useLocale, tr } from '../core/i18n';

// Exact 1-to-1 ratios matching drawWebcam() in recorderService.ts
const WEBCAM_SIZE_VH: Record<WebcamSize, number> = {
  small: 16,
  medium: 21,
  large: 27,
};

const subscribeRecorder = (listener: () => void) =>
  boardRecorder.subscribe(listener);
const getRecorderSnapshot = () => boardRecorder.getSnapshot();

/**
 * Floating WYSIWYG live webcam PiP preview on the Teacher window during
 * recording AND while configuring webcam in RecorderPopover.
 * - zIndex 62 + automatic right-side dodge when RecorderPopover is open so ALL 4 corners are 100% visible!
 * - Supports MediaPipe AI background removal (transparent cutout floating directly over the board)
 * - Uses `pointer-events: none` so stylus/pen writing near the corner is never blocked.
 */
export function WebcamPipOverlay() {
  const locale = useLocale();
  const t = (vi: string, en: string) => tr(vi, en, locale);
  const rec = useSyncExternalStore(
    subscribeRecorder,
    getRecorderSnapshot,
    getRecorderSnapshot,
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cutoutCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const visible = rec.webcamEnabled && rec.webcamActive;
  const useCutoutCanvas = visible && rec.webcamBgRemoval;

  // Raw <video> live preview when background removal is OFF
  useEffect(() => {
    const video = videoRef.current;
    if (!video || useCutoutCanvas) return;

    const stream = visible ? boardRecorder.getWebcamStream() : null;
    if (video.srcObject !== stream) {
      video.srcObject = stream;
    }
    if (stream) {
      void video.play().catch(() => undefined);
    }
  }, [visible, useCutoutCanvas, rec.selectedCamId, rec.status]);

  // Transparent AI cutout live preview loop when background removal is ON
  useEffect(() => {
    if (!useCutoutCanvas) return;
    let rafId = 0;

    const renderLoop = () => {
      const canvas = cutoutCanvasRef.current;
      const src = boardRecorder.getWebcamRenderSource();
      if (canvas && src) {
        const sw = src instanceof HTMLVideoElement ? src.videoWidth : src.width;
        const sh = src instanceof HTMLVideoElement ? src.videoHeight : src.height;
        if (sw > 0 && sh > 0) {
          if (canvas.width !== sw || canvas.height !== sh) {
            canvas.width = sw;
            canvas.height = sh;
          }
          const ctx = canvas.getContext('2d', { alpha: true });
          if (ctx) {
            ctx.clearRect(0, 0, sw, sh);
            ctx.drawImage(src, 0, 0, sw, sh);
          }
        }
      }
      rafId = window.requestAnimationFrame(renderLoop);
    };

    rafId = window.requestAnimationFrame(renderLoop);
    return () => window.cancelAnimationFrame(rafId);
  }, [useCutoutCanvas, rec.webcamBgStatus, rec.selectedCamId]);

  if (!visible) return null;

  const isTop = rec.webcamCorner.startsWith('top-');
  const isRight = rec.webcamCorner.endsWith('-right');
  const isCircle = !useCutoutCanvas && rec.webcamShape === 'circle';
  const heightVh = WEBCAM_SIZE_VH[rec.webcamSize] * (useCutoutCanvas ? 1.18 : 1);
  const widthVh = isCircle ? heightVh : (heightVh * 4) / 3;
  const isRecording = rec.status === 'recording';

  // When configuring inside RecorderPopover (anchored at right: 12, width: 340),
  // dodge left of the popover on right-side corners so the user ALWAYS sees all 4 corners clearly!
  const dodgeRightPopover = isRight && rec.webcamPreviewOpen && rec.status === 'idle';
  const edgePad = useCutoutCanvas ? '1.4vh' : '2.5vh';

  return (
    <div
      id="gauss-webcam-pip-overlay"
      data-corner={rec.webcamCorner}
      data-bg-removal={rec.webcamBgRemoval ? 'on' : 'off'}
      aria-label={t('Xem trước Webcam góc màn hình', 'Corner webcam preview')}
      style={{
        position: 'fixed',
        top: isTop ? (dodgeRightPopover ? '72px' : edgePad) : undefined,
        bottom: isTop ? undefined : edgePad,
        right: isRight ? (dodgeRightPopover ? '364px' : edgePad) : undefined,
        left: isRight ? undefined : edgePad,
        height: `${heightVh}vh`,
        width: `${widthVh}vh`,
        borderRadius: useCutoutCanvas
          ? 0
          : isCircle
            ? '50%'
            : `${Math.round(heightVh * 0.12)}vh`,
        overflow: useCutoutCanvas ? 'visible' : 'hidden',
        border: useCutoutCanvas ? 'none' : '2.5px solid rgba(255, 255, 255, 0.95)',
        boxShadow: useCutoutCanvas ? 'none' : '0 8px 28px rgba(0, 0, 0, 0.36)',
        background: useCutoutCanvas ? 'transparent' : '#0f172a',
        zIndex: 62,
        pointerEvents: 'none',
        userSelect: 'none',
        transition: 'right 180ms ease, left 180ms ease, top 180ms ease, bottom 180ms ease',
      }}
    >
      {useCutoutCanvas ? (
        <canvas
          ref={cutoutCanvasRef}
          id="gauss-webcam-cutout-canvas"
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transform: 'scaleX(-1)',
            display: 'block',
            filter: 'drop-shadow(0 6px 14px rgba(0, 0, 0, 0.42))',
          }}
        />
      ) : (
        <video
          ref={videoRef}
          muted
          autoPlay
          playsInline
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            transform: 'scaleX(-1)',
            display: 'block',
          }}
        />
      )}

      {isRecording && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: isCircle ? '12%' : 8,
            right: isCircle ? '22%' : 8,
            width: 10,
            height: 10,
            borderRadius: '50%',
            background: '#ef4444',
            boxShadow: '0 0 0 2px rgba(255, 255, 255, 0.9)',
          }}
        />
      )}

      {dodgeRightPopover && (
        <span
          style={{
            position: 'absolute',
            bottom: 6,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '2px 7px',
            borderRadius: 999,
            background: 'rgba(15, 23, 42, 0.85)',
            color: '#e2e8f0',
            fontSize: 10,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            border: '1px solid rgba(148, 163, 184, 0.3)',
          }}
        >
          {t('Góc phải (sát mép khi ghi)', 'Right corner (flush when recording)')}
        </span>
      )}
    </div>
  );
}

export default WebcamPipOverlay;
