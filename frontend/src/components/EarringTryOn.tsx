
import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { FaceLandmarker } from "@mediapipe/tasks-vision";
import "./EarringTryOn.css";
import { EARRING_CATALOG, type EarringSpec } from "../earrings/catalog";
import {
  buildEarringById,
  createStudioEnvironment,
  renderEarringThumbnails,
  type BuiltEarring,
} from "../earrings/buildEarrings";
import {
  createFaceLandmarker,
  extractEarPose,
  FaceOccluderMesh,
} from "../earrings/faceTracker";
import {
  AngleOneEuroFilter,
  createPendulumState,
  OneEuroFilter,
  resetPendulumState,
  stepPendulum,
  Vec3OneEuroFilter,
} from "../earrings/filters";

interface DetectedEar {
  bbox: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  anchor: {
    x: number;
    y: number;
    x_normalized: number;
    y_normalized: number;
  };
  area: number;
}

interface EarDetectionResponse {
  width: number;
  height: number;
  left_ear: DetectedEar | null;
  right_ear: DetectedEar | null;
}

interface EarRig {
  group: THREE.Group;
  built: BuiltEarring;
  posFilter: Vec3OneEuroFilter;
  pendulum: ReturnType<typeof createPendulumState>;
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

export default function EarringTryOn() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const landmarkerRef = useRef<FaceLandmarker | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const occluderRef = useRef<FaceOccluderMesh | null>(null);
  const leftRigRef = useRef<EarRig | null>(null);
  const rightRigRef = useRef<EarRig | null>(null);

  const lastVideoTimeRef = useRef<number>(-1);
  const lastFrameTimeRef = useRef<number>(0);

  // Independent ear segmentation API state
  const earDetectionRef = useRef<{
    data: EarDetectionResponse;
    receivedAt: number;
  } | null>(null);

  const detectionInFlightRef = useRef(false);
  const lastEarRequestRef = useRef(0);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectionSessionRef = useRef(0);

  // Adaptive filters
  const faceWidthFilterRef = useRef(new OneEuroFilter(1.2, 0.04, 1.0));
  const yawFilterRef = useRef(new AngleOneEuroFilter(1.25, 0.05, 1.0));
  const pitchFilterRef = useRef(new AngleOneEuroFilter(1.25, 0.05, 1.0));
  const rollFilterRef = useRef(new AngleOneEuroFilter(1.4, 0.055, 1.0));
  const missingFramesRef = useRef(0);

  const [activeIndex, setActiveIndex] = useState(0);
  const activeSpecRef = useRef<EarringSpec>(EARRING_CATALOG[0]);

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

