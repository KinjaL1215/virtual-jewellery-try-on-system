import { useState } from "react";
import RingCameraTryOn from "./components/RingCameraTryOn";
import EarringTryOn from "./components/EarringTryOn";
import NecklaceTryOn from "./components/NecklaceTryOn";

type TryOnView = "ring" | "earring" | "necklace";

function App() {
  const [view, setView] = useState<TryOnView>("ring");

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0f1014",
        color: "#f4f5f7",
      }}
    >
      <nav
        aria-label="Jewellery try-on mode"
        style={{
          display: "flex",
          justifyContent: "center",
          gap: 8,
          padding: "12px 16px 0",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          background: "#13151c",
        }}
      >
        <button
          onClick={() => setView("ring")}
          style={{
            background: "transparent",
            border: "none",
            borderBottom:
              view === "ring" ? "2px solid #dfba69" : "2px solid transparent",
            color: view === "ring" ? "#f4f5f7" : "#8b92a2",
            padding: "8px 16px 10px",
            fontSize: "0.9rem",
            fontWeight: view === "ring" ? 600 : 500,
            cursor: "pointer",
          }}
        >
          Ring Try-On
        </button>
        <button
          onClick={() => setView("earring")}
          style={{
            background: "transparent",
            border: "none",
            borderBottom:
              view === "earring" ? "2px solid #dfba69" : "2px solid transparent",
            color: view === "earring" ? "#f4f5f7" : "#8b92a2",
            padding: "8px 16px 10px",
            fontSize: "0.9rem",
            fontWeight: view === "earring" ? 600 : 500,
            cursor: "pointer",
          }}
        >
          Earring Try-On
        </button>
        <button
          onClick={() => setView("necklace")}
          style={{
            background: "transparent",
            border: "none",
            borderBottom:
              view === "necklace"
                ? "2px solid #dfba69"
                : "2px solid transparent",
            color: view === "necklace" ? "#f4f5f7" : "#8b92a2",
            padding: "8px 16px 10px",
            fontSize: "0.9rem",
            fontWeight: view === "necklace" ? 600 : 500,
            cursor: "pointer",
          }}
        >
          Necklace Try-On (Legacy)
        </button>
      </nav>

      {view === "ring" ? (
        <RingCameraTryOn />
      ) : view === "earring" ? (
        <EarringTryOn />
      ) : (
        <NecklaceTryOn />
      )}
    </div>
  );
}

export default App;
