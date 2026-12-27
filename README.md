# Left Hand Tattoo Studio

Design a tattoo for a left hand: the unwrapped skin on the left, a realistic 3D hand on the right, and stencil-style lines you can draw, move and bend on either one. It runs in the browser. This repo hosts it from a NAS with Docker and saves the design on the NAS.

## Put it on the NAS (UGREEN, UGOS)

1. On the NAS, install **Docker** from the App Center.
2. On GitHub, click **Code > Download ZIP** and unzip it. Copy the contents into a new folder called `tattoo-studio` inside the NAS's `docker` shared folder, so that `compose.yaml` sits at `docker/tattoo-studio/compose.yaml`.
3. In **Control Panel > Terminal**, turn on SSH.
4. On the PC, open PowerShell and run (use your own NAS user and address):

   ```
   ssh YOUR_NAS_USER@NAS_IP
   cd /volume1/docker/tattoo-studio
   sudo docker compose up -d --build
   ```

   If the Docker folder is on another volume, change `/volume1`. The first build takes a few minutes. Turn SSH off again when done.
5. Open `http://NAS_IP:8090` in the browser. The button at the top should be green and say "Saved".

The container starts again by itself after a NAS restart. If port 8090 is taken, put `STUDIO_PORT=8091` in a file called `.env` next to `compose.yaml` and run the last command again.

**There is no password.** Anyone on the home network can open and change the design, so do not forward this port to the internet. For access from outside, use a VPN such as Tailscale.

## Bring over an existing design

In the old copy click **Save copy**, then in the new one click **Open** and choose that file.

## Where designs are saved

In `data/` next to `compose.yaml`:

- `Left hand tattoo.json` is the live design.
- `Snapshots/YYYY-MM-DD.json` is the last state of each day worked on.
- `Snapshots/Before ... .json` and `Snapshots/Other copy ... .json` appear only when two computers changed the design without seeing each other's changes. The newest edit is used and the other version is kept here.

The NAS copy is the real one. Every computer that opens the page shows it, and pages left open pick up changes from other computers within a few seconds. If the NAS is off, changes stay in that browser and are sent when it is back.

Click the "Saved" button in the studio to open a snapshot. Back up the `data` folder to back up everything.

## Drawing with a pen (Surface Pen and others)

- Press harder for a wider line, and lay the pen over to widen it a little more. The "Pen pressure" box at the bottom turns this off.
- The eraser end rubs out, whatever tool is selected.
- Hold the side button and drag to turn the 3D hand (on the flat side it moves the sheet).
- Once a pen has been used, fingers only move the view: one finger turns or pans, two fingers pinch to zoom. A palm resting on the screen while the pen is down or close to it is ignored.

If Windows shows a ring or a right-click box when you hold the pen down, turn off "press and hold for right-click" in Windows' Pen settings.

## Precise drawing tools

The tools sit at the top, their options at the bottom left, and exact numbers in **Size and place** in the side panel (choose a drawing with **Move**).

- **Line** (L): drag from end to end, on either side. Lines are exactly straight on the flat stencil and carry on around the side of a finger. Hold Shift while dragging for 15° steps. Switch it to **Guide** for a construction line.
- **Shape** (S): circle or oval, square or rectangle, even-sided shape, star, crescent, drop, dot, and a band around a finger. A click places it at the size shown; a drag sets the size. Turn **Even** off for ovals and rectangles. The corners and curves stay editable.
- **Points** (P): press and drag while placing a point to pull out its curve. Under Move, click a point for its curve handles, or set it to **Corner** or **Smooth**.
- **Repeat**: choose a line for dots along it. Or choose a drawing, Ctrl+click a line, and the drawing repeats along that line. Number, spacing, first and last size stay adjustable; **Break apart** turns the copies into ordinary drawings. The followed line is kept hidden inside the group; show it with its eye button to reshape it.
- **Box select**: drag a box around drawings (or hold Ctrl and drag on empty skin).
- **Measure** (M): distance along the skin in mm.
- **Snap** (N turns it on and off): points, guides, grid and angles, each with its own switch. **Line up with the finger** makes shapes, grid and angles follow the finger. **Wrap around finger sides** lets a drawing carry on over the edge between back and palm instead of stopping there. **Symmetry** mirrors what you draw across the middle of a finger or across any guide.
- **Arrow keys** nudge by 0.5 mm, Shift + arrow by 0.1 mm.
- **Check detail**: the stencil at its real size on screen, with gaps and lines under your own numbers listed and marked. Those numbers are for you and your artist to choose; there is no single limit that fits every tattoo.

Sizes use the hand length at the top, so set that first. The flat sheet and the skin differ by a few percent in places; Measure shows both when they do. Guides, grid, mirror line and marks are never inked, printed or exported.

## Tracing from a photo

**Reference** lays photos over the flat hand. They stay in that browser only and are never part of the design, the stencil or the exports. **Adjust photos** moves them, **Trace** locks them so you can draw through them, and **Cut out a piece** lifts one finger out to place on its own.

**Straight in 3D view** (under Move) keeps a drawing straight as you see it on the 3D hand when you move it there, and the flat side shows the compensated stencil. **Straighten to view** does it once for the chosen drawing.

## Scratchpad

The strip along the bottom is for trying strokes and sketching ideas. Nothing there is part of the tattoo until you click **Put on hand**, which copies the sketch onto the hand as a group of normal editable lines. The eraser end of the pen (or the right mouse button) rubs strokes out. The sketch is saved with the design.

## Update

Download the ZIP again, copy it over the same folder (leave `data` alone) and run `sudo docker compose up -d --build` again.

## Without a server

`npm install`, then `npm run build`, makes `Left Hand Tattoo Studio.html`, a single file that opens with a double-click and needs no internet. That copy saves to a folder on the computer instead (Chrome, Edge, or Brave with `brave://flags/#file-system-access-api` enabled).

## What is in here

- `js/`, `css/`, `index.html`, `assets/`: the studio. `js/kit.js` holds the precise drawing tools, `js/sheet.js` the geometry across the finger cuts, `js/detail.js` the detail check, `js/ref.js` the tracing photos. `js/disk.js` saves to a folder, `js/nas.js` saves to the server.
- `server/server.mjs`: serves the page and stores designs, with no dependencies.
- `tools/hand/`: the scripts that once prepared the hand model and skin maps. Not needed to run or build, and kept for reference.

The hand comes from Blender Studio's Human Base Meshes (CC0).
