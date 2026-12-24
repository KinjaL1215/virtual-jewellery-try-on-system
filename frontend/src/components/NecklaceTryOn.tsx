import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type TouchEvent,
} from "react";
import * as THREE from "three";
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import "./EarringTryOn.css";

import {
  NECKLACE_CATALOG,
  type NecklaceSpec,
} from "../necklaces/catalog";
import {
  buildNecklaceById,
  renderNecklaceThumbnails,
  type BuiltNecklace,
} from "../necklaces/buildNecklaces";
import { createFaceLandmarker } from "../earrings/faceTracker";
import {
  AngleOneEuroFilter,
  OneEuroFilter,
  Vec3OneEuroFilter,
} from "../earrings/filters";
import { createJewelryStudioEnvironment } from "../utils/studioEnv";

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

export default function NecklaceTryOn() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);

  const necklaceGroupRef = useRef<THREE.Group | null>(null);
  const builtNecklaceRef = useRef<BuiltNecklace | null>(null);
  const neckOccluderRef = useRef<THREE.Mesh | null>(null);

  const lastVideoTimeRef = useRef(-1);
  const lastFrameTimeRef = useRef(0);
  const sessionIdRef = useRef(0);
  const missingFramesRef = useRef(0);
  const wasVisibleRef = useRef(false);

  const posFilterRef = useRef(new Vec3OneEuroFilter(1.35, 0.04, 1.0));
  const scaleFilterRef = useRef(new OneEuroFilter(1.1, 0.025, 1.0));
  const yawFilterRef = useRef(new AngleOneEuroFilter(1.25, 0.045, 1.0));
  const pitchFilterRef = useRef(new AngleOneEuroFilter(1.25, 0.045, 1.0));
  const rollFilterRef = useRef(new AngleOneEuroFilter(1.35, 0.05, 1.0));

  const [activeIndex, setActiveIndex] = useState(0);
  const activeSpecRef = useRef<NecklaceSpec>(NECKLACE_CATALOG[0]);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<
    "loading" | "active" | "closed" | "error"
  >("loading");
  const [errorMsg, setErrorMsg] = useState("");
  const [buyModalOpen, setBuyModalOpen] = useState(false);
  const [shareSnapshot, setShareSnapshot] = useState<string | null>(null);
  const [flashKey, setFlashKey] = useState(0);
  const [toast, setToast] = useState("");

  const touchStartXRef = useRef<number | null>(null);
  const activeSpec = NECKLACE_CATALOG[activeIndex];

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? "" : curr));
    }, 2200);
  }, []);

  const mountNecklace = useCallback((spec: NecklaceSpec) => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (necklaceGroupRef.current) {
      scene.remove(necklaceGroupRef.current);
    }

    const built = buildNecklaceById(spec.id);
    built.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.renderOrder = 2;
      }
    });

    const group = new THREE.Group();
    group.add(built.root);
    group.visible = false;
    scene.add(group);

    necklaceGroupRef.current = group;
    builtNecklaceRef.current = built;
  }, []);

  const selectNecklace = useCallback(
    (idx: number) => {
      const nextIdx = wrapIndex(idx, NECKLACE_CATALOG.length);
      setActiveIndex(nextIdx);
      const spec = NECKLACE_CATALOG[nextIdx];
      activeSpecRef.current = spec;
      mountNecklace(spec);
    },
    [mountNecklace]
  );

  useEffect(() => {
    try {
      setThumbnails(renderNecklaceThumbnails(NECKLACE_CATALOG));
    } catch (err) {
      console.warn("Necklace thumbnail rendering unavailable:", err);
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
      if (e.key === "ArrowLeft") selectNecklace(activeIndex - 1);
      if (e.key === "ArrowRight") selectNecklace(activeIndex + 1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, buyModalOpen, selectNecklace, shareSnapshot, status]);

  const stopSession = useCallback(() => {
    sessionIdRef.current += 1;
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
    if (landmarkerRef.current) {
      landmarkerRef.current.close();
      landmarkerRef.current = null;
    }
    if (neckOccluderRef.current) {
      neckOccluderRef.current.geometry.dispose();
      (neckOccluderRef.current.material as THREE.Material).dispose();
      neckOccluderRef.current = null;
    }
    if (rendererRef.current) {
      rendererRef.current.dispose();
      rendererRef.current = null;
    }
    sceneRef.current = null;
    cameraRef.current = null;
    necklaceGroupRef.current = null;
    builtNecklaceRef.current = null;
    lastVideoTimeRef.current = -1;
    wasVisibleRef.current = false;
  }, []);

  const startSession = useCallback(async () => {
    stopSession();
    const currentSession = sessionIdRef.current;

    setStatus("loading");
    setErrorMsg("");

    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas) throw new Error("Camera preview not ready.");

      const [stream, landmarker] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        }),
        createFaceLandmarker(),
      ]);

      if (currentSession !== sessionIdRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        landmarker.close();
        return;
      }

      streamRef.current = stream;
      landmarkerRef.current = landmarker;
      video.srcObject = stream;
      await video.play();

      if (currentSession !== sessionIdRef.current) return;

      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;

      const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(vw, vh, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.24;
      renderer.autoClear = true;
      rendererRef.current = renderer;

      const scene = new THREE.Scene();
      scene.environment = createJewelryStudioEnvironment(renderer);
      sceneRef.current = scene;

      const camera = new THREE.OrthographicCamera(
        -vw / 2,
        vw / 2,
        vh / 2,
        -vh / 2,
        1,
        3000
      );
      camera.position.set(0, 0, 1200);
      camera.lookAt(0, 0, 0);
      cameraRef.current = camera;

      const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.35);
      keyLight.position.set(180, 420, 900);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xeef3ff, 1.3);
      fillLight.position.set(-400, 120, 600);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(0xffe7b8, 1.1);
      rimLight.position.set(0, -280, -400);
      scene.add(rimLight);

      scene.add(new THREE.AmbientLight(0xffffff, 0.65));

      // Invisible 3D neck occluder cylinder so the back of the chain hides naturally behind the neck
      const neckGeo = new THREE.CylinderGeometry(0.36, 0.42, 1.3, 32);
      const neckMat = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: true,
      });
      const neckOccluder = new THREE.Mesh(neckGeo, neckMat);
      neckOccluder.renderOrder = -1;
      neckOccluder.visible = false;
      scene.add(neckOccluder);
      neckOccluderRef.current = neckOccluder;

      posFilterRef.current.reset();
      scaleFilterRef.current.reset();
      yawFilterRef.current.reset();
      pitchFilterRef.current.reset();
      rollFilterRef.current.reset();
      missingFramesRef.current = 0;
      wasVisibleRef.current = false;

      mountNecklace(activeSpecRef.current);
      setStatus("active");
      lastFrameTimeRef.current = performance.now();

      const renderLoop = (now: number) => {
        const v = videoRef.current;
        const r = rendererRef.current;
        const s = sceneRef.current;
        const c = cameraRef.current;
        const tracker = landmarkerRef.current;
        const group = necklaceGroupRef.current;
        const neck = neckOccluderRef.current;

        if (!v || !r || !s || !c || !tracker) return;

        const dt = Math.min(
          Math.max((now - lastFrameTimeRef.current) / 1000, 1 / 120),
          0.05
        );
        lastFrameTimeRef.current = now;

        if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
          const w = v.videoWidth;
          const h = v.videoHeight;

          if (c.right !== w / 2 || c.top !== h / 2) {
            r.setSize(w, h, false);
            c.left = -w / 2;
            c.right = w / 2;
            c.top = h / 2;
            c.bottom = -h / 2;
            c.updateProjectionMatrix();
          }

          if (v.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = v.currentTime;

            const detection = tracker.detectForVideo(v, now);
            const lm = detection.faceLandmarks?.[0];
            const spec = activeSpecRef.current;

            if (lm && lm.length >= 468 && group && neck) {
              missingFramesRef.current = 0;

              const toVec = (idx: number) =>
                new THREE.Vector3(
                  (lm[idx].x - 0.5) * w,
                  -(lm[idx].y - 0.5) * h,
                  -lm[idx].z * w
                );

              const leftJaw = toVec(234);
              const rightJaw = toVec(454);
              const forehead = toVec(10);
              const chin = toVec(152);

              const rightVec = new THREE.Vector3().subVectors(rightJaw, leftJaw);
              const interJaw = rightVec.length();
              const faceHeight = forehead.distanceTo(chin);
              const faceWidth = Math.max(interJaw, faceHeight * 0.84);

              if (interJaw > 12) {
                rightVec.normalize();
                const rawUp = new THREE.Vector3()
                  .subVectors(forehead, chin)
                  .normalize();
                const forwardVec = new THREE.Vector3()
                  .crossVectors(rightVec, rawUp)
                  .normalize();

                const rawYaw = Math.atan2(forwardVec.x, forwardVec.z);
                const rawPitch = -Math.atan2(forwardVec.y, forwardVec.z);
                const rawRoll = Math.atan2(rightVec.y, rightVec.x);

                // Collarbone anchor below chin, shifted back slightly to wrap around neck
                const rawPos = chin
                  .clone()
                  .addScaledVector(rawUp, -faceHeight * spec.chinDropRatio)
                  .addScaledVector(forwardVec, -faceWidth * 0.12);

                if (!wasVisibleRef.current) {
                  posFilterRef.current.reset();
                  scaleFilterRef.current.reset();
                  yawFilterRef.current.reset();
                  pitchFilterRef.current.reset();
                  rollFilterRef.current.reset();
                  wasVisibleRef.current = true;
                }

                const [px, py, pz] = posFilterRef.current.filter(
                  rawPos.x,
                  rawPos.y,
                  rawPos.z,
                  dt
                );
                const necklaceScale = scaleFilterRef.current.filter(
                  faceWidth * spec.faceWidthScale,
                  dt
                );
                const yaw = yawFilterRef.current.filter(rawYaw, dt);
                const pitch = pitchFilterRef.current.filter(rawPitch, dt);
                const roll = rollFilterRef.current.filter(rawRoll, dt);

                group.visible = true;
                group.position.set(px, py, pz);
                group.scale.setScalar(necklaceScale);
                group.rotation.set(
                  pitch * 0.35 + 0.14,
                  yaw * 0.65,
                  roll * 0.55
                );

                // Keep neck occluder aligned inside the necklace loop
                neck.visible = true;
                neck.position.set(
                  px,
                  py + necklaceScale * 0.18,
                  pz - necklaceScale * 0.14
                );
                neck.scale.setScalar(necklaceScale);
                neck.rotation.set(pitch * 0.2, yaw * 0.4, roll * 0.5);
              }
            } else {
              missingFramesRef.current += 1;
              if (missingFramesRef.current > 6) {
                wasVisibleRef.current = false;
                if (group) group.visible = false;
                if (neck) neck.visible = false;
              }
            }
          }

          r.render(s, c);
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
  }, [mountNecklace, stopSession]);

  useEffect(() => {
    startSession();
    return () => stopSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleShareSnapshot = useCallback(() => {
    const video = videoRef.current;
    const glCanvas = canvasRef.current;
    if (!video || !glCanvas || video.videoWidth === 0) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const out = document.createElement("canvas");
    out.width = vw;
    out.height = vh;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(video, -vw, 0, vw, vh);
    ctx.drawImage(glCanvas, -vw, 0, vw, vh);
    ctx.restore();

    setFlashKey((k) => k + 1);
    setShareSnapshot(out.toDataURL("image/png"));
  }, []);

  const handleDownloadSnapshot = useCallback(() => {
    if (!shareSnapshot) return;
    const a = document.createElement("a");
    a.href = shareSnapshot;
    a.download = `${activeSpec.id}-try-on.png`;
    a.click();
    showToast("Photo saved to device");
  }, [activeSpec.id, shareSnapshot, showToast]);

  const handleNativeShare = useCallback(async () => {
    if (!shareSnapshot) return;
    try {
      const res = await fetch(shareSnapshot);
      const blob = await res.blob();
      const file = new File([blob], `${activeSpec.id}-try-on.png`, {
        type: "image/png",
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: activeSpec.name,
          text: `Trying on ${activeSpec.name}`,
          files: [file],
        });
        return;
      }
    } catch {
      // Fall back to download
    }
    handleDownloadSnapshot();
  }, [activeSpec.id, activeSpec.name, handleDownloadSnapshot, shareSnapshot]);

  const onTouchStart = (e: TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) > 36) {
      selectNecklace(dx < 0 ? activeIndex + 1 : activeIndex - 1);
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
      <canvas ref={canvasRef} className="tryon-canvas" />
      <div className="tryon-vignette" />

      {flashKey > 0 && <div key={flashKey} className="flash-overlay" />}

      {status === "active" && (
        <button
          type="button"
          className="glass-icon-btn left"
          aria-label="Share look"
          onClick={handleShareSnapshot}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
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
              aria-label="Previous necklace"
              onClick={() => selectNecklace(activeIndex - 1)}
            >
              <svg width="11" height="12" viewBox="0 0 10 12" fill="currentColor">
                <path d="M9.5 0.6L0.8 6l8.7 5.4V0.6z" />
              </svg>
            </button>

            <div className="carousel-track-viewport">
              {NECKLACE_CATALOG.map((item, idx) => {
                const offset = shortestOffset(
                  idx,
                  activeIndex,
                  NECKLACE_CATALOG.length
                );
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
                    {(item.photoUrl || thumbnails[item.id]) && (
                      <img
                        src={item.photoUrl || thumbnails[item.id]}
                        alt={item.name}
                        style={
                          item.photoUrl
                            ? {
                                width: "100%",
                                height: "100%",
                                objectFit: "cover",
                                borderRadius: "9999px",
                              }
                            : undefined
                        }
                      />
                    )}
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

          <div
            className="carousel-dots"
            role="tablist"
            aria-label="Necklace styles"
          >
            {NECKLACE_CATALOG.map((item, idx) => (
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

      {status === "loading" && (
        <div className="tryon-loader">
          <div className="loader-ring" />
          <div className="loader-text">Preparing virtual try-on…</div>
        </div>
      )}

      {(status === "closed" || status === "error") && (
        <div className="closed-overlay">
          <div className="closed-preview-pair">
            {(activeSpec.photoUrl || thumbnails[activeSpec.id]) && (
              <img
                src={activeSpec.photoUrl || thumbnails[activeSpec.id]}
                alt={activeSpec.name}
                style={
                  activeSpec.photoUrl
                    ? {
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        borderRadius: "9999px",
                      }
                    : undefined
                }
              />
            )}
          </div>
          <h1 className="closed-title">Virtual Necklace Try-On</h1>
          <p className="closed-subtitle">
            {status === "error"
              ? errorMsg
              : "Experience real-time 3D necklaces with collarbone drape, neck-wrap occlusion, and studio reflections."}
          </p>
          <button type="button" className="closed-cta" onClick={startSession}>
            {status === "error" ? "Enable Camera" : "Start Try-On"}
          </button>
        </div>
      )}

      {buyModalOpen && (
        <div className="sheet-backdrop" onClick={() => setBuyModalOpen(false)}>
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
                {(activeSpec.photoUrl || thumbnails[activeSpec.id]) && (
                  <img
                    src={activeSpec.photoUrl || thumbnails[activeSpec.id]}
                    alt={activeSpec.name}
                    style={
                      activeSpec.photoUrl
                        ? {
                            width: "100%",
                            height: "100%",
                            objectFit: "cover",
                            borderRadius: "9999px",
                          }
                        : undefined
                    }
                  />
                )}
              </div>
              <div>
                <div className="product-collection">{activeSpec.collection}</div>
                <div className="product-name">{activeSpec.name}</div>
                <div className="product-price">{activeSpec.price}</div>
              </div>
            </div>

            <p className="product-desc">{activeSpec.description}</p>

            <div className="product-specs">
              <div className="spec-box">
                <div className="spec-label">Metal</div>
                <div className="spec-val">{activeSpec.metal}</div>
              </div>
              <div className="spec-box">
                <div className="spec-label">Stone</div>
                <div className="spec-val">{activeSpec.stone}</div>
              </div>
              <div className="spec-box">
                <div className="spec-label">Weight</div>
                <div className="spec-val">{activeSpec.weight}</div>
              </div>
              <div className="spec-box">
                <div className="spec-label">Dimensions</div>
                <div className="spec-val">{activeSpec.dimensions}</div>
              </div>
            </div>

            <button
              type="button"
              className="sheet-primary-btn"
              onClick={() => {
                setBuyModalOpen(false);
                showToast(`Added ${activeSpec.name} to bag`);
              }}
            >
              Add to Bag — {activeSpec.price}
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
        <div className="sheet-backdrop" onClick={() => setShareSnapshot(null)}>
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
            <div className="product-name">{activeSpec.name}</div>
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
