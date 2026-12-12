# The bot's head in 3D (the turn a phone is sent without an app update)

The head is built in Blender from the art's own geometry and rendered from every angle a finger can turn it to: matte deep black,
the visor in the art's glass. Every colour's sheet is then made from one neutral render (the glass grey, plus its mask), the glass
given each bot's own stops from the art (`colour.py`). The server sends a sheet and the drag that picks an angle from it
(src/experience/bots/screens/shell/modeHead.ts `spun`, `TURN_SHEET`): change the layout here and there together.

- `geo.json`, `grade.json`: dumped from TAILZU-FRONTEND tools/media/brand/visor-icon/gen.mjs (the outline, antennas, knobs, visor;
  each colour's glass stops). Dump them again if the art changes.
- `head3d.py`: the model, the light, the camera framed on the art's square, and the 252 angles: frame i is yaw j = i // 7
  (j * 10 degrees, the face turning to the screen's right) and pitch p = i % 7 (-45 + 15p degrees, tipping down past 3).
- `sheets.py`: each colour's sheet, 18 angles across, the two halves of the turn one under the other, 7 rows each.

```
blender -b -P head3d.py -- geo.json grade.json red out/n 64 all 384 beauty
blender -b -P head3d.py -- geo.json grade.json red out/m 8 all 384 mask
python3 sheets.py out grade.json ../../faces/turn 160
```

Then bump `TURN_SHEET.v` so phones fetch the new pictures.
