
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { handLandmarkerService } from "../services/handLandmarker";
import { RingRenderer } from "../services/ringRenderer";
import {
  analyzeSelectedFinger,
  FingerMetricsSmoother,
} from "../utils/fingerGeometry";
import {
  getRingRendererDesignId,
  RING_DESIGNS,
  type FingerMetrics,
  type RingDesignSpec,
  type ProceduralRingDesignId,
} from "../types/ring";
import "./EarringTryOn.css";

interface RingCatalogMeta {
  collection: string;
  price: string;
  metal: string;
  stone: string;
}

const RING_META: Record<RingDesignSpec["id"], RingCatalogMeta> = {
  BWR81: {
    collection: "Uploaded ring",
    price: "Catalog price not set",
    metal: "See original photo",
    stone: "See original photo",
  },
  BWR82: {
    collection: "Uploaded ring",
    price: "Catalog price not set",
    metal: "See original photo",
    stone: "See original photo",
  },
  BWR84: {
    collection: "Uploaded ring",
    price: "Catalog price not set",
    metal: "See original photo",
    stone: "See original photo",
  },
  BWR90: {
    collection: "Uploaded ring",
    price: "Catalog price not set",
    metal: "See original photo",
    stone: "See original photo",
  },
  BWR91: {
    collection: "Uploaded ring",
    price: "Catalog price not set",
    metal: "See original photo",
    stone: "See original photo",
  },
};

