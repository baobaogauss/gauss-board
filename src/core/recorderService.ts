import { calculatorStore } from './casio/calculatorStore';
import { renderCalculatorMirrorOverlay } from './casio/calculatorMirror';
import { webcamSegmenter, type SegmenterStatus } from './webcamSegmenter';
import { narrationService } from './tutor/narrationService';
import { tr } from './i18n';
import type {
  RecordingQuality,
  RecordingRecoveryItem,
  WebcamCorner,
  WebcamShape,
  WebcamSize,
} from './types';

export type RecordingStatus = 'idle' | 'recording' | 'paused' | 'saving';

export type MediaDeviceOption = {
  deviceId: string;
  label: string;
};

export type RecorderSnapshot = {
  status: RecordingStatus;
  elapsedMs: number;
  bytesWritten: number;
  quality: RecordingQuality;
  micEnabled: boolean;
  selectedMicId: string;
  audioLevel: number;
  webcamEnabled: boolean;
  webcamActive: boolean;
  webcamPreviewOpen: boolean;
  webcamBgRemoval: boolean;
  webcamBgStatus: SegmenterStatus;
  selectedCamId: string;
  webcamCorner: WebcamCorner;
  webcamShape: WebcamShape;
  webcamSize: WebcamSize;
  mics: MediaDeviceOption[];
  cams: MediaDeviceOption[];
  recoverable: RecordingRecoveryItem[];
  mimeType: string;
  extension: 'mp4' | 'webm';
  outputWidth: number;
  outputHeight: number;
  lastSavedPath: string | null;
  notice: string | null;
  error: string | null;
};

type RecordingExtension = RecorderSnapshot['extension'];

type RecordingStorage =
  | {
      kind: 'disk';
      sessionId: string;
      tempPath: string;
    }
  | {
      kind: 'memory';
      chunks: Blob[];
    };

interface RecordingSession {
  recorder: MediaRecorder;
  stream: MediaStream;
  storage: RecordingStorage;
  mimeType: string;
  extension: RecordingExtension;
  compositor: HTMLCanvasElement;
  frameTimer: number | null;
  elapsedMs: number;
  runningSince: number | null;
  hasAudioTrack: boolean;
  writeQueue: Promise<void>;
  writeError: string | null;
  stopped: Promise<void>;
}

interface AudioPipeline {
  context: AudioContext;
  analyser: AnalyserNode;
  destination: MediaStreamAudioDestinationNode;
  source: MediaStreamAudioSourceNode | null;
  stream: MediaStream | null;
  deviceId: string | null;
  meterTimer: number;
}

const RECORDING_FPS = 30;
const RECORDING_TIMESLICE_MS = 1000;
const VU_INTERVAL_MS = 80;
const ELAPSED_UPDATE_INTERVAL_MS = 200;

const QUALITY_PRESETS = {
  '1080p': {
    width: 1920,
    height: 1080,
    videoBitsPerSecond: 5_000_000,
  },
  '720p': {
    width: 1280,
    height: 720,
    videoBitsPerSecond: 2_200_000,
  },
} satisfies Record<
  RecordingQuality,
  {
    width: number;
    height: number;
    videoBitsPerSecond: number;
  }
>;

const WEBCAM_SIZE_RATIOS: Record<WebcamSize, number> = {
  small: 0.16,
  medium: 0.21,
  large: 0.27,
};

function recoveryNotice(): string {
  return tr(
    'Bản ghi tạm vẫn được giữ an toàn — bạn có thể lưu lại bất cứ lúc nào!',
    'Your temporary recording is safely preserved — you can save it anytime!',
  );
}

function micUnavailableNotice(): string {
  return tr(
    'Không thể sử dụng micrô. Bản ghi sẽ tiếp tục mà không có âm thanh từ micrô.',
    'Microphone is unavailable. Recording will continue without microphone audio.',
  );
}

