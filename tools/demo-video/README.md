# Product demo video

Scripts that record the 60 second product demo from the running app: a Porsche 963 livery made
from the official LMU template, painted in 2D and on the 3D car. Every edit in the video goes
through the app's own interface with real mouse and keyboard input.

## What is here

- `record.cjs`: drives the app with Playwright and captures every video frame as a 3840 x 2160
  JPEG, plus `timeline.json` (which frame image, where the pointer is, which caption). It also
  writes `workspace-finished.png` (the finished car in the 2D + 3D workspace), `final-3d.png`
  and the layered PSD made during the demo.
- `pagelib.js`: injected into the app window. It paces the 3D view's own render loop to one
  render per video frame, and finds buttons, layer rows and points on the template.
- `compose.py`: turns the timeline into the MP4 (H.264, 60 FPS). It draws the pointer, because
  screenshots never include it, and with `--captions` the numbered step captions.
- `make_logos.py`: builds the number and the sponsor SVGs (made-up sponsors) as outlined paths
  from fonts bundled with the app. The results are in `assets/`.
- `stage-assets.sh`: puts the bundled GLBs and the official templates where the dev build looks
  for them (`resources/fleet`, `resources/blank-templates`), plus the stock livery list and its
  pictures (`resources/stock-liveries`), as a beta has them. None of these are committed.

## Running it

```sh
npm ci && node node_modules/electron/install.js && npm run build
tools/demo-video/stage-assets.sh
cd tools/demo-video
xvfb-run -a -s "-screen 0 3900x2300x24" node record.cjs /tmp/demo        # about 2 hours
python3 compose.py /tmp/demo/timeline.json demo.mp4 --captions            # with captions
python3 compose.py /tmp/demo/timeline.json demo-clean.mp4                 # without
```

`node record.cjs <out> --dry` runs the same steps but captures only every 25th frame, to check
the flow quickly.

## Why frame by frame

A cloud machine has no GPU, so WebGL runs in software (SwiftShader): one 3D frame takes 2 to 5
seconds at 4K, and a change to the 4096 template about 1.7 seconds. The script therefore waits
for each frame to finish before it captures it, and the 3D view renders once per video frame
with its camera damping and auto exposure stepped as at 60 FPS. On a Mac with a GPU the same
script runs much faster.

The wait while the 217 MB template opens is cut. Nothing else is sped up or edited.

## Things to know

- Run with `--force-device-scale-factor=2` and `BrowserWindow.setContentSize(1920, 1080)`;
  Playwright's `setViewportSize` sets the device scale back to 1.
- Menu shortcuts (Ctrl+T, Ctrl+J, merge down) don't fire from Playwright key presses, so the
  script clicks the menu item with that accelerator in the main process, which is what the
  shortcut does.
- File dialogs are answered in the main process with the logo file to place.
- Numbers are placed with the "Number Plates (Don't Move)" group selected, so they sit above the
  template's red boards. The template's number boards and stickers stay as they are.
- The demo sets the preview finish of the green region (the number boards) to Sticker, so the
  boards show red instead of chrome.
- The two halves of the 963 template mirror about y = 1675.75, so the stripes are copied to the
  other side by flipping a copy vertically and typing its mirrored Y.
