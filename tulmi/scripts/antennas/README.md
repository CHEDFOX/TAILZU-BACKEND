# The antennas as pictures of their own

`antennas.py` draws, from the art's own outline (`../head3d/geo.json`), the pictures the server moves to make the antennas alive
on the face at rest (src/experience/bots/screens/shell/modeHead.ts `ANTENNA`, `livelyAntennas`):

- `faces/antenna-l.png`, `faces/antenna-r.png`: each antenna in a square centred on its foot, so turning the square bends it there.
- `faces/antenna-cut.png`: the page's white over the face picture's own antennas, outside the head.

```
python3 antennas.py ../head3d/geo.json ../../faces 256
```

It prints each antenna's foot and reach as fractions of the face's square. They are `ANTENNA`'s `x`, `y` and `r`: change them
there if the art changes, and bump `FACES_V` so phones fetch the new pictures.