  const activeSpec = EARRING_CATALOG[activeIndex];

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? "" : curr));
    }, 2200);
  }, []);

  /** Mount a new pair of 3D earrings */
  const mountEarringPair = useCallback((spec: EarringSpec) => {
    const scene = sceneRef.current;
    if (!scene) return;

    const replaceRig = (
      prev: EarRig | null,
      isRight: boolean
    ): EarRig => {
      if (prev) {
        scene.remove(prev.group);
      }

      const built = buildEarringById(spec.id);
      const group = new THREE.Group();

      built.root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          obj.renderOrder = 1;
        }
      });

      group.add(built.root);
      group.visible = prev ? prev.group.visible : false;

      if (prev) {
        group.position.copy(prev.group.position);
        group.scale.copy(prev.group.scale);
      }

      built.root.userData.isRightEar = isRight;
      scene.add(group);

      const pendulum = prev
        ? prev.pendulum
        : createPendulumState();

      resetPendulumState(pendulum);

      return {
        group,
        built,
        posFilter: prev
          ? prev.posFilter
          : new Vec3OneEuroFilter(1.5, 0.05, 1.0),
        pendulum,
      };
    };

    rightRigRef.current = replaceRig(rightRigRef.current, true);
    leftRigRef.current = replaceRig(leftRigRef.current, false);
  }, []);

  const selectEarring = useCallback(
    (idx: number) => {
      const nextIdx = wrapIndex(idx, EARRING_CATALOG.length);

      setActiveIndex(nextIdx);

      const spec = EARRING_CATALOG[nextIdx];
      activeSpecRef.current = spec;

      mountEarringPair(spec);
    },
    [mountEarringPair]
  );

  // Render thumbnails
  useEffect(() => {
    try {
      const rendered = renderEarringThumbnails(EARRING_CATALOG);
      setThumbnails(rendered);
    } catch {
      // Offscreen WebGL may not be available
    }
  }, []);

  // Keyboard navigation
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
        selectEarring(activeIndex - 1);
      }

      if (e.key === "ArrowRight") {
        selectEarring(activeIndex + 1);
      }
    };

    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeIndex, buyModalOpen, selectEarring, shareSnapshot, status]);

  /** Stop webcam and all tracking services */
  const stopSession = useCallback(() => {
    detectionSessionRef.current += 1;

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

    if (occluderRef.current) {
      occluderRef.current.dispose();
      occluderRef.current = null;
    }

    if (rendererRef.current) {
      rendererRef.current.dispose();
      rendererRef.current = null;
    }

    sceneRef.current = null;
    cameraRef.current = null;
    rightRigRef.current = null;
    leftRigRef.current = null;

    lastVideoTimeRef.current = -1;

    earDetectionRef.current = null;
    detectionInFlightRef.current = false;
    lastEarRequestRef.current = 0;
    captureCanvasRef.current = null;
  }, []);

  const startSession = useCallback(async () => {
    stopSession();

    const currentSession = detectionSessionRef.current;

    setStatus("loading");
    setErrorMsg("");

    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (!video || !canvas) {
        throw new Error("Camera preview not ready.");
      }

      // Start webcam and MediaPipe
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

      if (currentSession !== detectionSessionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        landmarker.close();
        return;
      }

      streamRef.current = stream;
      landmarkerRef.current = landmarker;

      video.srcObject = stream;
      await video.play();

      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;

      // Three.js renderer
      const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });

      renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, 2)
      );

      renderer.setSize(vw, vh, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.24;
      renderer.autoClear = true;

      rendererRef.current = renderer;

      const envTex = createStudioEnvironment(renderer);
      const scene = new THREE.Scene();

      scene.environment = envTex;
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

      // Studio lighting
      const keyLight = new THREE.DirectionalLight(0xfff5e4, 2.35);
      keyLight.position.set(180, 420, 900);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xeef3ff, 1.3);
      fillLight.position.set(-400, 120, 600);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(0xffe7b8, 1.1);
      rimLight.position.set(0, -280, -400);
      scene.add(rimLight);

      const ambient = new THREE.AmbientLight(0xffffff, 0.65);
      scene.add(ambient);

      // Face occlusion
      const occluder = new FaceOccluderMesh();
      scene.add(occluder.mesh);
      occluderRef.current = occluder;

      // Reset filters
      faceWidthFilterRef.current.reset();
      yawFilterRef.current.reset();
      pitchFilterRef.current.reset();
      rollFilterRef.current.reset();

      missingFramesRef.current = 0;

      mountEarringPair(activeSpecRef.current);

      setStatus("active");
      lastFrameTimeRef.current = performance.now();

      // Main rendering loop
      const renderLoop = (now: number) => {
        const v = videoRef.current;
        const r = rendererRef.current;
        const s = sceneRef.current;
        const c = cameraRef.current;
        const tracker = landmarkerRef.current;
        const occ = occluderRef.current;
        const rRig = rightRigRef.current;
        const lRig = leftRigRef.current;

        if (!v || !r || !s || !c || !tracker || !occ) {
          return;
        }

        const dt = Math.min(
          Math.max(
            (now - lastFrameTimeRef.current) / 1000,
            1 / 120
          ),
          0.05
        );

        lastFrameTimeRef.current = now;

        if (
          v.readyState >= 2 &&
          v.videoWidth > 0 &&
          v.videoHeight > 0
        ) {
          const w = v.videoWidth;
          const h = v.videoHeight;

          // Synchronize camera dimensions
          if (c.right !== w / 2 || c.top !== h / 2) {
            r.setSize(w, h, false);

            c.left = -w / 2;
            c.right = w / 2;
            c.top = h / 2;
            c.bottom = -h / 2;

            c.updateProjectionMatrix();
          }

          // ==========================================
          // BISeNET EAR SEGMENTATION API
          // ==========================================

          // Request an ear segmentation frame approximately every 140ms.
          // The request runs asynchronously and never blocks Three.js.
          if (
            now - lastEarRequestRef.current >= 140 &&
            !detectionInFlightRef.current
          ) {
            lastEarRequestRef.current = now;
            detectionInFlightRef.current = true;

            const capture =
              captureCanvasRef.current ??
              document.createElement("canvas");

            captureCanvasRef.current = capture;

            capture.width = w;
            capture.height = h;

            const ctx = capture.getContext("2d");

            if (ctx) {
              ctx.drawImage(v, 0, 0, w, h);

              const requestSession = detectionSessionRef.current;

              capture.toBlob(
                async (blob) => {
                  try {
                    if (!blob) return;

                    const response = await fetch(
                      "http://127.0.0.1:8001/detect",
                      {
                        method: "POST",
                        headers: {
                          "Content-Type": "image/jpeg",
                        },
                        body: blob,
                      }
                    );

                    if (!response.ok) {
                      throw new Error(
                        `Ear detector HTTP ${response.status}`
                      );
                    }

                    const result =
                      (await response.json()) as EarDetectionResponse;

                    if (
                      requestSession === detectionSessionRef.current
                    ) {
                      earDetectionRef.current = {
                        data: result,
                        receivedAt: performance.now(),
                      };
                    }
                  } catch (error) {
                    console.error(
                      "Ear segmentation error:",
                      error
                    );
                  } finally {
                    if (
                      requestSession === detectionSessionRef.current
                    ) {
                      detectionInFlightRef.current = false;
                    }
                  }
                },
                "image/jpeg",
                0.75
              );
            } else {
              detectionInFlightRef.current = false;
            }
          }

          // ==========================================
          // MEDIAPIPE HEAD POSE + THREE.JS
          // ==========================================

          if (v.currentTime !== lastVideoTimeRef.current) {
            lastVideoTimeRef.current = v.currentTime;

            const detection = tracker.detectForVideo(v, now);
            const spec = activeSpecRef.current;

            const pose = extractEarPose(
              detection.faceLandmarks?.[0],
              w,
              h,
              spec.outwardOffsetX,
              spec.dropOffsetY
            );

            const earResult = earDetectionRef.current;

            // Reject stale segmentation results
            const freshDetection =
              earResult && now - earResult.receivedAt < 700
                ? earResult.data
                : null;

            const detectedRightEar =
              freshDetection?.right_ear ?? null;

            const detectedLeftEar =
              freshDetection?.left_ear ?? null;

            if (pose && rRig && lRig) {
              missingFramesRef.current = 0;

              const faceW = faceWidthFilterRef.current.filter(
                pose.faceWidthPx,
                dt
              );

              const yaw = yawFilterRef.current.filter(
                pose.yaw,
                dt
              );

              const pitch = pitchFilterRef.current.filter(
                pose.pitch,
                dt
              );

              const roll = rollFilterRef.current.filter(
                pose.roll,
                dt
              );

              // Update face occlusion
              occ.update(
                pose.landmarks,
                w,
                h,
                faceW
              );

              // ==========================================
              // SUBJECT RIGHT EAR
              // ==========================================

              if (detectedRightEar) {
                const rightAnchorX =
                  detectedRightEar.anchor.x - w / 2;

                const rightAnchorY =
                  h / 2 - detectedRightEar.anchor.y;

                const [rx, ry, rz] =
                  rRig.posFilter.filter(
                    rightAnchorX,
                    rightAnchorY,
                    pose.rightEar.z,
                    dt
                  );

                // Scale relative to detected ear height.
                // The ratio keeps the existing catalog scale calibration.
                const rightEarRatio =
                  detectedRightEar.bbox.height /
                  Math.max(faceW * 0.3, 1);

                const rightScaleFactor = THREE.MathUtils.clamp(
                  rightEarRatio,
                  0.65,
                  1.5
                );

                const rightEarringScale =
                  faceW *
                  spec.faceWidthScale *
                  rightScaleFactor;

                thisApplyRig(
                  rRig,
                  rx,
                  ry,
                  rz,
                  -1,
                  rightEarringScale,
                  pitch,
                  yaw,
                  roll,
                  faceW,
                  dt,
                  now,
                  spec
                );

                rRig.group.visible = yaw > -1.02;
              } else {
                rRig.group.visible = false;
              }

              // ==========================================
              // SUBJECT LEFT EAR
              // ==========================================

              if (detectedLeftEar) {
                const leftAnchorX =
                  detectedLeftEar.anchor.x - w / 2;

                const leftAnchorY =
                  h / 2 - detectedLeftEar.anchor.y;

                const [lx, ly, lz] =
                  lRig.posFilter.filter(
                    leftAnchorX,
                    leftAnchorY,
                    pose.leftEar.z,
                    dt
                  );

                const leftEarRatio =
                  detectedLeftEar.bbox.height /
                  Math.max(faceW * 0.3, 1);

                const leftScaleFactor = THREE.MathUtils.clamp(
                  leftEarRatio,
                  0.65,
                  1.5
                );

                const leftEarringScale =
                  faceW *
                  spec.faceWidthScale *
                  leftScaleFactor;

                thisApplyRig(
                  lRig,
                  lx,
                  ly,
                  lz,
                  1,
                  leftEarringScale,
                  pitch,
                  yaw,
                  roll,
                  faceW,
                  dt,
                  now,
                  spec
                );

                lRig.group.visible = yaw < 1.02;
              } else {
                lRig.group.visible = false;
              }
            } else {
              missingFramesRef.current += 1;

              if (missingFramesRef.current > 6) {
                occ.mesh.visible = false;

                if (rRig) rRig.group.visible = false;
                if (lRig) lRig.group.visible = false;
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

      if (
        err instanceof DOMException &&
        err.name === "NotAllowedError"
      ) {
        setErrorMsg(
          "Camera access is needed to try on earrings in real time."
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
            : "Could not start virtual try-on. Please try again."
        );
      }
    }
  }, [mountEarringPair, stopSession]);

  // Auto-start
  useEffect(() => {
    startSession();

    return () => {
      stopSession();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Captures a mirrored snapshot */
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

      const file = new File(
        [blob],
        `${activeSpec.id}-try-on.png`,
        { type: "image/png" }
      );

      if (
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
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
  }, [
    activeSpec.id,
    activeSpec.name,
    handleDownloadSnapshot,
    shareSnapshot,
  ]);

  const onTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;

    const dx =
      e.changedTouches[0].clientX - touchStartXRef.current;

    touchStartXRef.current = null;

    if (Math.abs(dx) > 36) {
      selectEarring(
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
        ref={canvasRef}
        className="tryon-canvas"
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
              aria-label="Previous earring"
              onClick={() => selectEarring(activeIndex - 1)}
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
              {EARRING_CATALOG.map((item, idx) => {
                const offset = shortestOffset(
                  idx,
                  activeIndex,
                  EARRING_CATALOG.length
                );

                const abs = Math.abs(offset);
                const isActive = offset === 0;
                const isVisible = abs <= 2;

                const size =
                  isActive ? 66 : abs === 1 ? 48 : 38;

                const translateX =
                  offset === 0
                    ? 0
                    : offset === -1
                      ? -68
                      : offset === 1
                        ? 68
                        : offset * 62;

                const opacity =
                  isActive ? 1 : abs === 1 ? 0.96 : 0;

                const zIndex = 10 - abs;

                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={`Try on ${item.name}`}
                    className={`carousel-thumb-btn ${
                      isActive ? "is-active" : ""
                    }`}
                    onClick={() => selectEarring(idx)}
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
                    {thumbnails[item.id] && (
                      <img
                        src={thumbnails[item.id]}
                        alt={item.name}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="carousel-arrow next"
              aria-label="Next earring"
              onClick={() => selectEarring(activeIndex + 1)}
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
            aria-label="Earring styles"
          >
            {EARRING_CATALOG.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={idx === activeIndex}
                aria-label={item.name}
                className={`carousel-dot ${
                  idx === activeIndex ? "active" : ""
                }`}
                onClick={() => selectEarring(idx)}
              />
            ))}
          </div>
        </div>
      )}

      {status === "loading" && (
        <div className="tryon-loader">
          <div className="loader-ring" />
          <div className="loader-text">
            Preparing virtual try-on…
          </div>
        </div>
      )}

      {(status === "closed" || status === "error") && (
        <div className="closed-overlay">
          <div className="closed-preview-pair">
            {thumbnails[activeSpec.id] && (
              <img
                src={thumbnails[activeSpec.id]}
                alt={activeSpec.name}
              />
            )}
          </div>

          <h1 className="closed-title">
            Virtual Earring Try-On
          </h1>

          <p className="closed-subtitle">
            {status === "error"
              ? errorMsg
              : "Experience real-time 3D earrings with natural movement, head-turn depth, and studio reflections."}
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
                {thumbnails[activeSpec.id] && (
                  <img
                    src={thumbnails[activeSpec.id]}
                    alt={activeSpec.name}
                  />
                )}
              </div>

              <div>
                <div className="product-collection">
                  {activeSpec.collection}
                </div>
                <div className="product-name">
                  {activeSpec.name}
                </div>
                <div className="product-price">
                  {activeSpec.price}
                </div>
              </div>
            </div>

            <p className="product-desc">
              {activeSpec.description}
            </p>

            <div className="product-specs">
              <div className="spec-box">
                <div className="spec-label">Metal</div>
                <div className="spec-val">
                  {activeSpec.metal}
                </div>
              </div>

              <div className="spec-box">
                <div className="spec-label">Stone</div>
                <div className="spec-val">
                  {activeSpec.stone}
                </div>
              </div>

              <div className="spec-box">
                <div className="spec-label">Weight</div>
                <div className="spec-val">
                  {activeSpec.weight}
                </div>
              </div>

              <div className="spec-box">
                <div className="spec-label">Dimensions</div>
                <div className="spec-val">
                  {activeSpec.dimensions}
                </div>
              </div>
            </div>

            <button
              type="button"
              className="sheet-primary-btn"
              onClick={() => {
                setBuyModalOpen(false);
                showToast(
                  `Added ${activeSpec.name} to bag`
                );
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
              {activeSpec.name}
            </div>

            <div className="snapshot-preview">
              <img
                src={shareSnapshot}
                alt="Virtual try-on snapshot"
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

/**
 * Applies the existing 3D earring pose and hanging physics.
 * Kept outside the component so the rendering code stays reusable.
 */
function thisApplyRig(
  rig: EarRig,
  x: number,
  y: number,
  z: number,
  sideSign: number,
  earringScale: number,
  pitch: number,
  yaw: number,
  roll: number,
  faceW: number,
  dt: number,
  now: number,
  spec: EarringSpec
) {
  rig.group.visible = true;
  rig.group.position.set(x, y, z);
  rig.group.scale.setScalar(earringScale);

  rig.built.fixture.rotation.set(
    pitch * 0.65,
    yaw * 0.85,
    roll
  );

  if (spec.hasPendulum) {
    const swing = stepPendulum(
      rig.pendulum,
      x,
      y,
      faceW,
      yaw,
      dt,
      spec.pendulumStiffness,
      spec.pendulumDamping,
      spec.swingGain,
      spec.maxSwingRad
    );

    rig.built.drop.rotation.set(
      pitch * 0.14 + swing.angleX,
      yaw * 0.72 + sideSign * 0.08,
      swing.angleZ
    );

    if (rig.built.secondaryDrops.length > 0) {
      const t = now * 0.001;

      rig.built.secondaryDrops.forEach((sub, idx) => {
        const lag = (idx - 1) * 0.14;

        sub.rotation.z =
          -swing.angleZ * 0.28 +
          Math.sin(t * 2.2 + idx * 1.1) * 0.012 +
          rig.pendulum.velZ * (0.045 + lag * 0.03);

        sub.rotation.x = swing.angleX * 0.22;
      });
    }
  } else {
    rig.built.drop.rotation.set(
      pitch * 0.65,
      yaw * 0.85,
      roll
    );
  }
}
