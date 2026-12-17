# le-mans-ultimate-paint-booth
A livery editing tool for Le Mans Ultimate

## Showroom link

Sends the livery straight into LMU (`UserData\Liveries`), re-sends on every save from your paint program, and shows the game window in the app. See [docs/showroom-link.md](docs/showroom-link.md). Needs Chrome or Edge.

## 3D preview

Paints a car mesh (`.glb`) with `customskin.tga` and applies `customskin_region.tga` finishes.

```bash
npm install
npm run dev
```

Drop a `.glb`, `customskin.tga` and `customskin_region.tga` on the page. Meshes are not included and must never be committed; see [docs/car-models.md](docs/car-models.md) for where they come from and how to prepare them. To test without game data, run `python scripts/make-test-assets.py` and open `/?model=/models/test/test_car.glb&livery=/models/test/customskin.tga&region=/models/test/customskin_region.tga`.
