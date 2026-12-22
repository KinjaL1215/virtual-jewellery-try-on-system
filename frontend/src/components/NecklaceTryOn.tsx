import { useEffect, useRef, useState } from "react";
import {
  FilesetResolver,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";

const API_BASE = "http://127.0.0.1:8000";
const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const POSE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

export default function NecklaceTryOn() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationRef = useRef<number | null>(null);
  const necklaceRef = useRef<HTMLImageElement | null>(null);

  const [cameraOn, setCameraOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Prepare the necklace image first.");
  const [scale, setScale] = useState(0.9);
  const [error, setError] = useState("");

  useEffect(() => {
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function prepareNecklace() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/jewellery/jwe1.webp");
      if (!response.ok) throw new Error("Could not load public/jewellery/jwe1.webp");
      const blob = await response.blob();
      const form = new FormData();
      form.append("file", blob, "jwe1.webp");

      const result = await fetch(`${API_BASE}/api/necklace/process`, {
        method: "POST",
        body: form,
      });
      if (!result.ok) {
        const body = await result.json().catch(() => ({}));
        throw new Error(body.detail || "Backend could not process the necklace.");
      }
      const data: { url: string } = await result.json();

      const image = new Image();
      image.src = `${API_BASE}${data.url}?t=${Date.now()}`;
      await image.decode();
      necklaceRef.current = image;
      setStatus("Necklace processed. Start the camera.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Necklace processing failed.");
    } finally {
      setBusy(false);
    }
  }

  async function startCamera() {
    setError("");
    try {
      if (!necklaceRef.current) {
        throw new Error("Click Process Necklace before starting the camera.");
      }
      setBusy(true);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) throw new Error("Video element not ready.");
      video.srcObject = stream;
      await video.play();

      const vision = await FilesetResolver.forVisionTasks(WASM_URL);
      landmarkerRef.current = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: POSE_MODEL, delegate: "CPU" },
        runningMode: "VIDEO",
        numPoses: 1,
      });

      setCameraOn(true);
      setStatus("Camera running. Face the camera and keep both shoulders visible.");
      setBusy(false);
      drawFrame();
    } catch (e) {
      stopCamera();
      setBusy(false);
      setError(e instanceof Error ? e.message : "Could not start camera.");
    }
  }

  function stopCamera() {
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  }

  function drawFrame() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const necklace = necklaceRef.current;
    const tracker = landmarkerRef.current;

    if (!video || !canvas || !necklace || !tracker) {
      animationRef.current = requestAnimationFrame(drawFrame);
      return;
    }

    if (video.readyState >= 2 && video.videoWidth > 0) {
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);

      const result = tracker.detectForVideo(video, performance.now());
      const pose = result.landmarks[0];

      if (pose) {
        // MediaPipe Pose: 11 = left shoulder, 12 = right shoulder.
        const left = pose[11];
        const right = pose[12];
        const visible = (left.visibility ?? 0) > 0.35 && (right.visibility ?? 0) > 0.35;

        if (visible) {
          const lx = left.x * w;
          const ly = left.y * h;
          const rx = right.x * w;
          const ry = right.y * h;
          const shoulderWidth = Math.hypot(rx - lx, ry - ly);
          const centerX = (lx + rx) / 2;
          const centerY = (ly + ry) / 2;

          // Approximate necklace width and collarbone placement.
          const drawWidth = shoulderWidth * scale;
          const ratio = necklace.height / necklace.width;
          const drawHeight = drawWidth * ratio;
          const y = centerY + shoulderWidth * 0.035;

          ctx.drawImage(
            necklace,
            centerX - drawWidth / 2,
            y - drawHeight * 0.35,
            drawWidth,
            drawHeight
          );
        }
      }
    }

    animationRef.current = requestAnimationFrame(drawFrame);
  }

  return (
    <main style={{ maxWidth: 850, margin: "24px auto", padding: 16, fontFamily: "Arial, sans-serif" }}>
      <h2>Necklace Virtual Try-On</h2>
      <p>{status}</p>

      <div style={{ position: "relative", width: "100%", aspectRatio: "16 / 9", background: "#171717", borderRadius: 12, overflow: "hidden" }}>
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" }}
        />
        <canvas
          ref={canvasRef}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)", pointerEvents: "none" }}
        />
        {!cameraOn && (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "white" }}>
            Camera preview
          </div>
        )}
      </div>

      <label style={{ display: "block", margin: "18px 0" }}>
        Necklace size: {scale.toFixed(2)}x
        <input
          type="range"
          min="0.55"
          max="1.25"
          step="0.05"
          value={scale}
          onChange={(e) => setScale(Number(e.target.value))}
          style={{ display: "block", width: "100%" }}
        />
      </label>

      {error && <p style={{ color: "crimson" }}>{error}</p>}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button disabled={busy} onClick={prepareNecklace}>
          {busy ? "Processing..." : "1. Process Necklace"}
        </button>
        <button disabled={busy || cameraOn} onClick={startCamera}>
          2. Start Camera
        </button>
        <button disabled={!cameraOn} onClick={stopCamera}>
          Stop Camera
        </button>
      </div>
      <p style={{ fontSize: 13, color: "#666" }}>
        First prototype: necklace placement is estimated from shoulder landmarks.
        Adjust the size slider for your camera distance.
      </p>
    </main>
  );
}
