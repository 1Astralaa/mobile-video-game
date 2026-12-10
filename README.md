# Lily Leap 🐸

A one-tap, low-poly endless hopper for mobile browsers.

Tap to hop your frog forward across an endless river of drifting lily pads.

- **Land on a pad** or it's a splash.
- **Don't linger.** Every pad starts sinking the moment you land on it.
- **Don't drift.** The current carries your pad toward the banks. Ride it too far and you're swept away.
- **Land dead-centre** for a PERFECT. Chain perfects for a growing combo bonus.
- **Collect gems** 💎 (plus a bonus for every 10 points) to unlock 9 frog skins, or spend 20 to keep a run going.
- The river runs from morning → midday → sunset → night (with fireflies) as you go further, and it gets faster.

## Play

There's no build step. Serve the folder with any static server and open it on your phone:

```bash
python3 -m http.server 8000
```

Then open `http://<your-computer-ip>:8000` on a phone on the same Wi-Fi, and use "Add to Home Screen" for fullscreen.

Desktop: Space / ↑ / W to hop.

## Tech

- [Three.js](https://threejs.org) r170 (vendored in `vendor/`, MIT licence). Everything is built from flat-shaded primitives, so there are no model files.
- Sound effects are synthesized live with the Web Audio API, so there are no audio files either.
- Progress (best score, gems, skins) is saved in `localStorage`.
