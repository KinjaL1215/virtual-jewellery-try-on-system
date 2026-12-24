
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
  EARRING_CATALOG,
  type EarringSpec,
} from "../earrings/catalog";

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

/* =========================================================
   TYPES
========================================================= */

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
  confidence?: number;
}

interface EarDetectionResponse {
  width: number;
  height: number;
  left_ear: DetectedEar | null;
  right_ear: DetectedEar | null;
}

interface EarPoseSnapshot {
  width: number;
  height: number;
  faceWidthPx: number;
  rightEar: THREE.Vector3;
  leftEar: THREE.Vector3;
  rightVec: THREE.Vector3;
  upVec: THREE.Vector3;
}

interface EarCalibration {
  offsetRight: number;
  offsetUp: number;
  scaleFactor: number;
  updatedAt: number;
}

interface EarRig {
  group: THREE.Group;
  built: BuiltEarring;
  posFilter: Vec3OneEuroFilter;
  offsetRightFilter: OneEuroFilter;
  offsetUpFilter: OneEuroFilter;
  scaleFactorFilter: OneEuroFilter;
  pendulum: ReturnType<typeof createPendulumState>;
  wasVisible: boolean;
  lastAnchor: THREE.Vector3 | null;
}

/* =========================================================
   HELPERS
========================================================= */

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

function isPlausibleEar(
  ear: DetectedEar | null,
  imageWidth: number,
  imageHeight: number
): ear is DetectedEar {
  if (!ear) return false;

  const { x, y, width, height } = ear.bbox;
  const ratio = width / Math.max(height, 1);
  const minW = Math.max(10, imageWidth * 0.012);
  const maxW = imageWidth * 0.22;
  const minH = Math.max(22, imageHeight * 0.04);
  const maxH = imageHeight * 0.36;

  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    Number.isFinite(ear.anchor.x) &&
    Number.isFinite(ear.anchor.y) &&
    Number.isFinite(ear.area) &&
    (ear.confidence === undefined || ear.confidence >= 0.35) &&
    width >= minW &&
    width <= maxW &&
    height >= minH &&
    height <= maxH &&
    ratio >= 0.16 &&
    ratio <= 0.92 &&
    ear.area >= 120 &&
    ear.anchor.x >= 0 &&
    ear.anchor.y >= 0
  );
}

/**
 * Spatially matches BiSeNet segmented ears to the MediaPipe 3D ear estimate
 * so left/right class flips during head turns never swap earrings, and
 * computes a bounded head-local correction offset + ear height scale factor.
 */
function matchEarCalibration(
  candidates: Array<DetectedEar | null>,
  respWidth: number,
  respHeight: number,
  targetEar: THREE.Vector3,
  snapshot: EarPoseSnapshot,
  now: number
): EarCalibration | null {
  const sx = snapshot.width / Math.max(respWidth, 1);
  const sy = snapshot.height / Math.max(respHeight, 1);
  const maxMatchDist = snapshot.faceWidthPx * 0.38;

  let bestEar: DetectedEar | null = null;
  let bestDist = Infinity;
  let bestX = 0;
  let bestY = 0;

  for (const cand of candidates) {
    if (!isPlausibleEar(cand, respWidth, respHeight)) continue;
    const threeX = cand.anchor.x * sx - snapshot.width / 2;
    const threeY = snapshot.height / 2 - cand.anchor.y * sy;
    const dist = Math.hypot(threeX - targetEar.x, threeY - targetEar.y);
    if (dist < maxMatchDist && dist < bestDist) {
      bestDist = dist;
      bestEar = cand;
      bestX = threeX;
      bestY = threeY;
    }
  }

  if (!bestEar) return null;

  const dx = bestX - targetEar.x;
  const dy = bestY - targetEar.y;
  const maxOffset = snapshot.faceWidthPx * 0.14;

  const rawOffsetRight = dx * snapshot.rightVec.x + dy * snapshot.rightVec.y;
  const rawOffsetUp = dx * snapshot.upVec.x + dy * snapshot.upVec.y;

  const mappedHeight = bestEar.bbox.height * sy;
  const earRatio = mappedHeight / Math.max(snapshot.faceWidthPx * 0.28, 1);

  return {
    offsetRight: THREE.MathUtils.clamp(rawOffsetRight, -maxOffset, maxOffset),
    offsetUp: THREE.MathUtils.clamp(rawOffsetUp, -maxOffset, maxOffset),
    scaleFactor: THREE.MathUtils.clamp(earRatio, 0.78, 1.28),
    updatedAt: now,
  };
}

