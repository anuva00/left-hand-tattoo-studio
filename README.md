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

## Scratchpad

The strip along the bottom is for trying strokes and sketching ideas. Nothing there is part of the tattoo until you click **Put on hand**, which copies the sketch onto the hand as a group of normal editable lines. The eraser end of the pen (or the right mouse button) rubs strokes out. The sketch is saved with the design.

## Update

Download the ZIP again, copy it over the same folder (leave `data` alone) and run `sudo docker compose up -d --build` again.

## Without a server

`npm install`, then `npm run build`, makes `Left Hand Tattoo Studio.html`, a single file that opens with a double-click and needs no internet. That copy saves to a folder on the computer instead (Chrome, Edge, or Brave with `brave://flags/#file-system-access-api` enabled).

## What is in here

- `js/`, `css/`, `index.html`, `assets/`: the studio. `js/disk.js` saves to a folder, `js/nas.js` saves to the server.
- `server/server.mjs`: serves the page and stores designs, with no dependencies.
- `tools/hand/`: the scripts that once prepared the hand model and skin maps. Not needed to run or build, and kept for reference.

The hand comes from Blender Studio's Human Base Meshes (CC0).
