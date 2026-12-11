# Frog's Day Out 🐸

A cosy, low-poly physics puzzle game for mobile browsers.

You're a tiny, floppy frog in a very big world. **Drag back anywhere and let go** to fling yourself around little dioramas: picnic blankets, kitchen floors and a garden. Each level has one playful goal:

| # | Level | Goal | Par |
|---|---|---|---|
| 1 | Snack Time | Hop onto the cupcake | 1 |
| 2 | Tea for One | Land in the teacup | 1 |
| 3 | Sugar Rush | Topple the sugar-cube tower | 1 |
| 4 | Cherry Drop | Knock the cherry into the bowl | 1 |
| 5 | Ding Dong | Ring the bell on top of the flowerpot | 2 |
| 6 | Domino Day | Topple the book dominoes so the apple lands in the basket | 1 |
| 7 | Marble Run | Roll the marble down the ramp into the bucket | 1 |
| 8 | Spool Bowling | Slide across the polished floor and knock all 6 spools over | 2 |

- **No timers, no dying.** Fall off the edge and you just pop back to the start. Restart any time.
- **Stars:** 3 for finishing at par, 2 within par + 2, otherwise 1.
- **Golden flies:** each level hides one ✨. Catch it mid-hop.
- **Skins:** stars unlock 8 frog skins. Finding all 8 golden flies unlocks the ghost frog, Boo.
- A dotted arc previews your hop while you aim. A longer drag means a bigger hop.

## Play

There's no build step. Serve the folder with any static server and open it on your phone:

```bash
python3 -m http.server 8000
```

Then open `http://<your-computer-ip>:8000` on a phone on the same Wi-Fi, and use "Add to Home Screen" for fullscreen.

## Tech

- [Three.js](https://threejs.org) r170 for rendering and [cannon-es](https://github.com/pmndrs/cannon-es) 0.20 for physics. Both are vendored in `vendor/` and MIT-licensed.
- Everything is built from flat-shaded primitives, so there are no model files. Sound effects are synthesized with the Web Audio API.
- Progress is saved in `localStorage`.
- Every level was checked for solvability by brute-forcing launch angles and powers headlessly (open the game with `?debug` for the test hooks).
