import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

// =============================================================================
// Offline Studio-Grade Webcam Background Removal (MediaPipe Selfie Segmenter)
// - 100% offline: loads bundled ./mediapipe/wasm + selfie_segmenter_landscape.tflite
// - GPU WebGL delegate with automatic CPU fallback
// - Temporal EMA anti-flicker + smoothstep alpha + feathered blur edge blending
// - Single shared transparent outputCanvas used by both Live PiP & 1080p Recorder
// =============================================================================

export type SegmenterStatus = 'idle' | 'loading' | 'ready' | 'error';

const EMA_ALPHA = 0.68;
const CONF_LOW = 0.26;
const CONF_HIGH = 0.72;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

class WebcamBackgroundSegmenter {
  private segmenter: ImageSegmenter | null = null;
  private status: SegmenterStatus = 'idle';
  private initPromise: Promise<boolean> | null = null;

  private maskCanvas: HTMLCanvasElement | null = null;
  private maskCtx: CanvasRenderingContext2D | null = null;
  private maskImageData: ImageData | null = null;
  private emaMask: Float32Array | null = null;

  private outputCanvas: HTMLCanvasElement | null = null;
  private outputCtx: CanvasRenderingContext2D | null = null;

  private lastVideoTime = -1;
  private lastTimestampMs = 0;

  public getStatus(): SegmenterStatus {
    return this.status;
  }

  public getOutputCanvas(): HTMLCanvasElement | null {
    return this.outputCanvas;
  }

  public resetTemporalState(): void {
    this.emaMask = null;
    this.lastVideoTime = -1;
  }

  public async ensureReady(
    onStatusChange?: (status: SegmenterStatus) => void,
  ): Promise<boolean> {
    if (this.status === 'ready' && this.segmenter) {
      return true;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.status = 'loading';
    onStatusChange?.('loading');

    this.initPromise = (async () => {
      try {
        const baseHref = typeof window !== 'undefined' ? window.location.href : '';
        const wasmRoot = new URL('./mediapipe/wasm', baseHref).href.replace(/\/$/, '');
        const modelPath = new URL(
          './mediapipe/selfie_segmenter_landscape.tflite',
          baseHref,
        ).href;

        const vision = await FilesetResolver.forVisionTasks(wasmRoot);

        const createWithDelegate = async (delegate: 'GPU' | 'CPU') =>
          ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: modelPath,
              delegate,
            },
            runningMode: 'VIDEO',
            outputCategoryMask: false,
            outputConfidenceMasks: true,
          });

        try {
          this.segmenter = await createWithDelegate('GPU');
        } catch {
          // Graceful automatic CPU fallback on headless/older GPUs
          this.segmenter = await createWithDelegate('CPU');
        }

        this.status = 'ready';
        onStatusChange?.('ready');
        return true;
      } catch {
        this.status = 'error';
        onStatusChange?.('error');
        return false;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  /**
   * Segments the current video frame into a transparent-background RGBA canvas.
   * Deduplicates calls within the same video frame so Live PiP & 1080p Recorder
   * share 1 inference pass per camera frame.
   */
  public segmentFrame(video: HTMLVideoElement): HTMLCanvasElement | null {
    if (
      this.status !== 'ready' ||
      !this.segmenter ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return null;
    }

    const vw = video.videoWidth;
    const vh = video.videoHeight;

    if (!this.outputCanvas) {
      this.outputCanvas = document.createElement('canvas');
      this.outputCtx = this.outputCanvas.getContext('2d', { alpha: true });
    }
    if (this.outputCanvas.width !== vw || this.outputCanvas.height !== vh) {
      this.outputCanvas.width = vw;
      this.outputCanvas.height = vh;
    }

    // Reuse already-segmented output if called multiple times on the same video frame
    if (video.currentTime === this.lastVideoTime && this.lastVideoTime >= 0) {
      return this.outputCanvas;
    }

    const nowMs = Math.max(this.lastTimestampMs + 1, Math.round(performance.now()));
    this.lastTimestampMs = nowMs;

    let result: ReturnType<ImageSegmenter['segmentForVideo']> | null = null;
    try {
      result = this.segmenter.segmentForVideo(video, nowMs);
      const masks = result.confidenceMasks;
      if (!masks || masks.length === 0) {
        return this.outputCanvas;
      }

      // selfie_segmenter_landscape outputs 1 confidence mask (index 0 = person foreground)
      // or 2 masks (index 0 = background, index 1 = person foreground).
      const personMask = masks.length >= 2 ? masks[1]! : masks[0]!;
      const mw = personMask.width;
      const mh = personMask.height;
      const conf = personMask.getAsFloat32Array();
      const count = mw * mh;

      if (!this.maskCanvas) {
        this.maskCanvas = document.createElement('canvas');
        this.maskCtx = this.maskCanvas.getContext('2d', { alpha: true });
      }
      if (this.maskCanvas.width !== mw || this.maskCanvas.height !== mh) {
        this.maskCanvas.width = mw;
        this.maskCanvas.height = mh;
        this.maskImageData = this.maskCtx?.createImageData(mw, mh) ?? null;
        this.emaMask = null;
      }
      if (!this.maskCtx || !this.maskImageData || !this.outputCtx) {
        return this.outputCanvas;
      }

      if (!this.emaMask || this.emaMask.length !== count) {
        this.emaMask = new Float32Array(conf);
      } else {
        const ema = this.emaMask;
        const oneMinus = 1 - EMA_ALPHA;
        for (let i = 0; i < count; i += 1) {
          ema[i] = EMA_ALPHA * conf[i]! + oneMinus * ema[i]!;
        }
      }

      const rgba = this.maskImageData.data;
      const ema = this.emaMask;
      for (let i = 0; i < count; i += 1) {
        const alpha = Math.round(smoothstep(CONF_LOW, CONF_HIGH, ema[i]!) * 255);
        const o = i * 4;
        rgba[o] = 255;
        rgba[o + 1] = 255;
        rgba[o + 2] = 255;
        rgba[o + 3] = alpha;
      }
      this.maskCtx.putImageData(this.maskImageData, 0, 0);

      // Composite transparent person cutout with soft feathered hair/shoulder edge
      const octx = this.outputCtx;
      octx.save();
      octx.clearRect(0, 0, vw, vh);
      octx.globalCompositeOperation = 'source-over';
      octx.filter = 'blur(1.8px)';
      octx.drawImage(this.maskCanvas, 0, 0, vw, vh);
      octx.filter = 'none';
      octx.globalCompositeOperation = 'source-in';
      octx.drawImage(video, 0, 0, vw, vh);
      octx.restore();

      this.lastVideoTime = video.currentTime;
      return this.outputCanvas;
    } catch {
      return null;
    } finally {
      result?.close();
    }
  }
}

export const webcamSegmenter = new WebcamBackgroundSegmenter();
