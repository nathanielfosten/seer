# Emberline — Wildfire Behavior & Tactical Command Trainer

Interactive wildfire spread simulation and tactical firefighting trainer built with React, TypeScript, Vite, and Mapbox GL JS.

## Local Development

```bash
npm install
npm run dev
```

## Deploying to CloudCannon

1. Connect this repository in **CloudCannon**.
2. Set the build configuration:
   - **Install command:** `npm install`
   - **Build command:** `npm run build`
   - **Output path:** `dist`
3. Add your Mapbox public token in **Site Settings → Builds → Environment Variables**:
   - **Key:** `VITE_MAPBOX_TOKEN`
   - **Value:** `pk.eyJ...` (your public Mapbox access token)
4. Trigger a build — Emberline automatically activates Mapbox Satellite Streets, Outdoors Topo, Dark Tactical, and 3D DEM terrain elevation sampling whenever `VITE_MAPBOX_TOKEN` is present.
