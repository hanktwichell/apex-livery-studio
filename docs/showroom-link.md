# Showroom link

Uses LMU itself as the 3D preview. The app writes your livery into the game's custom livery slot, asks the showroom to reload, and shows the game window beside the 3D view.

## Requirements

- Chrome or Edge. Writing into the game folder and picking up saves use the File System Access API. Other browsers download the two files instead.
- `npm run dev` (or `npm run preview`) for the reload request: the dev server proxies `/lmu/...` to the game's local API at `http://localhost:6397`. Set `LMU_API` to use another address.
- LMU running windowed or borderless for the game window pane. Exclusive fullscreen usually captures black.

## Workflow

1. **Choose LMU folder**: pick the Le Mans Ultimate install folder (or `UserData\Liveries` directly). The choice is remembered; after a browser restart, click **Reconnect LMU folder** once.
2. **Open livery** and **Open region map**: pick the files you paint in Photoshop or GIMP (TGA, PNG, JPG or WebP). They can live anywhere.
3. In LMU, open the showroom on the car the livery is for. The game has one custom livery slot, shown on whichever car is open.
4. **Send to LMU** (or Ctrl+Enter) writes:
   - `UserData\Liveries\customskin.tga`
   - `UserData\Liveries\customskin_region.tga`, only when a region map is open; otherwise the game keeps its current one.

   Files are 24-bit uncompressed TGA, rows bottom to top, the format of the files the game reads. Region colours are written exactly as opened, so custom region colours such as `#000400` survive.
5. Tick **Send when the opened files are saved**. Each save in your paint program then refreshes the 3D preview, writes the files, and (if set up) reloads the showroom. A file counts as saved once its size and time stay the same for one second, so a half-written save is not picked up.

**Game window** (top right) opens a pane beside the 3D or UV view; **Capture LMU window** there and pick the game. **Crop to car**, then drag a box around the car: the pane shows only that area, scaled to fit. **Re-crop** after moving the showroom camera, **Full frame** to undo. Drag the divider to resize, double-click it to reset. The pane, its width and the crop are remembered.

The first send in a session copies the files already in `UserData\Liveries` to `UserData\Liveries\Backups\<UTC time>\`. The newest 5 backups are kept.

## Showroom reload

Studio 397 does not document the game's REST API, and no public tool lists a livery reload call. Until one is known, press **RELOAD** in the showroom after a send. To find out whether RELOAD goes through the API:

1. With LMU running, open `http://localhost:6397` in Chrome. LMU serves its UI there.
2. Open DevTools (F12), **Network** tab, filter on `rest`.
3. In that page, go to the showroom and press **RELOAD**.
4. If a request appears, copy its method and path into **Showroom reload > Reload request** (for example `POST /rest/...`) and its payload, if any, into **Body**.
5. **Reload now** tests it. With **Call it after each send** ticked, every send triggers it.

**Test connection** calls `GET /rest/sessions/GetGameState` to check that the game answers through the proxy.

If nothing shows up in step 4, RELOAD is handled inside the game and stays a manual click.
