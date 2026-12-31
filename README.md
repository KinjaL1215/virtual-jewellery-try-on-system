# Aurum — Fine Jewellery Storefront & Virtual Try-On

A Candere-style fine jewellery web app with a **Python FastAPI backend** (`backend/`) and a **vanilla HTML/CSS/JS frontend** (`frontend/`), with the original Node.js reference kept in `aurum/`.

## Folder Structure

```text
aurum-tryon-v14/
├── backend/                  # Python FastAPI server + .venv
│   ├── app/
│   │   ├── main.py           # REST API + serves ../frontend/
│   │   ├── config.py         # Environment config (.env supported)
│   │   └── services/
│   │       ├── catalog.py    # Persistent catalog + silent background 3D builder
│   │       ├── image_ops.py  # U2-Net ONNX cutout, studio flood-fill, ring/earring prep
│   │       ├── mesh_ops.py   # Server-side image-to-3D GLB generator (SciPy + Trimesh)
│   │       ├── geometry_ops.py # Hand/face/pose placement math
│   │       └── tripo.py      # Optional Tripo AI v3 image-to-3D proxy
│   ├── data/                 # Uploaded images, cutouts, generated .glb & catalog.json
│   ├── models/u2netp.onnx    # Local U2-Net small model (Apache-2.0)
│   ├── tests/                # Python unittest suite
│   ├── .venv/                # Python virtual environment
│   ├── .gitignore
│   ├── requirements.txt
│   └── run.py
├── frontend/                 # Vanilla HTML/CSS/ES Modules web app
│   ├── index.html
│   ├── css/styles.css
│   ├── js/
│   └── vendor/three/         # Vendored Three.js 0.170.0
└── aurum/                    # Original legacy Node.js project (restored)
```

## How to Run

```powershell
cd D:\DL\aurum-tryon-v14\backend
.\.venv\Scripts\Activate.ps1
python run.py
```

Open **http://127.0.0.1:8000** in your browser.

### Optional: Run Backend Tests

```powershell
cd D:\DL\aurum-tryon-v14\backend
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```
