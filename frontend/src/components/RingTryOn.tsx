import { useCallback, useEffect, useRef, useState } from "react";
import type { HandLandmarkerResult } from "@mediapipe/tasks-vision";
import { handLandmarkerService } from "../services/handLandmarker";
import { RingRenderer } from "../services/ringRenderer";
import {
  analyzeSelectedFinger,
  FingerMetricsSmoother,
} from "../utils/fingerGeometry";
import {
  FINGER_ORDER,
  FINGER_SPECS,
  METAL_FINISH_ORDER,
  METAL_FINISHES,
  RING_DESIGNS,
  getRingRendererDesignId,
  type DetectionState,
  type FingerId,
  type FingerMetrics,
  type InputMode,
  type MetalFinish,
  type RingDesignId,
} from "../types/ring";
import "./RingTryOn.css";

const MAX_IMAGE_DIM = 1280;
const API_BASE = "http://127.0.0.1:8000";

const INITIAL_DETECTION: DetectionState = {
  code: "idle",
  message: "Upload a hand photo or start your live camera to begin.",
  confidence: 0,
};

function drawHandOverlay(
  ctx: CanvasRenderingContext2D,
  metrics: FingerMetrics | null,
  width: number,
  height: number
) {
  ctx.clearRect(0, 0, width, height);
  if (!metrics) return;

  const { allLandmarksPx, fingerPointsPx, centerPx, normalPx, widthPx } = metrics;

  // Draw subtle skeleton points for the full hand
  ctx.save();
  for (let i = 0; i < allLandmarksPx.length; i++) {
    const pt = allLandmarksPx[i];
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
    ctx.fill();
  }

  // Highlight selected finger bone chain (MCP -> PIP -> DIP -> TIP)
  ctx.beginPath();
  ctx.moveTo(fingerPointsPx[0].x, fingerPointsPx[0].y);
  for (let i = 1; i < fingerPointsPx.length; i++) {
    ctx.lineTo(fingerPointsPx[i].x, fingerPointsPx[i].y);
  }
  ctx.strokeStyle = "rgba(223, 186, 105, 0.9)";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  for (const pt of fingerPointsPx) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#dfba69";
    ctx.fill();
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Draw measured finger width line at ring center
  const half = widthPx * 0.5;
  ctx.beginPath();
  ctx.moveTo(centerPx.x - normalPx.x * half, centerPx.y - normalPx.y * half);
  ctx.lineTo(centerPx.x + normalPx.x * half, centerPx.y + normalPx.y * half);
  ctx.strokeStyle = "#34d399";
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Center marker
  ctx.beginPath();
  ctx.arc(centerPx.x, centerPx.y, 3.5, 0, Math.PI * 2);
  ctx.fillStyle = "#34d399";
  ctx.fill();
  ctx.restore();
}

