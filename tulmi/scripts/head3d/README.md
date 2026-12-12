# The bot's head in 3D (the turn a phone is sent without an app update)

The head is the art's exact figure, built in Blender and rendered from every angle a finger can turn it to. The body is the
art's outline given round depth, and the ears and antennas are the art's own outlines given thickness. It is matte deep black.
The camera looks straight on with no perspective, framed on the art's square, so the head facing you is the picture the app
draws. The glass is not shaded in 3D: each colour's sheet paints it with that colour's own art, so its colours, glow, lip and
streaks are the art's. A `uv` pass records where on the art each pixel of glass lies (`compose.py`).

The server sends a sheet and the drag that picks an angle from it (src/experience/bots/screens/shell/modeHead.ts `spun`,
`TURN_SHEET`). If you change the layout, change it in both places.

- `geo.json`: dumped from TAILZU-FRONTEND tools/media/brand/visor-icon/gen.mjs (the outline, antennas, knobs, visor). Dump it
  again if the art changes.
- `artpng.cjs`: every colour's header face (the same folder's `header-face*.svg`) as a 1536 px picture on the head's square.
  This is what the glass wears.
- `head3d.py`: the model, the light, the camera and the 252 angles. Frame i has yaw j = i // 7 (j * 10 degrees, the face
  turning to the screen's right) and pitch p = i % 7 (-45 + 15p degrees, tipping down past 3). Mode `beauty` renders the lit
  head with black glass. Mode `uv` renders where the glass is in the art.
- `compose.py`: one frame's glass painted from the art (also usable on its own for a preview).
- `sheets.py`: each colour's sheet, 18 angles across, the two halves of the turn one under the other, 7 rows each.

```
node artpng.cjs <TAILZU-FRONTEND>/tools/media/brand/visor-icon art
blender -b -P head3d.py -- geo.json out/b 48 all 384 beauty
blender -b -P head3d.py -- geo.json out/u 1 all 384 uv
python3 sheets.py out/b out/u art ../../faces/turn 136 80
```

Then bump `TURN_SHEET.v` so phones fetch the new pictures.
