Apex Livery Studio Link (Photoshop plugin, experimental)

Sends the open Photoshop document to Apex Livery Studio, so the 3D car updates
while you paint in Photoshop.

Install (Photoshop 2023 or later):
1. Install Adobe's "UXP Developer Tool" from the Creative Cloud app.
2. In it, choose Add Plugin and pick manifest.json in this folder, then Load.
3. In Photoshop, open Plugins > Apex Livery Studio.

Use:
1. Start Apex Livery Studio.
2. Open a livery template in Photoshop and press Connect in the panel.
3. With Auto on, each change is sent about a second later. The panel hides the
   template's Wire and "Mask (Disable for export)" layers and the Region group for
   the livery, sends the Region group as the region map, and rolls the history back,
   so the document is not changed.

Bigger sizes look sharper but take longer; 2048 is a good start.
The plugin only talks to 127.0.0.1 (this computer).
