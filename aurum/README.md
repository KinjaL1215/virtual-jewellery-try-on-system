# Aurum: image-to-3D jewellery studio

## Run
Needs Node.js 22+.

    npm install
    npm start          # open http://localhost:3000

Optional AI reconstruction (paid Tripo API credits, image is sent to Tripo):

    TRIPO_API_KEY=your_key npm start

TRIPO_MODEL and TRIPO_BASE override the model and API address. In PowerShell set `$env:TRIPO_API_KEY` first.

Tests: `npx playwright install chromium`, then `npm test` (ports 4100 and 4101 must be free).

## Try it on
Build a model, then press **Try it on me**. It opens `tryon/` with that model in ring, earrings, necklace or bracelet mode.
Start the camera or choose a photo. Body tracking loads from jsDelivr and Google, so it needs internet.

## What was investigated
From Tripo's public home page and API docs only; REA/Ghidra did not analyze the live site.
- Studio is a Nuxt (Vue) web app. It advertises generation, segmentation, texturing, rigging and retopology.
- API flow: POST /files, POST /generation/image-to-model, poll GET /tasks/{id}, download the model.
- Their model and server code are private and are not reproduced here.

## Design
Plain HTML + Three.js in the browser; a small Node server keeps the API key out of the page.
Image -> mask -> distance field -> relief mesh, split into metal and gem parts -> jewellery template.

## Limits
- Local mode is a symmetric relief (front mirrored to back), not true 3D reconstruction. Ring and bracelet
  put the image on a generated band. Use a plain or transparent background.
- Gems are detected by colour, so check gold/red areas and reassign materials by hand.
- Editing is per part (move, rotate, resize, thickness, smooth). No vertex sculpting.
- Materials have no image textures. Gem transmission looks different in other viewers; OBJ keeps shape only.
- Try-on is manual placement over a camera or photo, with no hand, ear or neck tracking.
- Exports use scene units, not millimetres, and are not checked for 3D printing or casting.