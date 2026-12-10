# Tongue Swing 🐸

A one-thumb, low-poly endless swinging game for mobile browsers.

Swing through a jungle swamp using your frog's sticky tongue.

- **Hold** to shoot your tongue at the nearest glowing flower ahead and swing. While you hold, the tongue slowly reels in, so you swing faster.
- **Let go** to fling yourself forward.
- **Perfect Fling:** let go while you're moving up and forward (roughly 22–68°) at speed. You get a speed boost and a growing combo bonus.
- **Don't fall in the swamp.** Pink-flowered lily pads give you one emergency bounce. Thorn balls start appearing after the first stretch.
- **Eat fireflies** for gems 💎. Rare golden flies are worth 5. Spend gems on 9 frog skins, or 20 to keep a run going once.
- A red flag on the water marks your **best distance**. The jungle moves through morning → golden hour → dusk → firefly night, and the gaps get wider as you go.

Score = metres travelled + bonuses (perfect flings, big air, close calls, golden flies).

## Play

There's no build step. Serve the folder with any static server and open it on your phone:

```bash
python3 -m http.server 8000
```

Then open `http://<your-computer-ip>:8000` on a phone on the same Wi-Fi, and use "Add to Home Screen" for fullscreen.

Desktop: hold Space / ↑ / W.

## Tech

- [Three.js](https://threejs.org) r170 (vendored in `vendor/`, MIT licence). Everything is built from flat-shaded primitives, so there are no model files.
- Rope-swing physics uses a fixed 120 Hz step with a slack-rope constraint.
- Sound effects are synthesized live with the Web Audio API.
- Progress is saved in `localStorage`. Gems and skins carry over from the earlier Lily Leap build.