function renderProceduralThumb(
  id: ProceduralRingDesignId
): ReactElement {
  if (id === "classic-band") {
    return (
      <svg viewBox="0 0 80 80" width="84%" height="84%" aria-hidden="true">
        <defs>
          <linearGradient id="goldBand" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fbe6a4" />
            <stop offset="48%" stopColor="#d9aa43" />
            <stop offset="100%" stopColor="#9c6e18" />
          </linearGradient>
        </defs>
        <ellipse
          cx="40"
          cy="43"
          rx="22"
          ry="18"
          fill="none"
          stroke="url(#goldBand)"
          strokeWidth="9"
        />
        <ellipse
          cx="40"
          cy="43"
          rx="22"
          ry="18"
          fill="none"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="1.5"
        />
      </svg>
    );
  }

  if (id === "pave") {
    return (
      <svg viewBox="0 0 80 80" width="84%" height="84%" aria-hidden="true">
        <defs>
          <linearGradient id="goldPave" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fae4a2" />
            <stop offset="50%" stopColor="#d7a842" />
            <stop offset="100%" stopColor="#9d7019" />
          </linearGradient>
        </defs>
        <ellipse
          cx="40"
          cy="44"
          rx="22"
          ry="17"
          fill="none"
          stroke="url(#goldPave)"
          strokeWidth="7.5"
        />
        {[-16, -9, -2, 5, 12, 19].map((dx, i) => (
          <circle
            key={i}
            cx={40 + dx * 0.85}
            cy={27.5 + Math.abs(dx) * 0.14}
            r="2.8"
            fill="#f4f8ff"
            stroke="#c9d6ee"
            strokeWidth="0.7"
          />
        ))}
      </svg>
    );
  }

  if (id === "halo") {
    return (
      <svg viewBox="0 0 80 80" width="84%" height="84%" aria-hidden="true">
        <defs>
          <linearGradient id="goldHalo" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fae6a6" />
            <stop offset="50%" stopColor="#d7a944" />
            <stop offset="100%" stopColor="#9a6c16" />
          </linearGradient>
          <radialGradient id="diaHalo" cx="40%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="65%" stopColor="#dce8fa" />
            <stop offset="100%" stopColor="#9fb3d4" />
          </radialGradient>
        </defs>
        <ellipse
          cx="40"
          cy="49"
          rx="20"
          ry="15"
          fill="none"
          stroke="url(#goldHalo)"
          strokeWidth="6.5"
        />
        <circle
          cx="40"
          cy="27"
          r="12.5"
          fill="#ffffff"
          stroke="url(#goldHalo)"
          strokeWidth="1.8"
        />
        {Array.from({ length: 10 }).map((_, i) => {
          const a = (i / 10) * Math.PI * 2;
          return (
            <circle
              key={i}
              cx={40 + Math.cos(a) * 9.8}
              cy={27 + Math.sin(a) * 9.8}
              r="2.1"
              fill="#eef4ff"
              stroke="#bccbe5"
              strokeWidth="0.5"
            />
          );
        })}
        <circle cx="40" cy="27" r="7.2" fill="url(#diaHalo)" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 80 80" width="84%" height="84%" aria-hidden="true">
      <defs>
        <linearGradient id="goldSol" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fbe6a6" />
          <stop offset="50%" stopColor="#d7a842" />
          <stop offset="100%" stopColor="#9a6d18" />
        </linearGradient>
        <radialGradient id="diaSol" cx="40%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="60%" stopColor="#dbe7fa" />
          <stop offset="100%" stopColor="#9bb0d3" />
        </radialGradient>
      </defs>
      <ellipse
        cx="40"
        cy="49"
        rx="20"
        ry="15"
        fill="none"
        stroke="url(#goldSol)"
        strokeWidth="6.5"
      />
      <polygon
        points="40,14 50,24 46,35 34,35 30,24"
        fill="url(#diaSol)"
        stroke="#b4c5e3"
        strokeWidth="0.9"
      />
      <line
        x1="34"
        y1="35"
        x2="40"
        y2="24"
        stroke="#ffffff"
        strokeWidth="0.9"
      />
      <line
        x1="46"
        y1="35"
        x2="40"
        y2="24"
        stroke="#ffffff"
        strokeWidth="0.9"
      />
      <line
        x1="30"
        y1="24"
        x2="50"
        y2="24"
        stroke="#ffffff"
        strokeWidth="0.8"
      />
    </svg>
  );
}

function wrapIndex(idx: number, len: number): number {
  return ((idx % len) + len) % len;
}

function shortestOffset(
  itemIndex: number,
  activeIndex: number,
  len: number
): number {
  let d = itemIndex - activeIndex;
  if (d > len / 2) d -= len;
  if (d < -len / 2) d += len;
  return d;
}

export default function RingCameraTryOn() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const rendererRef = useRef<RingRenderer | null>(null);
  const smootherRef = useRef(new FingerMetricsSmoother());

  const lastVideoTimeRef = useRef<number>(-1);
  const lastDetectionTimeRef = useRef<number>(0);

  // Keep the ring visible briefly when tracking temporarily fails.
  const TRACKING_GRACE_MS = 300;

  const stageSizeRef = useRef({ width: 1280, height: 720 });
  const lastMetricsRef = useRef<FingerMetrics | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [status, setStatus] = useState<
    "loading" | "active" | "closed" | "error"
  >("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [buyModalOpen, setBuyModalOpen] = useState(false);
  const [shareSnapshot, setShareSnapshot] = useState<string | null>(null);
  const [flashKey, setFlashKey] = useState(0);
  const [toast, setToast] = useState("");
  const [detectedSize, setDetectedSize] = useState<number | null>(null);

  const activeDesign = RING_DESIGNS[activeIndex];
  const activeMeta = RING_META[activeDesign.id];

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? "" : curr));
    }, 2200);
  }, []);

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

  const selectRing = useCallback((idx: number) => {
    const nextIdx = wrapIndex(idx, RING_DESIGNS.length);
    setActiveIndex(nextIdx);

    const design = RING_DESIGNS[nextIdx];

    rendererRef.current?.setDesign(
      getRingRendererDesignId(design.id)
    );

    if (lastMetricsRef.current) {
      rendererRef.current?.updateAndRender({
        metrics: lastMetricsRef.current,
        viewportWidth: stageSizeRef.current.width,
        viewportHeight: stageSizeRef.current.height,
        manualScale: 1.0,
      });
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (buyModalOpen || shareSnapshot) {
        if (e.key === "Escape") {
          setBuyModalOpen(false);
          setShareSnapshot(null);
        }
        return;
      }

      if (status !== "active") return;

      if (e.key === "ArrowLeft") {
        selectRing(activeIndex - 1);
      }

      if (e.key === "ArrowRight") {
        selectRing(activeIndex + 1);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeIndex,
    buyModalOpen,
    selectRing,
    shareSnapshot,
    status,
  ]);

  const stopSession = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    lastVideoTimeRef.current = -1;
    lastDetectionTimeRef.current = 0;
    lastMetricsRef.current = null;

    smootherRef.current.reset();
    rendererRef.current?.hide();
  }, []);

  const startSession = useCallback(async () => {
    stopSession();

    setStatus("loading");
    setErrorMsg("");

    try {
      const video = videoRef.current;
      const glCanvas = glCanvasRef.current;

      if (!video || !glCanvas) {
        throw new Error("Camera preview not ready.");
      }

      if (!rendererRef.current) {
        const renderer = new RingRenderer(glCanvas, () => {
          if (lastMetricsRef.current) {
            renderer.updateAndRender({
              metrics: lastMetricsRef.current,
              viewportWidth: stageSizeRef.current.width,
              viewportHeight: stageSizeRef.current.height,
              manualScale: 1.0,
            });
          }
        });

        renderer.setDesign(
          getRingRendererDesignId(RING_DESIGNS[activeIndex].id)
        );

        rendererRef.current = renderer;
      } else {
        rendererRef.current.setDesign(
          getRingRendererDesignId(RING_DESIGNS[activeIndex].id)
        );
      }

      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        }),
        handLandmarkerService.ensureReady("VIDEO"),
      ]);

      streamRef.current = stream;
      video.srcObject = stream;

      await video.play();

      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;

      stageSizeRef.current = { width: vw, height: vh };

      rendererRef.current.resize(vw, vh);

      setStatus("active");

      const runLoop = () => {
        const v = videoRef.current;
        const renderer = rendererRef.current;

        if (!v || !renderer) return;

        if (
          v.readyState >= 2 &&
          v.videoWidth > 0 &&
          v.videoHeight > 0
        ) {
          const w = v.videoWidth;
          const h = v.videoHeight;

          if (
            stageSizeRef.current.width !== w ||
            stageSizeRef.current.height !== h
          ) {
            stageSizeRef.current = { width: w, height: h };
            renderer.resize(w, h);
          }

          // Process only new camera frames.
          if (v.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = v.currentTime;

            const now = performance.now();

            // Detect hand landmarks on every new video frame.
            const result = handLandmarkerService.detectVideo(v, now);

            const analysisCtx = getAnalysisCtx(w, h);

            if (analysisCtx) {
              analysisCtx.save();
              analysisCtx.translate(w, 0);
              analysisCtx.scale(-1, 1);
              analysisCtx.drawImage(v, 0, 0, w, h);
              analysisCtx.restore();
            }

            const { metrics: rawMetrics } = analyzeSelectedFinger(
              result,
              {
                fingerId: "ring",
                width: w,
                height: h,
                positionOffset: 0,
                mirrored: true,
                analysisCtx,
                isVideo: true,
              }
            );

            if (rawMetrics) {
              // Finger detected: update the existing ring position.
              const smoothed = smootherRef.current.smooth(rawMetrics);

              lastDetectionTimeRef.current = now;
              lastMetricsRef.current = smoothed;

              renderer.updateAndRender({
                metrics: smoothed,
                viewportWidth: w,
                viewportHeight: h,
                manualScale: 1.0,
              });

              if (smoothed.estimatedRingSizeUS > 0) {
                setDetectedSize((prev) =>
                  prev === null ||
                  Math.abs(
                    prev - smoothed.estimatedRingSizeUS
                  ) >= 0.25
                    ? Number(
                        smoothed.estimatedRingSizeUS.toFixed(1)
                      )
                    : prev
                );
              }
            } else {
              // Detection failed temporarily.
              const trackingAge =
                now - lastDetectionTimeRef.current;

              if (
                lastMetricsRef.current &&
                trackingAge <= TRACKING_GRACE_MS
              ) {
                // Keep the previous ring position briefly.
                renderer.updateAndRender({
                  metrics: lastMetricsRef.current,
                  viewportWidth: w,
                  viewportHeight: h,
                  manualScale: 1.0,
                });
              } else {
                // Tracking has been lost for too long.
                smootherRef.current.reset();
                lastMetricsRef.current = null;
                renderer.hide();
              }
            }
          }
        }

        rafRef.current = requestAnimationFrame(runLoop);
      };

      rafRef.current = requestAnimationFrame(runLoop);
    } catch (err) {
      stopSession();
      setStatus("error");

      if (
        err instanceof DOMException &&
        err.name === "NotAllowedError"
      ) {
        setErrorMsg(
          "Camera access is needed to try on rings in real time."
        );
      } else if (
        err instanceof DOMException &&
        err.name === "NotFoundError"
      ) {
        setErrorMsg("No camera was detected on this device.");
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not start ring virtual try-on. Please try again."
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getAnalysisCtx, stopSession]);

  useEffect(() => {
    startSession();

    return () => {
      stopSession();
      rendererRef.current?.dispose();
      rendererRef.current = null;
      handLandmarkerService.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleShareSnapshot = useCallback(() => {
    const video = videoRef.current;
    const glCanvas = glCanvasRef.current;

    if (!video || !glCanvas || video.videoWidth === 0) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;

    const out = document.createElement("canvas");
    out.width = vw;
    out.height = vh;

    const ctx = out.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.translate(vw, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, vw, vh);
    ctx.restore();

    ctx.drawImage(glCanvas, 0, 0, vw, vh);

    setFlashKey((k) => k + 1);
    setShareSnapshot(out.toDataURL("image/png"));
  }, []);

  const handleDownloadSnapshot = useCallback(() => {
    if (!shareSnapshot) return;

    const a = document.createElement("a");
    a.href = shareSnapshot;
    a.download = `${activeDesign.id}-ring-try-on.png`;
    a.click();

    showToast("Photo saved to device");
  }, [activeDesign.id, shareSnapshot, showToast]);

  const handleNativeShare = useCallback(async () => {
    if (!shareSnapshot) return;

    try {
      const res = await fetch(shareSnapshot);
      const blob = await res.blob();

      const file = new File(
        [blob],
        `${activeDesign.id}-ring-try-on.png`,
        { type: "image/png" }
      );

      if (
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: activeDesign.label,
          text: `Trying on ${activeDesign.label}`,
          files: [file],
        });
        return;
      }
    } catch {
      // Cancelled or unsupported: fall back to download.
    }

    handleDownloadSnapshot();
  }, [
    activeDesign.id,
    activeDesign.label,
    handleDownloadSnapshot,
    shareSnapshot,
  ]);

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;

    const dx =
      e.changedTouches[0].clientX -
      touchStartXRef.current;

    touchStartXRef.current = null;

    if (Math.abs(dx) > 36) {
      selectRing(
        dx < 0 ? activeIndex + 1 : activeIndex - 1
      );
    }
  };

  return (
    <main className="tryon-stage">
      <video
        ref={videoRef}
        className="tryon-video"
        playsInline
        muted
        autoPlay
      />

      <canvas
        ref={glCanvasRef}
        className="tryon-canvas tryon-canvas--unmirrored"
      />

      <div className="tryon-vignette" />

      {flashKey > 0 && (
        <div key={flashKey} className="flash-overlay" />
      )}

      {status === "active" && (
        <button
          type="button"
          className="glass-icon-btn left"
          aria-label="Share look"
          onClick={handleShareSnapshot}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M14 5v4C7 10 4 15 3 20c2.5-3.5 6-5.1 11-5.1V19l7-7-7-7z" />
          </svg>
        </button>
      )}

      {status === "active" && (
        <button
          type="button"
          className="glass-icon-btn right"
          aria-label="Close try-on"
          onClick={() => {
            stopSession();
            setBuyModalOpen(false);
            setShareSnapshot(null);
            setStatus("closed");
          }}
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      )}

      {status === "active" && (
        <div className="bottom-hud">
          <button
            type="button"
            className="buy-now-pill"
            onClick={() => setBuyModalOpen(true)}
          >
            BUY NOW
          </button>

          <div
            className="carousel-bar"
            onTouchStart={onTouchStart}
            onTouchEnd={onTouchEnd}
          >
            <button
              type="button"
              className="carousel-arrow prev"
              aria-label="Previous ring"
              onClick={() => selectRing(activeIndex - 1)}
            >
              <svg
                width="11"
                height="12"
                viewBox="0 0 10 12"
                fill="currentColor"
              >
                <path d="M9.5 0.6L0.8 6l8.7 5.4V0.6z" />
              </svg>
            </button>

            <div className="carousel-track-viewport">
              {RING_DESIGNS.map((item, idx) => {
                const offset = shortestOffset(
                  idx,
                  activeIndex,
                  RING_DESIGNS.length
                );

                const abs = Math.abs(offset);
                const isActive = offset === 0;
                const isVisible = abs <= 2;

                const size = isActive
                  ? 66
                  : abs === 1
                    ? 48
                    : 38;

                const translateX =
                  offset === 0
                    ? 0
                    : offset === -1
                      ? -68
                      : offset === 1
                        ? 68
                        : offset * 62;

                const opacity = isActive
                  ? 1
                  : abs === 1
                    ? 0.96
                    : 0;

                const zIndex = 10 - abs;

                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={`Try on ${item.label}`}
                    className={`carousel-thumb-btn ${
                      isActive ? "is-active" : ""
                    }`}
                    onClick={() => selectRing(idx)}
                    style={{
                      width: size,
                      height: size,
                      opacity,
                      zIndex,
                      pointerEvents:
                        isVisible && abs <= 1
                          ? "auto"
                          : "none",
                      transform: `translate(-50%, -50%) translateX(${translateX}px) scale(${
                        isVisible ? 1 : 0.6
                      })`,
                    }}
                  >
                    <img
                      src={item.thumbnail}
                      alt={item.label}
                    />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="carousel-arrow next"
              aria-label="Next ring"
              onClick={() => selectRing(activeIndex + 1)}
            >
              <svg
                width="11"
                height="12"
                viewBox="0 0 10 12"
                fill="currentColor"
              >
                <path d="M0.5 0.6L9.2 6L0.5 11.4V0.6z" />
              </svg>
            </button>
          </div>

          <div
            className="carousel-dots"
            role="tablist"
            aria-label="Ring styles"
          >
            {RING_DESIGNS.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={idx === activeIndex}
                aria-label={item.label}
                className={`carousel-dot ${
                  idx === activeIndex ? "active" : ""
                }`}
                onClick={() => selectRing(idx)}
              />
            ))}
          </div>
        </div>
      )}

      {status === "loading" && (
        <div className="tryon-loader">
          <div className="loader-ring" />
          <div className="loader-text">
            Preparing ring try-on…
          </div>
        </div>
      )}

      {(status === "closed" || status === "error") && (
        <div className="closed-overlay">
          <div className="closed-preview-pair">
            <img
              src={activeDesign.thumbnail}
              alt={activeDesign.label}
            />
          </div>

          <h1 className="closed-title">
            Virtual Ring Try-On
          </h1>

          <p className="closed-subtitle">
            {status === "error"
              ? errorMsg
              : "Show your hand to the camera and swipe through rings one by one in real time."}
          </p>

          <button
            type="button"
            className="closed-cta"
            onClick={startSession}
          >
            {status === "error"
              ? "Enable Camera"
              : "Start Try-On"}
          </button>
        </div>
      )}

      {buyModalOpen && (
        <div
          className="sheet-backdrop"
          onClick={() => setBuyModalOpen(false)}
        >
          <div
            className="sheet-card"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="sheet-close"
              aria-label="Close product details"
              onClick={() => setBuyModalOpen(false)}
            >
              ×
            </button>

            <div className="product-header">
              <div className="product-thumb-lg">
                <img
                  src={activeDesign.thumbnail}
                  alt={activeDesign.label}
                />
              </div>

              <div>
                <div className="product-collection">
                  {activeMeta.collection}
                </div>
                <div className="product-name">
                  {activeDesign.label}
                </div>
                <div className="product-price">
                  {activeMeta.price}
                </div>
              </div>
            </div>

            <p className="product-desc">
              {activeDesign.description}
            </p>

            <div className="product-specs">
              <div className="spec-box">
                <div className="spec-label">Metal</div>
                <div className="spec-val">
                  {activeMeta.metal}
                </div>
              </div>

              <div className="spec-box">
                <div className="spec-label">Stone</div>
                <div className="spec-val">
                  {activeMeta.stone}
                </div>
              </div>

              <div className="spec-box">
                <div className="spec-label">Finger</div>
                <div className="spec-val">
                  Ring Finger
                </div>
              </div>

              <div className="spec-box">
                <div className="spec-label">Est. Size</div>
                <div className="spec-val">
                  {detectedSize
                    ? `US ${detectedSize}`
                    : "Show hand"}
                </div>
              </div>
            </div>

            <button
              type="button"
              className="sheet-primary-btn"
              onClick={() => {
                setBuyModalOpen(false);
                showToast(
                  `Added ${activeDesign.label} to bag`
                );
              }}
            >
              Add to Bag — {activeMeta.price}
            </button>

            <button
              type="button"
              className="sheet-secondary-btn"
              onClick={() => setBuyModalOpen(false)}
            >
              Continue Trying On
            </button>
          </div>
        </div>
      )}

      {shareSnapshot && (
        <div
          className="sheet-backdrop"
          onClick={() => setShareSnapshot(null)}
        >
          <div
            className="sheet-card"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="sheet-close"
              aria-label="Close share preview"
              onClick={() => setShareSnapshot(null)}
            >
              ×
            </button>

            <div className="product-collection">
              Share Your Look
            </div>

            <div className="product-name">
              {activeDesign.label}
            </div>

            <div className="snapshot-preview">
              <img
                src={shareSnapshot}
                alt="Virtual ring try-on snapshot"
              />
            </div>

            <button
              type="button"
              className="sheet-primary-btn"
              onClick={handleNativeShare}
            >
              Share Photo
            </button>

            <button
              type="button"
              className="sheet-secondary-btn"
              onClick={handleDownloadSnapshot}
            >
              Download PNG
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="tryon-toast">{toast}</div>
      )}
    </main>
  );
}
