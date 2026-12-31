# Jewellery try-on
Needs Node.js 22+, a modern browser and internet access (tracking library and models load from jsDelivr and Google).

    npm test     # placement math
    npm start    # then open the http://localhost address it prints

Cameras only work on localhost or HTTPS. To deploy, upload the folder to any static host.
Camera frames and photos are processed in the browser and are not uploaded by this code.

## Jewellery images
Plain, evenly lit background (it is removed and cropped automatically) or a transparent PNG.
Whole rings and bangles: stone or front detail should be in the lower half, because the upper half is hidden.
Earrings: one earring, hook at top centre. Necklaces: full width, chain ends at the top.

## Limits
2D overlay, one hand and one face. Earlobe and collarbone positions are estimates; use the sliders.
No finger or hair occlusion beyond drawing only the front of bands. No real-size measurement.