export default function RingTryOn() {
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const glCanvasRef = useRef<HTMLCanvasElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const gltfInputRef = useRef<HTMLInputElement>(null);
  const ringPngInputRef = useRef<HTMLInputElement>(null);

  const rendererRef = useRef<RingRenderer | null>(null);
  const ringPngFileRef = useRef<File | null>(null);
  const handImageFileRef = useRef<File | null>(null);
  const ringRenderSequenceRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef<number>(-1);
  const smootherRef = useRef(new FingerMetricsSmoother());

  // Stored static photo + last MediaPipe result for instant finger/design updates
  const uploadedImgRef = useRef<HTMLImageElement | null>(null);
  const lastResultRef = useRef<HandLandmarkerResult | null>(null);
  const stageSizeRef = useRef({ width: 800, height: 600 });

  // Live settings mirrored in refs for the animation loop
  const [inputMode, setInputMode] = useState<InputMode>("upload");
  const [cameraOn, setCameraOn] = useState(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("user");
  const [busy, setBusy] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [hasImage, setHasImage] = useState(false);
  const [ringPngName, setRingPngName] = useState("");

  const [selectedFinger, setSelectedFinger] = useState<FingerId>("ring");
  const [designId, setDesignId] = useState<RingDesignId>("BWR81");
  const [metalFinish, setMetalFinish] = useState<MetalFinish>("gold");
  const [customModelName, setCustomModelName] = useState<string>("");
  const [manualScale, setManualScale] = useState(1.0);
  const [positionOffset, setPositionOffset] = useState(0);
  const [showOverlay, setShowOverlay] = useState(false);

  const [detection, setDetection] = useState<DetectionState>(INITIAL_DETECTION);
  const [metrics, setMetrics] = useState<FingerMetrics | null>(null);
  const [error, setError] = useState("");

  const selectedFingerRef = useRef(selectedFinger);
  const manualScaleRef = useRef(manualScale);
  const positionOffsetRef = useRef(positionOffset);
  const showOverlayRef = useRef(showOverlay);
  const facingModeRef = useRef(facingMode);
  const lastMetricsRef = useRef<FingerMetrics | null>(null);
  const lastUiStatusRef = useRef("");

  selectedFingerRef.current = selectedFinger;
  manualScaleRef.current = manualScale;
  positionOffsetRef.current = positionOffset;
  showOverlayRef.current = showOverlay;
  facingModeRef.current = facingMode;
  lastMetricsRef.current = metrics;

  // Helper to obtain/create an offscreen 2D canvas for blur & edge refinement
  const getAnalysisCtx = useCallback(
    (w: number, h: number): CanvasRenderingContext2D | null => {
      if (!analysisCanvasRef.current) {
        analysisCanvasRef.current = document.createElement("canvas");
      }
      const c = analysisCanvasRef.current;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      return c.getContext("2d", { willReadFrequently: true });
    },
    []
  );

  // Initialize Three.js ring renderer once
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    if (!glCanvas) return;

    const renderer = new RingRenderer(glCanvas, () => {
      // Re-render once photo-quality ring cutout textures finish loading
      if (lastMetricsRef.current && !ringPngFileRef.current) {
        renderer.updateAndRender({
          metrics: lastMetricsRef.current,
          viewportWidth: stageSizeRef.current.width,
          viewportHeight: stageSizeRef.current.height,
          manualScale: manualScaleRef.current,
        });
      }
    });
    rendererRef.current = renderer;

    return () => {
      stopCamera();
      renderer.dispose();
      rendererRef.current = null;
      handLandmarkerService.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync design & metal finish into Three.js renderer
  useEffect(() => {
    rendererRef.current?.setDesign(getRingRendererDesignId(designId));
    if (!ringPngFileRef.current && inputMode === "upload" && metrics) {
      rendererRef.current?.updateAndRender({
        metrics,
        viewportWidth: stageSizeRef.current.width,
        viewportHeight: stageSizeRef.current.height,
        manualScale,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designId]);

  useEffect(() => {
    rendererRef.current?.setMetalFinish(metalFinish);
    if (!ringPngFileRef.current && inputMode === "upload" && metrics) {
      rendererRef.current?.updateAndRender({
        metrics,
        viewportWidth: stageSizeRef.current.width,
        viewportHeight: stageSizeRef.current.height,
        manualScale,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metalFinish]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    lastVideoTimeRef.current = -1;
    smootherRef.current.reset();
    setCameraOn(false);
  }, []);

  const clearCanvases = useCallback(() => {
    const bg = bgCanvasRef.current;
    const ov = overlayCanvasRef.current;
    if (bg) bg.getContext("2d")?.clearRect(0, 0, bg.width, bg.height);
    if (ov) ov.getContext("2d")?.clearRect(0, 0, ov.width, ov.height);
    rendererRef.current?.hide();
  }, []);

  // Re-evaluate uploaded image whenever finger, scale, offset, or overlay changes
  const evaluateUploadedImage = useCallback(() => {
    const img = uploadedImgRef.current;
    const bg = bgCanvasRef.current;
    const ov = overlayCanvasRef.current;
    const renderer = rendererRef.current;
    if (!img || !bg || !ov || !renderer) return;

    const { width, height } = stageSizeRef.current;
    const analysisCtx = getAnalysisCtx(width, height);
    if (analysisCtx) {
      analysisCtx.clearRect(0, 0, width, height);
      analysisCtx.drawImage(img, 0, 0, width, height);
    }
    if (ringPngFileRef.current) {
      const bgCtx = bg.getContext("2d");
      bgCtx?.clearRect(0, 0, width, height);
      bgCtx?.drawImage(img, 0, 0, width, height);
      renderer.hide();
    }

    const { detection: det, metrics: m } = analyzeSelectedFinger(
      lastResultRef.current,
      {
        fingerId: selectedFinger,
        width,
        height,
        positionOffset,
        mirrored: false,
        analysisCtx,
        isVideo: false,
      }
    );

    setDetection(det);
    setMetrics(m);

    if (m && !ringPngFileRef.current) {
      renderer.updateAndRender({
        metrics: m,
        viewportWidth: width,
        viewportHeight: height,
        manualScale,
      });
    } else {
      renderer.hide();
    }

    const ovCtx = ov.getContext("2d");
    if (ovCtx) {
      if (showOverlay && m) {
        drawHandOverlay(ovCtx, m, width, height);
      } else {
        ovCtx.clearRect(0, 0, width, height);
      }
    }
  }, [
    getAnalysisCtx,
    manualScale,
    positionOffset,
    ringPngName,
    selectedFinger,
    showOverlay,
  ]);

  useEffect(() => {
    if (inputMode === "upload" && hasImage && lastResultRef.current) {
      evaluateUploadedImage();
    }
  }, [
    inputMode,
    hasImage,
    selectedFinger,
    manualScale,
    positionOffset,
    showOverlay,
    evaluateUploadedImage,
  ]);

  const renderUploadedRingPng = useCallback(async () => {
    const handFile = handImageFileRef.current;
    const ringFile = ringPngFileRef.current;
    const handLandmarks = lastResultRef.current?.landmarks?.[0];
    if (
      !handFile ||
      !ringFile ||
      !handLandmarks ||
      !metrics ||
      metrics.fingerId !== selectedFingerRef.current
    ) {
      return;
    }

    const requestId = ++ringRenderSequenceRef.current;
    const form = new FormData();
    form.append("hand_image", handFile);
    form.append("ring_image", ringFile);
    form.append("selected_finger", selectedFingerRef.current);
    form.append("landmarks", JSON.stringify(handLandmarks));
    form.append("manual_scale", String(manualScaleRef.current));
    form.append("position_offset", String(positionOffsetRef.current));
    const { width, height } = stageSizeRef.current;
    form.append(
      "finger_geometry",
      JSON.stringify({
        finger_id: metrics.fingerId,
        center: {
          x: metrics.centerPx.x / width,
          y: metrics.centerPx.y / height,
        },
        axis: metrics.axisPx,
        width_ratio: metrics.widthPx / width,
      })
    );

    setBusy(true);
    setError("");
    setDetection({
      code: "loading",
      message: "Fitting the transparent ring PNG to the detected finger...",
      confidence: 0,
    });
    rendererRef.current?.hide();

    try {
      const response = await fetch(`${API_BASE}/api/ring/try-on`, {
        method: "POST",
        body: form,
      });
      if (!response.ok) {
        let detail = "The backend could not render this ring image.";
        try {
          const body = await response.json();
          if (typeof body.detail === "string") detail = body.detail;
        } catch {
          // Keep the explicit rendering error when the response is not JSON.
        }
        throw new Error(detail);
      }

      const objectUrl = URL.createObjectURL(await response.blob());
      try {
        const resultImage = new Image();
        resultImage.src = objectUrl;
        await resultImage.decode();
        if (requestId !== ringRenderSequenceRef.current) return;

        const bg = bgCanvasRef.current;
        if (!bg) throw new Error("The hand photo preview is unavailable.");
        const { width, height } = stageSizeRef.current;
        bg.width = width;
        bg.height = height;
        const ctx = bg.getContext("2d");
        if (!ctx) throw new Error("Could not update the hand photo preview.");
        ctx.drawImage(resultImage, 0, 0, width, height);
        setDetection({
          code: "ready",
          message: "Uploaded ring PNG fitted to the selected finger.",
          confidence: metrics.confidence,
        });
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch (e) {
      if (requestId !== ringRenderSequenceRef.current) return;
      const message =
        e instanceof Error ? e.message : "Could not render the uploaded ring PNG.";
      setError(message);
      setDetection({ code: "error", message, confidence: 0 });
    } finally {
      if (requestId === ringRenderSequenceRef.current) setBusy(false);
    }
  }, [metrics]);

  useEffect(() => {
    if (inputMode === "upload" && ringPngName && hasImage && metrics) {
      void renderUploadedRingPng();
    }
  }, [
    hasImage,
    inputMode,
    manualScale,
    metrics,
    positionOffset,
    renderUploadedRingPng,
    ringPngName,
    selectedFinger,
  ]);

  // Process uploaded hand photo
  const handleImageFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) {
        setError("Please select a valid image file (PNG, JPG, or WEBP).");
        return;
      }

      stopCamera();
      setInputMode("upload");
      setError("");
      setBusy(true);
      handImageFileRef.current = file;
      lastResultRef.current = null;
      setMetrics(null);
      ringRenderSequenceRef.current++;
      setDetection({
        code: "loading",
        message: "Loading MediaPipe Hand Landmarker & analyzing fingers...",
        confidence: 0,
      });
      rendererRef.current?.hide();

      const objectUrl = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = objectUrl;
        await img.decode();

        // Scale down oversized images while preserving aspect ratio for crisp fast detection
        const naturalW = img.naturalWidth;
        const naturalH = img.naturalHeight;
        const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(naturalW, naturalH));
        const w = Math.max(1, Math.round(naturalW * scale));
        const h = Math.max(1, Math.round(naturalH * scale));

        stageSizeRef.current = { width: w, height: h };
        uploadedImgRef.current = img;

        const bg = bgCanvasRef.current;
        const ov = overlayCanvasRef.current;
        if (bg) {
          bg.width = w;
          bg.height = h;
          const ctx = bg.getContext("2d");
          ctx?.drawImage(img, 0, 0, w, h);
        }
        if (ov) {
          ov.width = w;
          ov.height = h;
          ov.getContext("2d")?.clearRect(0, 0, w, h);
        }

        rendererRef.current?.resize(w, h);
        setHasImage(true);

        const analysisCtx = getAnalysisCtx(w, h);
        if (analysisCtx) {
          analysisCtx.drawImage(img, 0, 0, w, h);
        }

        const result = await handLandmarkerService.detectImage(
          analysisCanvasRef.current ?? img
        );
        lastResultRef.current = result;

        const { detection: det, metrics: m } = analyzeSelectedFinger(result, {
          fingerId: selectedFingerRef.current,
          width: w,
          height: h,
          positionOffset: positionOffsetRef.current,
          mirrored: false,
          analysisCtx,
          isVideo: false,
        });

        setDetection(det);
        setMetrics(m);

        if (m && !ringPngFileRef.current) {
          rendererRef.current?.updateAndRender({
            metrics: m,
            viewportWidth: w,
            viewportHeight: h,
            manualScale: manualScaleRef.current,
          });
        } else {
          rendererRef.current?.hide();
        }

        if (ov && showOverlayRef.current) {
          const ovCtx = ov.getContext("2d");
          if (ovCtx) drawHandOverlay(ovCtx, m, w, h);
        }
      } catch (e) {
        const msg =
          e instanceof Error
            ? e.message
            : "Could not analyze the uploaded image.";
        setError(msg);
        setDetection({ code: "error", message: msg, confidence: 0 });
        setMetrics(null);
      } finally {
        URL.revokeObjectURL(objectUrl);
        setBusy(false);
      }
    },
    [getAnalysisCtx, stopCamera]
  );

  const handleRingPngUpload = (file: File) => {
    if (file.type !== "image/png") {
      setError("Upload a transparent PNG ring image.");
      return;
    }
    ringPngFileRef.current = file;
    setRingPngName(file.name);
    setError("");
    rendererRef.current?.hide();
  };

  const clearRingPng = () => {
    ringRenderSequenceRef.current++;
    ringPngFileRef.current = null;
    setRingPngName("");
    setError("");
    if (!ringPngFileRef.current && inputMode === "upload" && metrics) {
      rendererRef.current?.updateAndRender({
        metrics,
        viewportWidth: stageSizeRef.current.width,
        viewportHeight: stageSizeRef.current.height,
        manualScale,
      });
    }
  };

  // Live camera detection loop
  const runCameraLoop = useCallback(() => {
    const video = videoRef.current;
    const ov = overlayCanvasRef.current;
    const renderer = rendererRef.current;

    if (!video || !renderer || video.readyState < 2 || video.videoWidth === 0) {
      rafRef.current = requestAnimationFrame(runCameraLoop);
      return;
    }

    const w = video.videoWidth;
    const h = video.videoHeight;

    if (stageSizeRef.current.width !== w || stageSizeRef.current.height !== h) {
      stageSizeRef.current = { width: w, height: h };
      if (ov) {
        ov.width = w;
        ov.height = h;
      }
      renderer.resize(w, h);
    }

    if (video.currentTime !== lastVideoTimeRef.current) {
      lastVideoTimeRef.current = video.currentTime;
      const now = performance.now();
      const result = handLandmarkerService.detectVideo(video, now);
      const mirrored = facingModeRef.current === "user";

      // Draw current frame into offscreen canvas for blur/edge refinement
      const analysisCtx = getAnalysisCtx(w, h);
      if (analysisCtx) {
        analysisCtx.save();
        if (mirrored) {
          analysisCtx.translate(w, 0);
          analysisCtx.scale(-1, 1);
        }
        analysisCtx.drawImage(video, 0, 0, w, h);
        analysisCtx.restore();
      }

      const { detection: det, metrics: rawMetrics } = analyzeSelectedFinger(
        result,
        {
          fingerId: selectedFingerRef.current,
          width: w,
          height: h,
          positionOffset: positionOffsetRef.current,
          mirrored,
          analysisCtx,
          isVideo: true,
        }
      );

      // Update React status banner only when status code/message changes to avoid excess re-renders
      const statusKey = `${det.code}:${det.message}`;
      if (statusKey !== lastUiStatusRef.current) {
        lastUiStatusRef.current = statusKey;
        setDetection(det);
      }

      if (rawMetrics) {
        const smoothed = smootherRef.current.smooth(rawMetrics);
        setMetrics(smoothed);
        renderer.updateAndRender({
          metrics: smoothed,
          viewportWidth: w,
          viewportHeight: h,
          manualScale: manualScaleRef.current,
        });

        const ovCtx = ov?.getContext("2d");
        if (ovCtx) {
          if (showOverlayRef.current) {
            drawHandOverlay(ovCtx, smoothed, w, h);
          } else {
            ovCtx.clearRect(0, 0, w, h);
          }
        }
      } else {
        smootherRef.current.reset();
        setMetrics(null);
        renderer.hide();
        ov?.getContext("2d")?.clearRect(0, 0, w, h);
      }
    }

    rafRef.current = requestAnimationFrame(runCameraLoop);
  }, [getAnalysisCtx]);

  const startCamera = useCallback(
    async (mode: "environment" | "user" = facingMode) => {
      stopCamera();
      clearCanvases();
      setError("");
      setBusy(true);
      setInputMode("camera");
      setHasImage(false);
      uploadedImgRef.current = null;
      lastResultRef.current = null;
      setDetection({
        code: "loading",
        message: "Starting camera and loading MediaPipe Hand Landmarker...",
        confidence: 0,
      });

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            window.isSecureContext
              ? "Your browser does not support camera access."
              : "Camera requires HTTPS or http://localhost:5173."
          );
        }

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          });
        } catch (constraintErr) {
          const errName =
            constraintErr && typeof constraintErr === "object" && "name" in constraintErr
              ? String((constraintErr as { name: unknown }).name)
              : "";
          // Retry with default camera if resolution or facingMode constraints aren't supported
          if (
            errName === "OverconstrainedError" ||
            errName === "NotFoundError" ||
            errName === "ConstraintNotSatisfiedError"
          ) {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: true,
            });
          } else {
            throw constraintErr;
          }
        }

        streamRef.current = stream;

        const video = videoRef.current;
        if (!video) throw new Error("Video element is not ready.");
        video.srcObject = stream;
        await video.play();

        await handLandmarkerService.ensureReady("VIDEO");

        setFacingMode(mode);
        setCameraOn(true);
        lastUiStatusRef.current = "";
        setDetection({
          code: "no_hand",
          message: "Show your hand clearly in front of the camera.",
          confidence: 0,
        });

        rafRef.current = requestAnimationFrame(runCameraLoop);
      } catch (e) {
        stopCamera();
        const errName =
          e && typeof e === "object" && "name" in e
            ? String((e as { name: unknown }).name)
            : "";
        let msg = "Could not start the camera. Check camera permissions.";
        if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
          msg =
            "Camera permission denied. Click the lock/camera icon in your browser address bar, allow Camera, and try again.";
        } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
          msg = "No camera device found on this computer. You can use Upload Photo mode instead.";
        } else if (errName === "NotReadableError" || errName === "TrackStartError") {
          msg =
            "Camera is already in use by another app or tab. Close Zoom/Teams/other camera tabs and retry.";
        } else if (errName === "SecurityError") {
          msg = "Camera access blocked by browser security. Open the app via http://localhost:5173.";
        } else if (e instanceof Error && e.message) {
          msg = e.message;
        }
        setError(msg);
        setDetection({ code: "error", message: msg, confidence: 0 });
      } finally {
        setBusy(false);
      }
    },
    [clearCanvases, facingMode, runCameraLoop, stopCamera]
  );

  const handleCustomModelUpload = async (file: File) => {
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      setError("Please upload a valid .glb or .gltf 3D ring model.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await rendererRef.current?.loadCustomGLTF(file);
      setCustomModelName(file.name);
      setDesignId("custom");
      if (inputMode === "upload" && metrics) {
        rendererRef.current?.updateAndRender({
          metrics,
          viewportWidth: stageSizeRef.current.width,
          viewportHeight: stageSizeRef.current.height,
          manualScale,
        });
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? `Failed to load 3D model: ${e.message}`
          : "Failed to load the GLB/GLTF ring model."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSnapshot = () => {
    const gl = glCanvasRef.current;
    if (!gl) return;
    const { width, height } = stageSizeRef.current;
    const out = document.createElement("canvas");
    out.width = width;
    out.height = height;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    if (inputMode === "camera" && videoRef.current) {
      ctx.save();
      if (facingMode === "user") {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(videoRef.current, 0, 0, width, height);
      ctx.restore();
    } else if (bgCanvasRef.current) {
      ctx.drawImage(bgCanvasRef.current, 0, 0, width, height);
    }

    ctx.drawImage(gl, 0, 0, width, height);

    const link = document.createElement("a");
    link.download = `ring-tryon-${selectedFinger}-${metalFinish}.png`;
    link.href = out.toDataURL("image/png");
    link.click();
  };

  const switchMode = (nextMode: InputMode) => {
    if (nextMode === inputMode) return;
    setError("");
    if (nextMode === "upload") {
      stopCamera();
      clearCanvases();
      setInputMode("upload");
      setMetrics(null);
      setDetection(INITIAL_DETECTION);
    } else {
      startCamera(facingMode);
    }
  };

  const statusTone =
    detection.code === "ready"
      ? "ok"
      : detection.code === "loading" || detection.code === "idle"
      ? "info"
      : detection.code === "error"
      ? "err"
      : "warn";

  const canCapture =
    (inputMode === "upload" && hasImage) || (inputMode === "camera" && cameraOn);

  return (
    <main className="ring-studio">
      <header className="ring-studio__header">
        <div className="ring-studio__title-group">
          <h1>AI Virtual Ring Try-On</h1>
          <p>
            MediaPipe Hand Landmarker + Three.js PBR rendering with finger
            occlusion
          </p>
        </div>

        <div className="mode-toggle" role="tablist" aria-label="Input mode">
          <button
            role="tab"
            aria-selected={inputMode === "upload"}
            className={inputMode === "upload" ? "active" : ""}
            onClick={() => switchMode("upload")}
          >
            Upload Photo
          </button>
          <button
            role="tab"
            aria-selected={inputMode === "camera"}
            className={inputMode === "camera" ? "active" : ""}
            onClick={() => switchMode("camera")}
          >
            Live Camera
          </button>
        </div>
      </header>

      <div className="ring-studio__grid">
        {/* Main Viewport */}
        <section className="viewport-card">
          <div className={`status-banner status-banner--${statusTone}`}>
            <div className="status-banner__left">
              {detection.code === "loading" ? (
                <span className="spinner" aria-hidden="true" />
              ) : (
                <span className="status-dot" aria-hidden="true" />
              )}
              <span>{detection.message}</span>
            </div>
            {detection.code === "ready" && (
              <span className="status-badge">
                {Math.round(detection.confidence * 100)}% match
              </span>
            )}
          </div>

          <div
            className={`stage ${isDragging ? "stage--drag" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleImageFile(file);
            }}
          >
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              className={`stage__video ${
                facingMode === "user" ? "stage__video--mirrored" : ""
              }`}
              style={{ display: inputMode === "camera" ? "block" : "none" }}
            />
            <canvas
              ref={bgCanvasRef}
              className="stage__bg-canvas"
              style={{ display: inputMode === "upload" ? "block" : "none" }}
            />
            <canvas ref={glCanvasRef} className="stage__gl-canvas" />
            <canvas ref={overlayCanvasRef} className="stage__overlay-canvas" />

            {inputMode === "upload" && !hasImage && (
              <div className="stage__empty">
                <div className="stage__empty-icon">💍</div>
                <h3>Upload a Hand Photo</h3>
                <p>
                  Drag & drop a photo of your hand here, or browse from your
                  device. Works on any background — white, dark, colorful,
                  indoor, or outdoor.
                </p>
                <button
                  className="btn btn--primary"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose Hand Image
                </button>
              </div>
            )}
          </div>

          <div className="stage__actions">
            <div className="btn-row">
              {inputMode === "upload" ? (
                <button
                  className="btn btn--primary"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {hasImage ? "Replace Photo" : "Upload Hand Photo"}
                </button>
              ) : (
                <>
                  {!cameraOn ? (
                    <button
                      className="btn btn--primary"
                      disabled={busy}
                      onClick={() => startCamera(facingMode)}
                    >
                      Start Camera
                    </button>
                  ) : (
                    <button className="btn" onClick={stopCamera}>
                      Stop Camera
                    </button>
                  )}
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={() =>
                      startCamera(
                        facingMode === "environment" ? "user" : "environment"
                      )
                    }
                  >
                    Flip Camera
                  </button>
                </>
              )}

              <button
                className="btn"
                disabled={!canCapture || !metrics}
                onClick={handleSnapshot}
              >
                Save Snapshot
              </button>
            </div>

            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={showOverlay}
                onChange={(e) => setShowOverlay(e.target.checked)}
              />
              Show finger landmarks
            </label>
          </div>

          {error && <div className="error-inline">{error}</div>}
        </section>

        {/* Controls Sidebar */}
        <aside className="controls-panel">
          {/* 1. Finger Selector */}
          <div>
            <div className="control-section__label">
              <span>1. Select Finger</span>
              <span>{FINGER_SPECS[selectedFinger].label}</span>
            </div>
            <div className="finger-grid">
              {FINGER_ORDER.map((id) => (
                <button
                  key={id}
                  className={`chip-btn ${selectedFinger === id ? "active" : ""}`}
                  onClick={() => setSelectedFinger(id)}
                >
                  {FINGER_SPECS[id].shortLabel}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Ring Design */}
          <div>
            <div className="control-section__label">
              <span>2. Ring Design</span>
              <span className="ring-upload-actions">
                <button
                  className="btn btn--ghost"
                  style={{ padding: "2px 8px", fontSize: "0.72rem" }}
                  disabled={inputMode !== "upload"}
                  onClick={() => ringPngInputRef.current?.click()}
                >
                  + Ring PNG
                </button>
                <button
                  className="btn btn--ghost"
                  style={{ padding: "2px 8px", fontSize: "0.72rem" }}
                  onClick={() => gltfInputRef.current?.click()}
                >
                  + GLB / GLTF
                </button>
              </span>
            </div>
            <div className="design-grid">
              {RING_DESIGNS.map((d) => (
                <button
                  key={d.id}
                  className={`design-btn ${designId === d.id ? "active" : ""}`}
                  onClick={() => setDesignId(d.id)}
                >
                  {d.thumbnail && (
                    <img
                      src={d.thumbnail}
                      alt={d.label}
                      className="design-btn__thumb"
                    />
                  )}
                  <span className="design-btn__title">{d.label}</span>
                  <span className="design-btn__desc">{d.description}</span>
                </button>
              ))}
            </div>
            {customModelName && (
              <button
                className={`chip-btn ${designId === "custom" ? "active" : ""}`}
                style={{ width: "100%", marginTop: 8 }}
                onClick={() => setDesignId("custom")}
              >
                Custom: {customModelName}
              </button>
            )}
            {ringPngName && (
              <div className="ring-png-selection">
                <span>PNG: {ringPngName}</span>
                <button className="btn btn--ghost" onClick={clearRingPng}>
                  Use 3D ring
                </button>
              </div>
            )}
          </div>

          {/* 3. Metal Finish */}
          <div>
            <div className="control-section__label">
              <span>3. Metal Finish</span>
              <span>{METAL_FINISHES[metalFinish].label}</span>
            </div>
            <div className="finish-grid">
              {METAL_FINISH_ORDER.map((finishId) => {
                const spec = METAL_FINISHES[finishId];
                return (
                  <button
                    key={finishId}
                    className={`finish-btn ${
                      metalFinish === finishId ? "active" : ""
                    }`}
                    onClick={() => setMetalFinish(finishId)}
                  >
                    <span
                      className="finish-swatch"
                      style={{ background: spec.swatch }}
                    />
                    {spec.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Manual Size & Position Adjustment */}
          <div>
            <div className="control-section__label">
              <span>4. Fit Adjustment</span>
              <button
                className="btn btn--ghost"
                style={{ padding: "2px 8px", fontSize: "0.72rem" }}
                onClick={() => {
                  setManualScale(1.0);
                  setPositionOffset(0);
                }}
              >
                Reset
              </button>
            </div>
            <div className="slider-group">
              <label>
                <div className="slider-label">
                  <span>Manual ring size</span>
                  <strong>{manualScale.toFixed(2)}×</strong>
                </div>
                <input
                  className="slider-input"
                  type="range"
                  min={0.7}
                  max={1.35}
                  step={0.01}
                  value={manualScale}
                  onChange={(e) => setManualScale(Number(e.target.value))}
                />
              </label>

              <label>
                <div className="slider-label">
                  <span>Position along finger</span>
                  <strong>
                    {positionOffset === 0
                      ? "Auto"
                      : `${positionOffset > 0 ? "+" : ""}${Math.round(
                          positionOffset * 100
                        )}%`}
                  </strong>
                </div>
                <input
                  className="slider-input"
                  type="range"
                  min={-0.14}
                  max={0.22}
                  step={0.01}
                  value={positionOffset}
                  onChange={(e) => setPositionOffset(Number(e.target.value))}
                />
              </label>
            </div>
          </div>

          {/* 5. Detection Telemetry */}
          <div>
            <div className="control-section__label">
              <span>Detection Metrics</span>
              {metrics?.edgeRefined && (
                <span style={{ color: "var(--status-ok)" }}>Edge-Refined</span>
              )}
            </div>
            <div className="metrics-grid">
              <div className="metric-box">
                <span className="metric-box__label">Est. Ring Size</span>
                <span className="metric-box__value">
                  {metrics ? `US ${metrics.estimatedRingSizeUS}` : "—"}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-box__label">Finger Width</span>
                <span className="metric-box__value">
                  {metrics ? `${Math.round(metrics.widthPx)} px` : "—"}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-box__label">View Side</span>
                <span className="metric-box__value">
                  {metrics
                    ? metrics.isBackOfHand
                      ? "Back of Hand"
                      : "Palm Side"
                    : "—"}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-box__label">Hand / Angle</span>
                <span className="metric-box__value">
                  {metrics
                    ? `${metrics.handedness} · ${Math.round(
                        (metrics.angleRad * 180) / Math.PI
                      )}°`
                    : "—"}
                </span>
              </div>
            </div>
          </div>

          <p className="helper-note">
            Tip: Keep the selected finger relaxed, slightly separated from
            adjacent fingers, and well-lit. Use the manual size slider as a
            fine-tuning fallback.
          </p>
        </aside>
      </div>

      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleImageFile(file);
          e.target.value = "";
        }}
      />
      <input
        ref={gltfInputRef}
        type="file"
        accept=".glb,.gltf"
        className="hidden-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleCustomModelUpload(file);
          e.target.value = "";
        }}
      />
      <input
        ref={ringPngInputRef}
        type="file"
        accept="image/png,.png"
        className="hidden-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleRingPngUpload(file);
          e.target.value = "";
        }}
      />
    </main>
  );
}