function cameraUnavailableNotice(): string {
  return tr(
    'Không thể mở webcam. Bản ghi màn hình bảng vẫn tiếp tục bình thường.',
    'Unable to open webcam. Board screen recording will continue normally.',
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function stopStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

function getRecordingExtension(mimeType: string): RecordingExtension {
  return mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
}

function createRecorder(
  stream: MediaStream,
  quality: RecordingQuality,
): MediaRecorder {
  const hasAudio = stream.getAudioTracks().length > 0;

  const mimeTypes = hasAudio
    ? [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4;codecs=avc1.420028,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ]
    : [
        'video/mp4;codecs=avc1.42E01E',
        'video/mp4;codecs=avc1.420028',
        'video/mp4',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];

  const options: MediaRecorderOptions = {
    videoBitsPerSecond: QUALITY_PRESETS[quality].videoBitsPerSecond,
    ...(hasAudio ? { audioBitsPerSecond: 128_000 } : {}),
  };

  for (const mimeType of mimeTypes) {
    if (!MediaRecorder.isTypeSupported(mimeType)) {
      continue;
    }

    try {
      return new MediaRecorder(stream, {
        ...options,
        mimeType,
      });
    } catch {
      // Try the next supported container or codec.
    }
  }

  return new MediaRecorder(stream, options);
}

function deviceOptions(
  devices: MediaDeviceInfo[],
  kind: MediaDeviceKind,
  fallbackLabel: string,
): MediaDeviceOption[] {
  const seen = new Set<string>();
  const options: MediaDeviceOption[] = [];

  for (const device of devices) {
    if (
      device.kind !== kind ||
      !device.deviceId ||
      device.deviceId === 'default' ||
      seen.has(device.deviceId)
    ) {
      continue;
    }

    seen.add(device.deviceId);

    options.push({
      deviceId: device.deviceId,
      label: device.label.trim() || `${fallbackLabel} ${options.length + 1}`,
    });
  }

  return options;
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export class BoardRecorderService {
  private snapshot: RecorderSnapshot = {
    status: 'idle',
    elapsedMs: 0,
    bytesWritten: 0,
    quality: '1080p',

    micEnabled: true,
    selectedMicId: '',
    audioLevel: 0,

    webcamEnabled: false,
    webcamActive: false,
    webcamPreviewOpen: false,
    webcamBgRemoval: false,
    webcamBgStatus: 'idle',
    selectedCamId: '',
    webcamCorner: 'bottom-right',
    webcamShape: 'circle',
    webcamSize: 'medium',

    mics: [],
    cams: [],
    recoverable: [],

    mimeType: '',
    extension: 'webm',
    outputWidth: QUALITY_PRESETS['1080p'].width,
    outputHeight: QUALITY_PRESETS['1080p'].height,

    lastSavedPath: null,
    notice: null,
    error: null,
  };

  private readonly listeners = new Set<() => void>();

  private activeSession: RecordingSession | null = null;

  private starting = false;
  private startTask: Promise<void> | null = null;
  private saveTask: Promise<void> | null = null;

  private audio: AudioPipeline | null = null;
  private micPreviewRequested = false;
  private micRevision = 0;
  private micTask: Promise<boolean> = Promise.resolve(false);

  private webcamStream: MediaStream | null = null;
  private webcamVideo: HTMLVideoElement | null = null;
  private webcamDeviceId: string | null = null;
  private webcamPreviewRequested = false;
  private webcamRevision = 0;

  private deviceRevision = 0;
  private recoveryRevision = 0;

  constructor() {
    if (typeof window === 'undefined') {
      return;
    }

    void this.refreshDevices();

    if (window.gaussBoard?.getRole?.() === 'teacher') {
      void this.refreshRecoverable();
    }
  }

  // Observable store

  public getSnapshot = (): RecorderSnapshot => this.snapshot;

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  private update(patch: Partial<RecorderSnapshot>): void {
    const changed = (Object.keys(patch) as Array<keyof RecorderSnapshot>)
      .some((key) => !Object.is(this.snapshot[key], patch[key]));

    if (!changed) {
      return;
    }

    this.snapshot = {
      ...this.snapshot,
      ...patch,
    };

    this.listeners.forEach((listener) => listener());
  }

  public clearNotice = (): void => {
    this.update({ notice: null });
  };

  public clearError = (): void => {
    this.update({ error: null });
  };

  // Recording settings

  public setQuality = (quality: RecordingQuality): void => {
    if (this.starting || this.snapshot.status !== 'idle') {
      return;
    }

    const preset = QUALITY_PRESETS[quality];

    this.update({
      quality,
      outputWidth: preset.width,
      outputHeight: preset.height,
    });
  };

  public setMicEnabled = (enabled: boolean): void => {
    if (this.snapshot.micEnabled === enabled) {
      return;
    }

    this.update({
      micEnabled: enabled,
      ...(!enabled ? { audioLevel: 0 } : {}),
    });

    void this.requestMicrophoneUpdate();
  };

  public setSelectedMicId = (deviceId: string): void => {
    if (this.snapshot.selectedMicId === deviceId) {
      return;
    }

    this.update({ selectedMicId: deviceId });

    void this.requestMicrophoneUpdate();
  };

  public setWebcamEnabled = (enabled: boolean): void => {
    if (this.snapshot.webcamEnabled === enabled) {
      return;
    }

    this.update({ webcamEnabled: enabled });

    void this.updateWebcam();
  };

  public setSelectedCamId = (deviceId: string): void => {
    if (this.snapshot.selectedCamId === deviceId) {
      return;
    }

    this.update({ selectedCamId: deviceId });

    void this.updateWebcam();
  };

  public setWebcamCorner = (corner: WebcamCorner): void => {
    this.update({ webcamCorner: corner });
  };

  public setWebcamShape = (shape: WebcamShape): void => {
    this.update({ webcamShape: shape });
  };

  public setWebcamSize = (size: WebcamSize): void => {
    this.update({ webcamSize: size });
  };

  public setWebcamBgRemoval = (enabled: boolean): void => {
    if (this.snapshot.webcamBgRemoval === enabled) {
      return;
    }
    this.update({ webcamBgRemoval: enabled });
    if (enabled) {
      webcamSegmenter.resetTemporalState();
      void webcamSegmenter.ensureReady((status) => {
        this.update({ webcamBgStatus: status });
      });
    }
  };

  // Media device discovery

  public refreshDevices = async (): Promise<void> => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.enumerateDevices
    ) {
      return;
    }

    const revision = ++this.deviceRevision;

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();

      if (revision !== this.deviceRevision) {
        return;
      }

      this.update({
        mics: deviceOptions(devices, 'audioinput', tr('Micrô', 'Microphone')),
        cams: deviceOptions(devices, 'videoinput', 'Webcam'),
      });
    } catch {
      // Media device discovery can fail before permission is granted.
    }
  };

  // Microphone and live VU meter

  public startMicPreview = async (): Promise<void> => {
    this.micPreviewRequested = true;
    await this.requestMicrophoneUpdate();
  };

  public stopMicPreview = (): void => {
    this.micPreviewRequested = false;
    void this.requestMicrophoneUpdate();
  };

  private isCaptureActive(): boolean {
    return this.starting || (
      this.activeSession !== null &&
      this.snapshot.status !== 'saving'
    );
  }

  private createAudioPipeline(): AudioPipeline {
    const context = new AudioContext();

    try {
      const analyser = context.createAnalyser();

      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.3;

      const destination = context.createMediaStreamDestination();

      // The graph supplies a stable audio track to MediaRecorder.
      // Microphones can be switched without replacing that track.
      analyser.connect(destination);

      // Lesson-Tutor narration (VieNeu "Hải Đăng") is mixed straight into the video audio.
      try {
        const narrationSource = context.createMediaStreamSource(
          narrationService.getRecordStream(),
        );
        narrationSource.connect(destination);
      } catch {
        // Narration mixing is optional; never block recording because of it.
      }

      const samples = new Float32Array(analyser.fftSize);

      const pipeline: AudioPipeline = {
        context,
        analyser,
        destination,
        source: null,
        stream: null,
        deviceId: null,
        meterTimer: 0,
      };

      pipeline.meterTimer = window.setInterval(() => {
        if (
          this.audio !== pipeline ||
          !pipeline.stream ||
          !this.snapshot.micEnabled
        ) {
          return;
        }

        analyser.getFloatTimeDomainData(samples);

        let sumSquares = 0;

        for (let i = 0; i < samples.length; i++) {
          sumSquares += samples[i] * samples[i];
        }

        const rms = Math.sqrt(sumSquares / samples.length);
        const audioLevel = Math.max(0, Math.min(1, rms));

        this.update({ audioLevel });
      }, VU_INTERVAL_MS);

      void context.resume().catch(() => {
        // A later user interaction may resume a suspended context.
      });

      return pipeline;
    } catch (error) {
      void context.close().catch(() => undefined);
      throw error;
    }
  }

  private disconnectMicrophone(pipeline: AudioPipeline): void {
    pipeline.source?.disconnect();

    stopStream(pipeline.stream);

    pipeline.source = null;
    pipeline.stream = null;
    pipeline.deviceId = null;

    this.update({ audioLevel: 0 });
  }

  private disposeAudioPipeline(): void {
    this.micRevision++;

    const pipeline = this.audio;

    this.audio = null;

    if (!pipeline) {
      this.update({ audioLevel: 0 });
      return;
    }

    window.clearInterval(pipeline.meterTimer);

    this.disconnectMicrophone(pipeline);

    pipeline.analyser.disconnect();

    stopStream(pipeline.destination.stream);

    void pipeline.context.close().catch(() => undefined);
  }

  private requestMicrophoneUpdate(): Promise<boolean> {
    const revision = ++this.micRevision;

    const task = this.updateMicrophone(revision);

    this.micTask = task;

    return task;
  }

  private async waitForMicrophone(): Promise<boolean> {
    let task = this.requestMicrophoneUpdate();

    while (true) {
      const ready = await task;

      if (task === this.micTask) {
        return ready;
      }

      task = this.micTask;
    }
  }

  private async updateMicrophone(revision: number): Promise<boolean> {
    const captureActive = this.isCaptureActive();

    const recordingSupportsAudio =
      !this.activeSession || this.activeSession.hasAudioTrack;

    const needsPipeline =
      (captureActive && recordingSupportsAudio) ||
      (this.micPreviewRequested && this.snapshot.micEnabled);

    if (!needsPipeline) {
      this.disposeAudioPipeline();

      if (
        captureActive &&
        !recordingSupportsAudio &&
        this.snapshot.micEnabled
      ) {
        this.update({
          notice: tr(
            'Micrô sẽ được sử dụng trong bản ghi tiếp theo. Bản ghi hiện tại chỉ có hình ảnh.',
            'The microphone will be used in the next recording. The current recording is video-only.',
          ),
        });
      }

      return false;
    }

    let incomingStream: MediaStream | null = null;

    try {
      if (!this.audio) {
        this.audio = this.createAudioPipeline();
      }

      const pipeline = this.audio;

      if (pipeline.context.state === 'suspended') {
        void pipeline.context.resume().catch(() => undefined);
      }

      if (!this.snapshot.micEnabled) {
        this.disconnectMicrophone(pipeline);
        return true;
      }

      const deviceId = this.snapshot.selectedMicId;

      const existingTrack = pipeline.stream?.getAudioTracks()[0];

      if (
        existingTrack?.readyState === 'live' &&
        pipeline.deviceId === deviceId
      ) {
        return true;
      }

      this.disconnectMicrophone(pipeline);

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          tr(
            'Trình duyệt không hỗ trợ truy cập micrô.',
            'Browser does not support microphone access.',
          ),
        );
      }

      incomingStream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (
        revision !== this.micRevision ||
        this.audio !== pipeline ||
        !this.snapshot.micEnabled
      ) {
        stopStream(incomingStream);
        return false;
      }

      const microphoneTrack = incomingStream.getAudioTracks()[0];

      if (!microphoneTrack) {
        throw new Error(
          tr(
            'Không tìm thấy luồng âm thanh từ micrô.',
            'No audio track found from microphone.',
          ),
        );
      }

      const source = pipeline.context.createMediaStreamSource(incomingStream);

      pipeline.source = source;
      pipeline.stream = incomingStream;
      pipeline.deviceId = deviceId;

      source.connect(pipeline.analyser);

      microphoneTrack.addEventListener(
        'ended',
        () => {
          if (
            this.audio === pipeline &&
            pipeline.stream === incomingStream
          ) {
            this.disconnectMicrophone(pipeline);

            if (this.snapshot.micEnabled) {
              this.update({ notice: micUnavailableNotice() });
            }
          }
        },
        { once: true },
      );

      void this.refreshDevices();

      return true;
    } catch {
      stopStream(incomingStream);

      if (revision === this.micRevision) {
        if (this.audio) {
          this.disconnectMicrophone(this.audio);
        }

        this.update({
          audioLevel: 0,
          notice: micUnavailableNotice(),
        });
      }

      return false;
    }
  }

  // Webcam capture & live preview

  public startWebcamPreview = async (): Promise<void> => {
    this.webcamPreviewRequested = true;
    this.update({ webcamPreviewOpen: true });
    if (this.snapshot.webcamBgRemoval) {
      void webcamSegmenter.ensureReady((status) => {
        this.update({ webcamBgStatus: status });
      });
    }
    await this.updateWebcam();
  };

  public stopWebcamPreview = (): void => {
    this.webcamPreviewRequested = false;
    this.update({ webcamPreviewOpen: false });
    void this.updateWebcam();
  };

  public getWebcamStream = (): MediaStream | null => this.webcamStream;

  public getWebcamVideo = (): HTMLVideoElement | null => this.webcamVideo;

  /**
   * Returns the transparent segmented person canvas when AI background removal
   * is enabled & ready, or the raw HTMLVideoElement otherwise.
   */
  public getWebcamRenderSource = (): HTMLCanvasElement | HTMLVideoElement | null => {
    const video = this.webcamVideo;
    if (
      !this.snapshot.webcamEnabled ||
      !video ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return null;
    }
    if (this.snapshot.webcamBgRemoval) {
      const cutout = webcamSegmenter.segmentFrame(video);
      if (cutout) return cutout;
    }
    return video;
  };

  private releaseWebcam(): void {
    const video = this.webcamVideo;

    this.webcamVideo = null;
    this.webcamDeviceId = null;

    if (video) {
      video.pause();
      video.srcObject = null;
    }

    stopStream(this.webcamStream);

    this.webcamStream = null;
    webcamSegmenter.resetTemporalState();
    this.update({ webcamActive: false });
  }

  private disposeWebcam(): void {
    this.webcamRevision++;
    this.releaseWebcam();
  }

  private async updateWebcam(): Promise<void> {
    const revision = ++this.webcamRevision;

    if (
      !this.snapshot.webcamEnabled ||
      (!this.isCaptureActive() && !this.webcamPreviewRequested)
    ) {
      this.releaseWebcam();
      return;
    }

    const deviceId = this.snapshot.selectedCamId;

    if (
      this.webcamDeviceId === deviceId &&
      this.webcamStream?.getVideoTracks()[0]?.readyState === 'live' &&
      this.webcamVideo
    ) {
      return;
    }

    this.releaseWebcam();

    let stream: MediaStream | null = null;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          tr(
            'Trình duyệt không hỗ trợ truy cập webcam.',
            'Browser does not support webcam access.',
          ),
        );
      }

      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: RECORDING_FPS },
        },
      });

      if (
        revision !== this.webcamRevision ||
        !this.snapshot.webcamEnabled ||
        (!this.isCaptureActive() && !this.webcamPreviewRequested)
      ) {
        stopStream(stream);
        return;
      }

      const videoTrack = stream.getVideoTracks()[0];

      if (!videoTrack) {
        throw new Error(
          tr(
            'Không tìm thấy luồng hình ảnh từ webcam.',
            'No video track found from webcam.',
          ),
        );
      }

      const video = document.createElement('video');

      video.muted = true;
      video.autoplay = true;
      video.playsInline = true;
      video.srcObject = stream;

      this.webcamStream = stream;
      this.webcamVideo = video;
      this.webcamDeviceId = deviceId;
      this.update({ webcamActive: true });

      await video.play();

      if (revision !== this.webcamRevision) {
        return;
      }

      videoTrack.addEventListener(
        'ended',
        () => {
          if (this.webcamStream === stream) {
            this.releaseWebcam();

            if (this.snapshot.webcamEnabled) {
              this.update({ notice: cameraUnavailableNotice() });
            }
          }
        },
        { once: true },
      );

      void this.refreshDevices();
    } catch {
      stopStream(stream);

      if (revision === this.webcamRevision) {
        this.releaseWebcam();
        this.update({ notice: cameraUnavailableNotice() });
      }
    }
  }

  // Fixed-resolution offscreen compositor

  private drawWebcam(
    ctx: CanvasRenderingContext2D,
    outputWidth: number,
    outputHeight: number,
  ): void {
    const video = this.webcamVideo;

    if (
      !this.snapshot.webcamEnabled ||
      !video ||
      video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      video.videoWidth === 0 ||
      video.videoHeight === 0
    ) {
      return;
    }

    const { webcamCorner, webcamShape, webcamSize, webcamBgRemoval } = this.snapshot;

    const cutoutCanvas = webcamBgRemoval
      ? webcamSegmenter.segmentFrame(video)
      : null;
    const isCutout = Boolean(cutoutCanvas);
    const drawSource: CanvasImageSource = cutoutCanvas ?? video;

    // In background-removal cutout mode, use natural 4:3 bust aspect so shoulders are never clipped
    const isCircle = !isCutout && webcamShape === 'circle';

    const pipHeight = Math.round(
      outputHeight * WEBCAM_SIZE_RATIOS[webcamSize] * (isCutout ? 1.18 : 1),
    );

    const pipWidth = isCircle
      ? pipHeight
      : Math.round(pipHeight * (4 / 3));

    const padding = isCutout
      ? Math.round(outputHeight * 0.014)
      : Math.round(outputHeight * 0.025);
    const borderWidth = Math.max(2, outputHeight * 0.0025);
    const radius = Math.round(pipHeight * 0.12);

    const x = webcamCorner.endsWith('right')
      ? outputWidth - pipWidth - padding
      : padding;

    const y = webcamCorner.startsWith('bottom')
      ? outputHeight - pipHeight - padding
      : padding;

    const sourceAspect = video.videoWidth / video.videoHeight;
    const targetAspect = pipWidth / pipHeight;

    let cropX = 0;
    let cropY = 0;
    let cropWidth = video.videoWidth;
    let cropHeight = video.videoHeight;

    // Center-crop the camera image to fill the PiP without distortion.
    if (sourceAspect > targetAspect) {
      cropWidth = video.videoHeight * targetAspect;
      cropX = (video.videoWidth - cropWidth) / 2;
    } else if (sourceAspect < targetAspect) {
      cropHeight = video.videoWidth / targetAspect;
      cropY = (video.videoHeight - cropHeight) / 2;
    }

    if (isCutout) {
      // Transparent background-removed teacher silhouette directly over the board!
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
      ctx.shadowBlur = outputHeight * 0.016;
      ctx.shadowOffsetY = outputHeight * 0.004;
      ctx.translate(x + pipWidth, y);
      ctx.scale(-1, 1);
      try {
        ctx.drawImage(
          drawSource,
          cropX,
          cropY,
          cropWidth,
          cropHeight,
          0,
          0,
          pipWidth,
          pipHeight,
        );
      } catch {
        // Ignore transient frame errors during camera switch
      } finally {
        ctx.restore();
      }
      return;
    }

    const createPath = (): void => {
      if (isCircle) {
        ctx.beginPath();

        ctx.arc(
          x + pipWidth / 2,
          y + pipHeight / 2,
          pipHeight / 2,
          0,
          Math.PI * 2,
        );

        ctx.closePath();
      } else {
        roundedRectPath(ctx, x, y, pipWidth, pipHeight, radius);
      }
    };

    ctx.save();

    createPath();

    ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
    ctx.shadowBlur = outputHeight * 0.012;
    ctx.shadowOffsetY = outputHeight * 0.004;
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    ctx.clip();

    ctx.translate(x + pipWidth, y);
    ctx.scale(-1, 1);

    try {
      ctx.drawImage(
        drawSource,
        cropX,
        cropY,
        cropWidth,
        cropHeight,
        0,
        0,
        pipWidth,
        pipHeight,
      );
    } catch {
      // The camera frame may become unavailable during a device switch.
    } finally {
      ctx.restore();
    }

    ctx.save();

    createPath();

    ctx.lineWidth = borderWidth;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.stroke();

    ctx.restore();
  }

  private createCompositor(
    sourceCanvas: HTMLCanvasElement,
    quality: RecordingQuality,
  ): {
    canvas: HTMLCanvasElement;
    drawFrame: () => void;
  } {
    const preset = QUALITY_PRESETS[quality];

    const canvas = document.createElement('canvas');

    canvas.width = preset.width;
    canvas.height = preset.height;

    const ctx = canvas.getContext('2d', {
      alpha: false,
    });

    if (!ctx) {
      throw new Error(
        tr(
          'Không thể khởi tạo bộ tổng hợp hình ảnh.',
          'Unable to initialize video compositor.',
        ),
      );
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const drawFrame = (): void => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (sourceCanvas.width > 0 && sourceCanvas.height > 0) {
        const srcW = sourceCanvas.width;
        const srcH = sourceCanvas.height;
        const srcAspect = srcW / srcH;
        const dstAspect = canvas.width / canvas.height;

        // Preserve exact aspect ratio (never stretch circles into ellipses when Teacher window is non-16:9).
        let sx = 0;
        let sy = 0;
        let sw = srcW;
        let sh = srcH;
        if (Math.abs(srcAspect - dstAspect) > 0.004) {
          if (srcAspect > dstAspect) {
            sw = srcH * dstAspect;
            sx = (srcW - sw) / 2;
          } else {
            sh = srcW / dstAspect;
            sy = (srcH - sh) / 2;
          }
        }

        ctx.drawImage(
          sourceCanvas,
          sx,
          sy,
          sw,
          sh,
          0,
          0,
          canvas.width,
          canvas.height,
        );
      }

      const casioMirror = calculatorStore.getMirror();
      if (casioMirror.visible && casioMirror.showOnTv) {
        ctx.save();
        ctx.scale(canvas.width / 1920, canvas.height / 1080);
        renderCalculatorMirrorOverlay(ctx, casioMirror);
        ctx.restore();
      }

      this.drawWebcam(ctx, canvas.width, canvas.height);
    };

    drawFrame();

    return { canvas, drawFrame };
  }

  // Recording lifecycle

  public start = (sourceCanvas: HTMLCanvasElement): Promise<void> => {
    if (this.startTask) {
      return this.startTask;
    }

    if (
      this.activeSession ||
      this.saveTask ||
      this.snapshot.status !== 'idle'
    ) {
      return Promise.resolve();
    }

    const task = this.startRecording(sourceCanvas).finally(() => {
      this.startTask = null;
    });

    this.startTask = task;

    return task;
  };

  private async startRecording(
    sourceCanvas: HTMLCanvasElement,
  ): Promise<void> {
    this.starting = true;

    let captureStream: MediaStream | null = null;
    let compositor: HTMLCanvasElement | null = null;
    let storage: RecordingStorage | null = null;

    const quality = this.snapshot.quality;
    const preset = QUALITY_PRESETS[quality];

    this.update({
      elapsedMs: 0,
      bytesWritten: 0,
      audioLevel: 0,
      outputWidth: preset.width,
      outputHeight: preset.height,
      lastSavedPath: null,
      notice: null,
      error: null,
      mimeType: '',
    });

    try {
      if (typeof MediaRecorder === 'undefined') {
        throw new Error(
          tr(
            'Trình duyệt không hỗ trợ ghi video.',
            'Browser does not support video recording.',
          ),
        );
      }

      if (!sourceCanvas) {
        throw new Error(
          tr(
            'Không tìm thấy bảng cần ghi hình.',
            'Board canvas not found for recording.',
          ),
        );
      }

      const composition = this.createCompositor(sourceCanvas, quality);

      compositor = composition.canvas;

      if (typeof compositor.captureStream !== 'function') {
        throw new Error(
          tr(
            'Trình duyệt không hỗ trợ ghi hình canvas.',
            'Browser does not support canvas capture.',
          ),
        );
      }

      const [microphoneReady] = await Promise.all([
        this.waitForMicrophone(),
        this.updateWebcam(),
        ...(this.snapshot.webcamEnabled && this.snapshot.webcamBgRemoval
          ? [
              webcamSegmenter.ensureReady((status) => {
                this.update({ webcamBgStatus: status });
              }),
            ]
          : []),
      ]);

      composition.drawFrame();

      captureStream = compositor.captureStream(RECORDING_FPS);

      if (captureStream.getVideoTracks().length === 0) {
        throw new Error(
          tr(
            'Không thể khởi tạo luồng video của bảng.',
            'Unable to create board video stream.',
          ),
        );
      }

      if (microphoneReady && this.audio) {
        const audioTrack = this.audio.destination.stream.getAudioTracks()[0];

        if (audioTrack) {
          captureStream.addTrack(audioTrack);
        }
      }

      const recorder = createRecorder(captureStream, quality);

      const mimeType = recorder.mimeType || 'video/webm';
      const extension = getRecordingExtension(mimeType);

      const api = window.gaussBoard;

      if (typeof api?.recordingStreamStart === 'function') {
        const result = await api.recordingStreamStart(extension);

        storage = {
          kind: 'disk',
          sessionId: result.sessionId,
          tempPath: result.tempPath,
        };
      } else {
        storage = {
          kind: 'memory',
          chunks: [],
        };
      }

      let resolveStopped!: () => void;

      const stopped = new Promise<void>((resolve) => {
        resolveStopped = resolve;
      });

      const session: RecordingSession = {
        recorder,
        stream: captureStream,
        storage,
        compositor,
        mimeType,
        extension,
        frameTimer: null,
        elapsedMs: 0,
        runningSince: null,
        hasAudioTrack: captureStream.getAudioTracks().length > 0,
        writeQueue: Promise.resolve(),
        writeError: null,
        stopped,
      };

      this.activeSession = session;

      recorder.ondataavailable = (event: BlobEvent) => {
        this.handleRecordingChunk(session, event.data);
      };

      recorder.onstop = () => {
        resolveStopped();

        if (
          this.activeSession === session &&
          this.snapshot.status !== 'saving'
        ) {
          void this.stopAndSave();
        }
      };

      recorder.onerror = (event: Event) => {
        const recorderError = (
          event as Event & { error?: DOMException }
        ).error;

        this.update({
          error: tr(
            `Lỗi ghi hình: ${recorderError?.message || 'MediaRecorder gặp sự cố.'}`,
            `Recording error: ${recorderError?.message || 'MediaRecorder encountered an error.'}`,
          ),
        });

        if (this.activeSession === session) {
          void this.stopAndSave();
        }
      };

      recorder.start(RECORDING_TIMESLICE_MS);

      session.runningSince = performance.now();

      let lastElapsedUpdate = session.runningSince;

      // A timer-driven compositor avoids relying on requestAnimationFrame
      // when the Teacher window loses focus.
      session.frameTimer = window.setInterval(() => {
        composition.drawFrame();

        const now = performance.now();

        if (
          this.activeSession === session &&
          this.snapshot.status === 'recording' &&
          now - lastElapsedUpdate >= ELAPSED_UPDATE_INTERVAL_MS
        ) {
          lastElapsedUpdate = now;

          this.update({
            elapsedMs: this.getElapsedMs(session),
          });
        }
      }, 1000 / RECORDING_FPS);

      this.update({
        status: 'recording',
        mimeType,
        extension,
        outputWidth: compositor.width,
        outputHeight: compositor.height,
      });
    } catch (error) {
      this.activeSession = null;

      stopStream(captureStream);

      if (compositor) {
        compositor.width = 0;
        compositor.height = 0;
      }

      this.update({
        status: 'idle',
        error: tr(
          `Không thể bắt đầu ghi hình: ${errorMessage(error)}`,
          `Unable to start recording: ${errorMessage(error)}`,
        ),
      });

      if (storage?.kind === 'disk') {
        void this.refreshRecoverable();
      }
    } finally {
      this.starting = false;

      if (!this.activeSession) {
        this.disposeWebcam();
        this.disposeAudioPipeline();

        if (this.micPreviewRequested) {
          void this.requestMicrophoneUpdate();
        }
      }
    }
  }

  // Sequential real-time disk streaming

  private handleRecordingChunk(
    session: RecordingSession,
    blob: Blob,
  ): void {
    if (blob.size === 0) {
      return;
    }

    const storage = session.storage;

    if (storage.kind === 'memory') {
      storage.chunks.push(blob);

      if (this.activeSession === session) {
        this.update({
          bytesWritten: this.snapshot.bytesWritten + blob.size,
        });
      }

      return;
    }

    // Conversion and IPC are serialized in the same promise queue.
    // Each Blob is released after its corresponding disk write completes.
    session.writeQueue = session.writeQueue.then(async () => {
      if (session.writeError) {
        return;
      }

      try {
        const api = window.gaussBoard;

        if (!api?.recordingStreamChunk) {
          throw new Error(
            tr(
              'Không tìm thấy dịch vụ ghi tệp.',
              'File streaming service not found.',
            ),
          );
        }

        const bytes = new Uint8Array(await blob.arrayBuffer());

        const result = await api.recordingStreamChunk(
          storage.sessionId,
          bytes,
        );

        if (this.activeSession === session) {
          this.update({
            bytesWritten: result.bytesWritten,
          });
        }
      } catch (error) {
        session.writeError = errorMessage(error);

        if (this.activeSession === session) {
          this.update({
            error: tr(
              `Không thể ghi dữ liệu xuống ổ đĩa: ${session.writeError}`,
              `Unable to write recording data to disk: ${session.writeError}`,
            ),
          });

          void this.stopAndSave();
        }
      }
    });
  }

  // Pause and resume

  private getElapsedMs(session: RecordingSession): number {
    const currentRun = session.runningSince === null
      ? 0
      : performance.now() - session.runningSince;

    return Math.round(session.elapsedMs + currentRun);
  }

  private freezeElapsedTime(session: RecordingSession): void {
    if (session.runningSince !== null) {
      session.elapsedMs += performance.now() - session.runningSince;
      session.runningSince = null;
    }
  }

  public pause = (): void => {
    const session = this.activeSession;

    if (
      !session ||
      this.snapshot.status !== 'recording' ||
      session.recorder.state !== 'recording'
    ) {
      return;
    }

    try {
      session.recorder.pause();

      this.freezeElapsedTime(session);

      this.update({
        status: 'paused',
        elapsedMs: this.getElapsedMs(session),
      });
    } catch (error) {
      this.update({
        error: tr(
          `Không thể tạm dừng bản ghi: ${errorMessage(error)}`,
          `Unable to pause recording: ${errorMessage(error)}`,
        ),
      });
    }
  };

  public resume = (): void => {
    const session = this.activeSession;

    if (
      !session ||
      this.snapshot.status !== 'paused' ||
      session.recorder.state !== 'paused'
    ) {
      return;
    }

    try {
      session.recorder.resume();

      session.runningSince = performance.now();

      this.update({
        status: 'recording',
      });
    } catch (error) {
      this.update({
        error: tr(
          `Không thể tiếp tục bản ghi: ${errorMessage(error)}`,
          `Unable to resume recording: ${errorMessage(error)}`,
        ),
      });
    }
  };

  // Stop and save

  public stopAndSave = (silentPath?: string): Promise<void> => {
    if (this.saveTask) {
      return this.saveTask;
    }

    const task = this.finishRecording(silentPath).finally(() => {
      this.saveTask = null;
    });

    this.saveTask = task;

    return task;
  };

  private releaseCapture(session: RecordingSession): void {
    if (session.frameTimer !== null) {
      window.clearInterval(session.frameTimer);
      session.frameTimer = null;
    }

    stopStream(session.stream);

    this.disposeWebcam();
    this.disposeAudioPipeline();

    session.compositor.width = 0;
    session.compositor.height = 0;
  }

  private async finishRecording(silentPath?: string): Promise<void> {
    if (this.startTask) {
      await this.startTask;
    }

    const session = this.activeSession;

    if (!session) {
      return;
    }

    this.freezeElapsedTime(session);

    this.update({
      status: 'saving',
      elapsedMs: this.getElapsedMs(session),
    });

    try {
      if (session.recorder.state !== 'inactive') {
        session.recorder.stop();
      }

      // MediaRecorder dispatches the final dataavailable before onstop.
      await session.stopped;

      this.releaseCapture(session);

      // Wait until every previously emitted chunk has reached disk.
      await session.writeQueue;

      if (session.writeError) {
        this.update({
          notice: tr(
            'Bản ghi gặp lỗi khi ghi xuống ổ đĩa. Hãy kiểm tra danh sách bản ghi có thể khôi phục.',
            'Recording encountered a disk write error. Check the recoverable recordings list.',
          ),
        });

        return;
      }

      if (session.storage.kind === 'disk') {
        await this.finishDiskRecording(session, silentPath);
      } else {
        await this.finishMemoryRecording(session, silentPath);
      }
    } catch (error) {
      this.update({
        error: tr(
          `Không thể lưu bản ghi: ${errorMessage(error)}`,
          `Unable to save recording: ${errorMessage(error)}`,
        ),
        ...(session.storage.kind === 'disk'
          ? { notice: recoveryNotice() }
          : {}),
      });
    } finally {
      this.releaseCapture(session);

      session.recorder.ondataavailable = null;
      session.recorder.onstop = null;
      session.recorder.onerror = null;

      if (session.storage.kind === 'memory') {
        session.storage.chunks.length = 0;
      }

      this.activeSession = null;

      this.update({
        status: 'idle',
        audioLevel: 0,
      });

      if (session.storage.kind === 'disk') {
        await this.refreshRecoverable();
      }

      if (this.micPreviewRequested) {
        void this.requestMicrophoneUpdate();
      }
    }
  }

  private async finishDiskRecording(
    session: RecordingSession,
    silentPath?: string,
  ): Promise<void> {
    if (session.storage.kind !== 'disk') {
      return;
    }

    const api = window.gaussBoard;

    if (!api?.recordingStreamFinish) {
      throw new Error(
        tr(
          'Không tìm thấy dịch vụ lưu bản ghi.',
          'Recording save service not found.',
        ),
      );
    }

    const result = await api.recordingStreamFinish(
      session.storage.sessionId,
      session.extension,
      silentPath,
    );

    if (result.canceled) {
      this.update({
        lastSavedPath: null,
        notice: recoveryNotice(),
      });

      return;
    }

    if (!result.saved) {
      throw new Error(
        tr(
          'Không thể hoàn tất tệp video.',
          'Unable to finalize video file.',
        ),
      );
    }

    this.update({
      lastSavedPath: result.filePath,
      notice: tr('Đã lưu bản ghi thành công.', 'Recording saved successfully.'),
    });
  }

  private async finishMemoryRecording(
    session: RecordingSession,
    silentPath?: string,
  ): Promise<void> {
    if (session.storage.kind !== 'memory') {
      return;
    }

    const blob = new Blob(session.storage.chunks, {
      type: session.mimeType,
    });

    if (blob.size === 0) {
      throw new Error(
        tr(
          'Bản ghi không chứa dữ liệu video.',
          'Recording contains no video data.',
        ),
      );
    }

    const api = window.gaussBoard;

    // Compatibility with older Electron bridges.
    if (typeof api?.saveRecording === 'function') {
      const bytes = new Uint8Array(await blob.arrayBuffer());

      const result = await api.saveRecording(
        bytes,
        session.extension,
        silentPath,
      );

      if (result.saved) {
        this.update({
          lastSavedPath: result.filePath,
          notice: tr('Đã lưu bản ghi thành công.', 'Recording saved successfully.'),
        });

        return;
      }

      this.update({
        notice: tr(
          'Hộp thoại lưu đã được đóng. Bản ghi sẽ được tải xuống.',
          'Save dialog was closed. The recording will be downloaded instead.',
        ),
      });
    }

    this.downloadRecording(blob, session.extension);
  }

  private downloadRecording(
    blob: Blob,
    extension: RecordingExtension,
  ): void {
    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-');

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');

    anchor.href = url;
    anchor.download = `Gauss-Board-${timestamp}.${extension}`;
    anchor.style.display = 'none';

    try {
      document.body.appendChild(anchor);
      anchor.click();

      this.update({
        lastSavedPath: null,
        notice: tr(
          'Bản ghi đã được gửi đến thư mục tải xuống.',
          'Recording has been sent to the downloads folder.',
        ),
      });
    } finally {
      anchor.remove();

      window.setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 60_000);
    }
  }

  // Crash recovery

  public refreshRecoverable = async (): Promise<void> => {
    if (typeof window === 'undefined') {
      return;
    }

    const api = window.gaussBoard;

    if (!api?.recordingListRecoverable) {
      return;
    }

    const revision = ++this.recoveryRevision;

    try {
      const recoverable = await api.recordingListRecoverable();

      if (revision !== this.recoveryRevision) {
        return;
      }

      this.update({
        recoverable: [...recoverable].sort(
          (a, b) => b.modifiedAt - a.modifiedAt,
        ),
      });
    } catch (error) {
      if (revision === this.recoveryRevision) {
        this.update({
          error: tr(
            `Không thể tải danh sách bản ghi khôi phục: ${errorMessage(error)}`,
            `Unable to load recoverable recordings: ${errorMessage(error)}`,
          ),
        });
      }
    }
  };

  public saveRecovered = async (
    item: RecordingRecoveryItem,
    silentPath?: string,
  ): Promise<void> => {
    const api = window.gaussBoard;

    if (!api?.recordingSaveRecovered) {
      return;
    }

    this.update({ error: null });

    try {
      const result = await api.recordingSaveRecovered(
        item.filePath,
        item.extension,
        silentPath,
      );

      if (result.saved) {
        this.update({
          lastSavedPath: result.filePath,
          notice: tr(
            'Đã khôi phục và lưu bản ghi thành công.',
            'Recording recovered and saved successfully.',
          ),
        });
      } else {
        this.update({
          notice: recoveryNotice(),
        });
      }
    } catch (error) {
      this.update({
        error: tr(
          `Không thể khôi phục bản ghi: ${errorMessage(error)}`,
          `Unable to recover recording: ${errorMessage(error)}`,
        ),
      });
    } finally {
      await this.refreshRecoverable();
    }
  };

  public discardRecovered = async (
    item: RecordingRecoveryItem,
  ): Promise<void> => {
    const api = window.gaussBoard;

    if (!api?.recordingDiscardRecovered) {
      return;
    }

    this.update({ error: null });

    try {
      const discarded = await api.recordingDiscardRecovered(item.filePath);

      if (!discarded) {
        throw new Error(
          tr(
            'Không thể xóa tệp ghi tạm.',
            'Unable to delete temporary recording file.',
          ),
        );
      }

      this.update({
        notice: tr('Đã xóa bản ghi tạm.', 'Temporary recording deleted.'),
      });
    } catch (error) {
      this.update({
        error: tr(
          `Không thể xóa bản ghi tạm: ${errorMessage(error)}`,
          `Unable to delete temporary recording: ${errorMessage(error)}`,
        ),
      });
    } finally {
      await this.refreshRecoverable();
    }
  };
}

export const boardRecorder = new BoardRecorderService();