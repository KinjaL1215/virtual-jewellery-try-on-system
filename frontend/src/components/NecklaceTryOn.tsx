import { useCallback, useEffect, useRef, useState } from "react";
import type { FaceLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import {
  calculateJewelleryTransforms,
  drawARAsset,
  getCoverMapping,
} from "../ar/arEngine";
import type { NormalizedLandmark } from "../ar/coordinates";
import { AR_NECKLACES, type ARJewelleryItem } from "../ar/jewelleryCatalog";
import {
  createARFaceLandmarker,
  createARPoseLandmarker,
} from "../ar/landmarkers";
import { smoothTransform, type JewelleryTransform } from "../ar/smoothing";
import "./EarringTryOn.css";

function wrapIndex(idx: number, len: number): number {
  return ((idx % len) + len) % len;
}

function shortestOffset(itemIndex: number, activeIndex: number, len: number): number {
  let d = itemIndex - activeIndex;
  if (d > len / 2) d -= len;
  if (d < -len / 2) d += len;
  return d;
}

export default function NecklaceTryOn() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const faceLandmarkerRef = useRef<FaceLandmarker | null>(null);
  const poseLandmarkerRef = useRef<PoseLandmarker | null>(null);
  const lastVideoTimeRef = useRef<number>(-1);
  const faceLandmarksRef = useRef<NormalizedLandmark[][]>([]);
  const poseLandmarksRef = useRef<NormalizedLandmark[][]>([]);
  const imagesRef = useRef<Record<number, HTMLImageElement>>({});
  const previousRef = useRef<Record<string, JewelleryTransform | null>>({});
  const touchStartXRef = useRef<number | null>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const activeItemRef = useRef<ARJewelleryItem>(AR_NECKLACES[0]);

  const [status, setStatus] = useState<"loading" | "active" | "closed" | "error">("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [buyModalOpen, setBuyModalOpen] = useState(false);
  const [shareSnapshot, setShareSnapshot] = useState<string | null>(null);
  const [flashKey, setFlashKey] = useState(0);
  const [toast, setToast] = useState("");

  const activeItem = AR_NECKLACES[activeIndex];

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? "" : curr));
    }, 2200);
  }, []);

  // Preload all necklace AR PNGs
  useEffect(() => {
    for (const item of AR_NECKLACES) {
      const img = new Image();
      img.src = item.ar_asset_url;
      imagesRef.current[item.id] = img;
    }
  }, []);

  const selectNecklace = useCallback((idx: number) => {
    const nextIdx = wrapIndex(idx, AR_NECKLACES.length);
    setActiveIndex(nextIdx);
    activeItemRef.current = AR_NECKLACES[nextIdx];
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
      if (e.key === "ArrowLeft") selectNecklace(activeIndex - 1);
      if (e.key === "ArrowRight") selectNecklace(activeIndex + 1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, buyModalOpen, selectNecklace, shareSnapshot, status]);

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
    if (faceLandmarkerRef.current) {
      faceLandmarkerRef.current.close();
      faceLandmarkerRef.current = null;
    }
    if (poseLandmarkerRef.current) {
      poseLandmarkerRef.current.close();
      poseLandmarkerRef.current = null;
    }
    faceLandmarksRef.current = [];
    poseLandmarksRef.current = [];
    previousRef.current = {};
    lastVideoTimeRef.current = -1;
  }, []);

  const startSession = useCallback(async () => {
    stopSession();
    setStatus("loading");
    setErrorMsg("");

    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas) {
        throw new Error("Camera preview not ready.");
      }

      const [stream, faceLandmarker, poseLandmarker] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        }),
        createARFaceLandmarker(),
        createARPoseLandmarker(),
      ]);

      streamRef.current = stream;
      faceLandmarkerRef.current = faceLandmarker;
      poseLandmarkerRef.current = poseLandmarker;

      video.srcObject = stream;
      await video.play();

      setStatus("active");

      const renderLoop = () => {
        const v = videoRef.current;
        const c = canvasRef.current;
        const faceTracker = faceLandmarkerRef.current;
        const poseTracker = poseLandmarkerRef.current;
        if (!v || !c || !faceTracker) return;

        if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
          if (v.currentTime !== lastVideoTimeRef.current) {
            const now = performance.now();
            const faceResult = faceTracker.detectForVideo(v, now);
            faceLandmarksRef.current = faceResult.faceLandmarks || [];
            if (poseTracker) {
              const poseResult = poseTracker.detectForVideo(v, now);
              poseLandmarksRef.current = poseResult.landmarks || [];
            }
            lastVideoTimeRef.current = v.currentTime;
          }

          const displayW = v.clientWidth || 1;
          const displayH = v.clientHeight || 1;
          const dpr = Math.min(window.devicePixelRatio || 1, 2);

          if (
            c.width !== Math.round(displayW * dpr) ||
            c.height !== Math.round(displayH * dpr)
          ) {
            c.width = Math.round(displayW * dpr);
            c.height = Math.round(displayH * dpr);
          }

          const ctx = c.getContext("2d");
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, displayW, displayH);

            const nativeW = v.videoWidth || displayW;
            const nativeH = v.videoHeight || displayH;
            const coverMap = getCoverMapping(nativeW, nativeH, displayW, displayH);
            const virtualCanvas = {
              width: coverMap.scaleX,
              height: coverMap.scaleY,
            };

            const faceLandmarks = faceLandmarksRef.current?.[0] || [];
            const poseLandmarks = poseLandmarksRef.current || [];
            const item = activeItemRef.current;
            const current = calculateJewelleryTransforms({
              category: "necklaces",
              faceLandmarks,
              poseLandmarks,
              jewellery: item,
              canvas: virtualCanvas,
            });

            if (Object.keys(current).length) {
              const smoothed: Record<string, JewelleryTransform | null> = {};
              for (const [key, transform] of Object.entries(current)) {
                if (transform) {
                  const shifted: JewelleryTransform = {
                    ...transform,
                    x: transform.x + coverMap.offsetX,
                    y: transform.y + coverMap.offsetY,
                  };
                  smoothed[key] = smoothTransform(
                    previousRef.current[key],
                    shifted,
                    0.35
                  );
                } else {
                  smoothed[key] = null;
                }
              }
              previousRef.current = smoothed;

              const image = imagesRef.current[item.id];
              drawARAsset(ctx, image, smoothed.necklace);
            }
          }
        }

        rafRef.current = requestAnimationFrame(renderLoop);
      };

      rafRef.current = requestAnimationFrame(renderLoop);
    } catch (err) {
      stopSession();
      setStatus("error");
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setErrorMsg("Camera access is needed to try on necklaces in real time.");
      } else if (err instanceof DOMException && err.name === "NotFoundError") {
        setErrorMsg("No camera was detected on this device.");
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not start virtual try-on. Please try again."
        );
      }
    }
  }, [stopSession]);

  useEffect(() => {
    startSession();
    return () => stopSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleShareSnapshot = useCallback(() => {
    const video = videoRef.current;
    const arCanvas = canvasRef.current;
    if (!video || !arCanvas || video.videoWidth === 0) return;

    const displayW = video.clientWidth || video.videoWidth;
    const displayH = video.clientHeight || video.videoHeight;
    const coverMap = getCoverMapping(
      video.videoWidth,
      video.videoHeight,
      displayW,
      displayH
    );

    const out = document.createElement("canvas");
    out.width = displayW;
    out.height = displayH;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.translate(displayW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(
      video,
      coverMap.offsetX,
      coverMap.offsetY,
      coverMap.scaleX,
      coverMap.scaleY
    );
    ctx.restore();

    ctx.drawImage(arCanvas, 0, 0, displayW, displayH);

    setFlashKey((k) => k + 1);
    setShareSnapshot(out.toDataURL("image/png"));
  }, []);

  const handleDownloadSnapshot = useCallback(() => {
    if (!shareSnapshot) return;
    const a = document.createElement("a");
    a.href = shareSnapshot;
    a.download = `necklace-${activeItem.id}-try-on.png`;
    a.click();
    showToast("Photo saved to device");
  }, [activeItem.id, shareSnapshot, showToast]);

  const handleNativeShare = useCallback(async () => {
    if (!shareSnapshot) return;
    try {
      const res = await fetch(shareSnapshot);
      const blob = await res.blob();
      const file = new File([blob], `necklace-${activeItem.id}-try-on.png`, {
        type: "image/png",
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: activeItem.name,
          text: `Trying on ${activeItem.name}`,
          files: [file],
        });
        return;
      }
    } catch {
      // Cancelled or unsupported — fall back to download
    }
    handleDownloadSnapshot();
  }, [activeItem.id, activeItem.name, handleDownloadSnapshot, shareSnapshot]);

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) > 36) {
      selectNecklace(dx < 0 ? activeIndex + 1 : activeIndex - 1);
    }
  };

  return (
    <main className="tryon-stage">
      {/* Live mirrored camera stream */}
      <video
        ref={videoRef}
        className="tryon-video"
        playsInline
        muted
        autoPlay
      />

      {/* Unmirrored 2D AR canvas (landmarks already mirrored in calculateNecklaceTransform) */}
      <canvas
        ref={canvasRef}
        className="tryon-canvas tryon-canvas--unmirrored"
      />

      {/* Subtle framing vignette */}
      <div className="tryon-vignette" />

      {/* Camera flash feedback on snapshot */}
      {flashKey > 0 && <div key={flashKey} className="flash-overlay" />}

      {/* Top-Left Share button */}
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

      {/* Top-Right Close button */}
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

      {/* Bottom Controls: BUY NOW pill + Circular Carousel + Dots */}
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
              aria-label="Previous necklace"
              onClick={() => selectNecklace(activeIndex - 1)}
            >
              <svg width="11" height="12" viewBox="0 0 10 12" fill="currentColor">
                <path d="M9.5 0.6L0.8 6l8.7 5.4V0.6z" />
              </svg>
            </button>

            <div className="carousel-track-viewport">
              {AR_NECKLACES.map((item, idx) => {
                const offset = shortestOffset(idx, activeIndex, AR_NECKLACES.length);
                const abs = Math.abs(offset);
                const isActive = offset === 0;
                const isVisible = abs <= 2;

                const size = isActive ? 66 : abs === 1 ? 48 : 38;
                const translateX =
                  offset === 0
                    ? 0
                    : offset === -1
                    ? -68
                    : offset === 1
                    ? 68
                    : offset * 62;
                const opacity = isActive ? 1 : abs === 1 ? 0.96 : 0;
                const zIndex = 10 - abs;

                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={`Try on ${item.name}`}
                    className={`carousel-thumb-btn ${isActive ? "is-active" : ""}`}
                    onClick={() => selectNecklace(idx)}
                    style={{
                      width: size,
                      height: size,
                      opacity,
                      zIndex,
                      pointerEvents: isVisible && abs <= 1 ? "auto" : "none",
                      transform: `translate(-50%, -50%) translateX(${translateX}px) scale(${
                        isVisible ? 1 : 0.6
                      })`,
                    }}
                  >
                    <img src={item.image_url} alt={item.name} />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="carousel-arrow next"
              aria-label="Next necklace"
              onClick={() => selectNecklace(activeIndex + 1)}
            >
              <svg width="11" height="12" viewBox="0 0 10 12" fill="currentColor">
                <path d="M0.5 0.6L9.2 6L0.5 11.4V0.6z" />
              </svg>
            </button>
          </div>

          <div className="carousel-dots" role="tablist" aria-label="Necklace styles">
            {AR_NECKLACES.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={idx === activeIndex}
                aria-label={item.name}
                className={`carousel-dot ${idx === activeIndex ? "active" : ""}`}
                onClick={() => selectNecklace(idx)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Loading overlay */}
      {status === "loading" && (
        <div className="tryon-loader">
          <div className="loader-ring" />
          <div className="loader-text">Preparing necklace try-on…</div>
        </div>
      )}

      {/* Closed / camera-permission screen */}
      {(status === "closed" || status === "error") && (
        <div className="closed-overlay">
          <div className="closed-preview-pair">
            <img src={activeItem.image_url} alt={activeItem.name} />
          </div>
          <h1 className="closed-title">Virtual Necklace Try-On</h1>
          <p className="closed-subtitle">
            {status === "error"
              ? errorMsg
              : "Try on necklaces in real time with face and shoulder tracking."}
          </p>
          <button
            type="button"
            className="closed-cta"
            onClick={startSession}
          >
            {status === "error" ? "Enable Camera" : "Start Try-On"}
          </button>
        </div>
      )}

      {/* BUY NOW quick-view drawer */}
      {buyModalOpen && (
        <div
          className="sheet-backdrop"
          onClick={() => setBuyModalOpen(false)}
        >
          <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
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
                <img src={activeItem.image_url} alt={activeItem.name} />
              </div>
              <div>
                <div className="product-collection">Necklaces Collection</div>
                <div className="product-name">{activeItem.name}</div>
                <div className="product-price">{activeItem.price}</div>
              </div>
            </div>

            <p className="product-desc">{activeItem.description}</p>

            <div className="product-specs">
              <div className="spec-box">
                <div className="spec-label">Material</div>
                <div className="spec-val">{activeItem.material}</div>
              </div>
              <div className="spec-box">
                <div className="spec-label">Purity</div>
                <div className="spec-val">{activeItem.purity}</div>
              </div>
              <div className="spec-box">
                <div className="spec-label">Weight</div>
                <div className="spec-val">{activeItem.weight}</div>
              </div>
              <div className="spec-box">
                <div className="spec-label">Fit</div>
                <div className="spec-val">Auto Collarbone</div>
              </div>
            </div>

            <button
              type="button"
              className="sheet-primary-btn"
              onClick={() => {
                setBuyModalOpen(false);
                showToast(`Added ${activeItem.name} to bag`);
              }}
            >
              Add to Bag — {activeItem.price}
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

      {/* Share / Save Snapshot Sheet */}
      {shareSnapshot && (
        <div
          className="sheet-backdrop"
          onClick={() => setShareSnapshot(null)}
        >
          <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="sheet-close"
              aria-label="Close share preview"
              onClick={() => setShareSnapshot(null)}
            >
              ×
            </button>
            <div className="product-collection">Share Your Look</div>
            <div className="product-name">{activeItem.name}</div>

            <div className="snapshot-preview">
              <img src={shareSnapshot} alt="Virtual try-on snapshot" />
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

      {toast && <div className="tryon-toast">{toast}</div>}
    </main>
  );
}