/* =========================================================
   MAIN COMPONENT
========================================================= */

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

  /* Ear detection API */

  const earCalibrationRef = useRef<{
    right: EarCalibration | null;
    left: EarCalibration | null;
  }>({
    right: null,
    left: null,
  });

  const latestPoseSnapshotRef = useRef<EarPoseSnapshot | null>(null);

  const detectionInFlightRef = useRef(false);
  const lastEarRequestRef = useRef(0);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectionSessionRef = useRef(0);

  /* Filters */

  const faceWidthFilterRef = useRef(
    new OneEuroFilter(1.6, 0.06, 1.0)
  );

  const yawFilterRef = useRef(
    new AngleOneEuroFilter(1.6, 0.07, 1.0)
  );

  const pitchFilterRef = useRef(
    new AngleOneEuroFilter(1.6, 0.07, 1.0)
  );

  const rollFilterRef = useRef(
    new AngleOneEuroFilter(1.8, 0.08, 1.0)
  );

  const missingFramesRef = useRef(0);

  /* UI state */

  const [activeIndex, setActiveIndex] = useState(0);

  const activeSpecRef = useRef<EarringSpec>(
    EARRING_CATALOG[0]
  );

  const [thumbnails, setThumbnails] = useState<
    Record<string, string>
  >({});

  const [status, setStatus] = useState<
    "loading" | "active" | "closed" | "error"
  >("loading");

  const [errorMsg, setErrorMsg] = useState("");
  const [buyModalOpen, setBuyModalOpen] = useState(false);
  const [shareSnapshot, setShareSnapshot] = useState<string | null>(
    null
  );

  const [flashKey, setFlashKey] = useState(0);
  const [toast, setToast] = useState("");

  const touchStartXRef = useRef<number | null>(null);

  const activeSpec = EARRING_CATALOG[activeIndex];

  /* =========================================================
     TOAST
  ========================================================= */

  const showToast = useCallback((msg: string) => {
    setToast(msg);

    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? "" : curr));
    }, 2200);
  }, []);

  /* =========================================================
     MOUNT 3D EARRING PAIR
  ========================================================= */

  const mountEarringPair = useCallback(
    (spec: EarringSpec) => {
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
            obj.renderOrder = 2;
          }
        });

        group.add(built.root);

        group.visible = false;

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
            : new Vec3OneEuroFilter(2.1, 0.085, 1.0),
          offsetRightFilter: prev
            ? prev.offsetRightFilter
            : new OneEuroFilter(0.85, 0.015, 1.0),
          offsetUpFilter: prev
            ? prev.offsetUpFilter
            : new OneEuroFilter(0.85, 0.015, 1.0),
          scaleFactorFilter: prev
            ? prev.scaleFactorFilter
            : new OneEuroFilter(0.9, 0.02, 1.0),
          pendulum,
          wasVisible: prev ? prev.wasVisible : false,
          lastAnchor: prev ? prev.lastAnchor : null,
        };
      };

      rightRigRef.current = replaceRig(
        rightRigRef.current,
        true
      );

      leftRigRef.current = replaceRig(
        leftRigRef.current,
        false
      );
    },
    []
  );

  /* =========================================================
     SELECT EARRING
  ========================================================= */

  const selectEarring = useCallback(
    (idx: number) => {
      const nextIdx = wrapIndex(
        idx,
        EARRING_CATALOG.length
      );

      setActiveIndex(nextIdx);

      const spec = EARRING_CATALOG[nextIdx];

      activeSpecRef.current = spec;

      mountEarringPair(spec);
    },
    [mountEarringPair]
  );

  /* =========================================================
     THUMBNAILS
  ========================================================= */

  useEffect(() => {
    try {
      const rendered = renderEarringThumbnails(
        EARRING_CATALOG
      );

      setThumbnails(rendered);
    } catch (error) {
      console.warn("Thumbnail rendering unavailable:", error);
    }
  }, []);

  /* =========================================================
     KEYBOARD NAVIGATION
  ========================================================= */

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
  }, [
    activeIndex,
    buyModalOpen,
    selectEarring,
    shareSnapshot,
    status,
  ]);

  /* =========================================================
     STOP SESSION
  ========================================================= */

  const stopSession = useCallback(() => {
    detectionSessionRef.current += 1;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current
        .getTracks()
        .forEach((track) => track.stop());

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

    earCalibrationRef.current = {
      right: null,
      left: null,
    };
    latestPoseSnapshotRef.current = null;

    detectionInFlightRef.current = false;
    lastEarRequestRef.current = 0;
    captureCanvasRef.current = null;
  }, []);

  /* =========================================================
     START SESSION
  ========================================================= */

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

      if (
        currentSession !== detectionSessionRef.current
      ) {
        stream.getTracks().forEach((track) => track.stop());
        landmarker.close();
        return;
      }

      streamRef.current = stream;
      landmarkerRef.current = landmarker;

      video.srcObject = stream;

      await video.play();

      if (
        currentSession !== detectionSessionRef.current
      ) {
        return;
      }

      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;

      /* Three.js renderer */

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

      /* Studio lighting */

      const keyLight = new THREE.DirectionalLight(
        0xfff5e4,
        2.35
      );

      keyLight.position.set(180, 420, 900);
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(
        0xeef3ff,
        1.3
      );

      fillLight.position.set(-400, 120, 600);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(
        0xffe7b8,
        1.1
      );

      rimLight.position.set(0, -280, -400);
      scene.add(rimLight);

      const ambient = new THREE.AmbientLight(
        0xffffff,
        0.65
      );

      scene.add(ambient);

      /* Face occlusion */

      const occluder = new FaceOccluderMesh();

      scene.add(occluder.mesh);

      occluderRef.current = occluder;

      /* Reset tracking */

      faceWidthFilterRef.current.reset();
      yawFilterRef.current.reset();
      pitchFilterRef.current.reset();
      rollFilterRef.current.reset();

      missingFramesRef.current = 0;

      earCalibrationRef.current = {
        right: null,
        left: null,
      };
      latestPoseSnapshotRef.current = null;

      mountEarringPair(activeSpecRef.current);

      setStatus("active");

      lastFrameTimeRef.current = performance.now();

      /* =====================================================
         MAIN RENDER LOOP
      ===================================================== */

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

          /* Keep renderer and camera synchronized */

          if (
            c.right !== w / 2 ||
            c.top !== h / 2
          ) {
            r.setSize(w, h, false);

            c.left = -w / 2;
            c.right = w / 2;
            c.top = h / 2;
            c.bottom = -h / 2;

            c.updateProjectionMatrix();
          }

          /* =================================================
             BISeNet EAR DETECTION (180ms background refine)
          ================================================= */

          if (
            now - lastEarRequestRef.current >= 160 &&
            !detectionInFlightRef.current &&
            latestPoseSnapshotRef.current
          ) {
            lastEarRequestRef.current = now;
            detectionInFlightRef.current = true;

            const capture =
              captureCanvasRef.current ??
              document.createElement("canvas");

            captureCanvasRef.current = capture;

            const sendW = Math.min(w, 640);
            const sendH = Math.max(1, Math.round((h * sendW) / w));
            capture.width = sendW;
            capture.height = sendH;

            const ctx = capture.getContext("2d");

            if (ctx) {
              ctx.drawImage(v, 0, 0, sendW, sendH);

              const requestSession =
                detectionSessionRef.current;
              const poseSnap = latestPoseSnapshotRef.current;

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
                      requestSession ===
                        detectionSessionRef.current &&
                      result.width > 0 &&
                      result.height > 0
                    ) {
                      const candidates = [
                        result.left_ear,
                        result.right_ear,
                      ];
                      const updatedAt = performance.now();

                      const rightCal = matchEarCalibration(
                        candidates,
                        result.width,
                        result.height,
                        poseSnap.rightEar,
                        poseSnap,
                        updatedAt
                      );
                      if (rightCal) {
                        earCalibrationRef.current.right = rightCal;
                      }

                      const leftCal = matchEarCalibration(
                        candidates,
                        result.width,
                        result.height,
                        poseSnap.leftEar,
                        poseSnap,
                        updatedAt
                      );
                      if (leftCal) {
                        earCalibrationRef.current.left = leftCal;
                      }
                    }
                  } catch (error) {
                    console.error(
                      "Ear segmentation error:",
                      error
                    );
                  } finally {
                    if (
                      requestSession ===
                      detectionSessionRef.current
                    ) {
                      detectionInFlightRef.current = false;
                    }
                  }
                },
                "image/jpeg",
                0.78
              );
            } else {
              detectionInFlightRef.current = false;
            }
          }

          /* =================================================
             MEDIAPIPE + HYBRID EAR TRACKING (60 FPS)
          ================================================= */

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

            if (pose && rRig && lRig) {
              missingFramesRef.current = 0;

              latestPoseSnapshotRef.current = {
                width: w,
                height: h,
                faceWidthPx: pose.faceWidthPx,
                rightEar: new THREE.Vector3(
                  pose.rightEar.x,
                  pose.rightEar.y,
                  pose.rightEar.z
                ),
                leftEar: new THREE.Vector3(
                  pose.leftEar.x,
                  pose.leftEar.y,
                  pose.leftEar.z
                ),
                rightVec: pose.rightVec.clone(),
                upVec: pose.upVec.clone(),
              };

              const faceW =
                faceWidthFilterRef.current.filter(
                  pose.faceWidthPx,
                  dt
                );

              const yaw =
                yawFilterRef.current.filter(
                  pose.yaw,
                  dt
                );

              const pitch =
                pitchFilterRef.current.filter(
                  pose.pitch,
                  dt
                );

              const roll =
                rollFilterRef.current.filter(
                  pose.roll,
                  dt
                );

              /* Face occlusion */

              occ.update(
                pose.landmarks,
                w,
                h,
                faceW
              );

              const updateEarSide = (
                rig: EarRig,
                baseEar: { x: number; y: number; z: number },
                calibration: EarCalibration | null,
                sideSign: number,
                isVisible: boolean
              ) => {
                if (!isVisible) {
                  rig.group.visible = false;
                  rig.wasVisible = false;
                  rig.lastAnchor = null;
                  return;
                }

                const calFresh =
                  calibration && now - calibration.updatedAt < 1800
                    ? calibration
                    : null;

                const targetOffR = calFresh ? calFresh.offsetRight : 0;
                const targetOffU = calFresh ? calFresh.offsetUp : 0;
                const targetScale = calFresh ? calFresh.scaleFactor : 1;

                const offR = rig.offsetRightFilter.filter(targetOffR, dt);
                const offU = rig.offsetUpFilter.filter(targetOffU, dt);
                const scaleFactor = THREE.MathUtils.clamp(
                  rig.scaleFactorFilter.filter(targetScale, dt),
                  0.78,
                  1.28
                );

                let anchorX =
                  baseEar.x +
                  pose.rightVec.x * offR +
                  pose.upVec.x * offU;
                let anchorY =
                  baseEar.y +
                  pose.rightVec.y * offR +
                  pose.upVec.y * offU;
                let anchorZ = baseEar.z;

                if (!rig.wasVisible) {
                  rig.posFilter.reset();
                  resetPendulumState(rig.pendulum);
                  rig.lastAnchor = new THREE.Vector3(
                    anchorX,
                    anchorY,
                    anchorZ
                  );
                } else if (rig.lastAnchor) {
                  const dx = anchorX - rig.lastAnchor.x;
                  const dy = anchorY - rig.lastAnchor.y;
                  const stepDist = Math.hypot(dx, dy);
                  const maxStep = faceW * 0.25;
                  if (stepDist > maxStep) {
                    const clampRatio = maxStep / stepDist;
                    anchorX = rig.lastAnchor.x + dx * clampRatio;
                    anchorY = rig.lastAnchor.y + dy * clampRatio;
                  }
                  rig.lastAnchor.set(anchorX, anchorY, anchorZ);
                }

                const [fx, fy, fz] = rig.posFilter.filter(
                  anchorX,
                  anchorY,
                  anchorZ,
                  dt
                );

                const earringScale =
                  faceW * spec.faceWidthScale * scaleFactor;

                thisApplyRig(
                  rig,
                  fx,
                  fy,
                  fz,
                  sideSign,
                  earringScale,
                  pitch,
                  yaw,
                  roll,
                  faceW,
                  dt,
                  now,
                  spec
                );

                rig.wasVisible = true;
              };

              /* Subject RIGHT ear (independent tracking) */
              updateEarSide(
                rRig,
                pose.rightEar,
                earCalibrationRef.current.right,
                -1,
                yaw > -1.02
              );

              /* Subject LEFT ear (independent tracking) */
              updateEarSide(
                lRig,
                pose.leftEar,
                earCalibrationRef.current.left,
                1,
                yaw < 1.02
              );
            } else {
              missingFramesRef.current += 1;
              latestPoseSnapshotRef.current = null;

              if (missingFramesRef.current > 6) {
                occ.mesh.visible = false;

                if (rRig) {
                  rRig.group.visible = false;
                  rRig.wasVisible = false;
                  rRig.lastAnchor = null;
                }
                if (lRig) {
                  lRig.group.visible = false;
                  lRig.wasVisible = false;
                  lRig.lastAnchor = null;
                }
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
        setErrorMsg(
          "No camera was detected on this device."
        );
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Could not start virtual try-on. Please try again."
        );
      }
    }
  }, [mountEarringPair, stopSession]);

  /* =========================================================
     AUTO START
  ========================================================= */

  useEffect(() => {
    startSession();

    return () => {
      stopSession();
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* =========================================================
     SNAPSHOT
  ========================================================= */

  const handleShareSnapshot = useCallback(() => {
    const video = videoRef.current;
    const glCanvas = canvasRef.current;

    if (
      !video ||
      !glCanvas ||
      video.videoWidth === 0
    ) {
      return;
    }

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

  /* =========================================================
     DOWNLOAD SNAPSHOT
  ========================================================= */

  const handleDownloadSnapshot = useCallback(() => {
    if (!shareSnapshot) return;

    const a = document.createElement("a");

    a.href = shareSnapshot;
    a.download = `${activeSpec.id}-try-on.png`;

    a.click();

    showToast("Photo saved to device");
  }, [activeSpec.id, shareSnapshot, showToast]);

  /* =========================================================
     NATIVE SHARE
  ========================================================= */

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
      // Fall back to download.
    }

    handleDownloadSnapshot();
  }, [
    activeSpec.id,
    activeSpec.name,
    handleDownloadSnapshot,
    shareSnapshot,
  ]);

  /* =========================================================
     TOUCH CAROUSEL
  ========================================================= */

  const onTouchStart = (e: TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (touchStartXRef.current === null) return;

    const dx =
      e.changedTouches[0].clientX -
      touchStartXRef.current;

    touchStartXRef.current = null;

    if (Math.abs(dx) > 36) {
      selectEarring(
        dx < 0
          ? activeIndex + 1
          : activeIndex - 1
      );
    }
  };

  /* =========================================================
     UI
  ========================================================= */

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
        <div
          key={flashKey}
          className="flash-overlay"
        />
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
              onClick={() =>
                selectEarring(activeIndex - 1)
              }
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
              aria-label="Next earring"
              onClick={() =>
                selectEarring(activeIndex + 1)
              }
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
        <div className="tryon-toast">
          {toast}
        </div>
      )}
    </main>
  );
}

/* =========================================================
   3D RIG + EARRING PHYSICS
========================================================= */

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
