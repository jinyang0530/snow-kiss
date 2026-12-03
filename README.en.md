# Snow Kiss

[中文](./README.md)

A Christmas card you play with your face and hands, right in the browser.

Your webcam becomes a frosted window. Pinch your fingers in the air to write someone's name in the fog, pucker your lips and hold it for two seconds — the fog blows away and "Merry Christmas" fades in. Then pull a red velvet bow out of thin air with both hands.

- **No install, no sign-up.** It's one static page.
- **Nothing leaves your device.** Hand and face tracking run locally with MediaPipe in WebAssembly. No frames are uploaded anywhere.
- **Records itself.** Hit "录制" (Record) and it saves a video at your screen's real aspect ratio.

【demo.gif — record a clip with the Record button and put it here】

**Live demo:** https://jinyang0530.github.io/snow-kiss/

## Gestures

| Gesture | What happens |
|---|---|
| 🤏 Pinch thumb + index | Write on the fog (mouse works too) |
| 😗 Pucker or puff cheeks for 2 s | Blow the fog away, card text appears |
| ✋ Right hand open | Gold dust, particles burst into a cloud |
| ✊ Right hand fist | The cloud gathers into a frosted Christmas tree |
| 👋 Right hand wave | The tree sways |
| 🔔 Left hand shake | Branches and ornaments swing, snow falls, bells jingle |
| 🤛 Left hand fist (after blowing) | Hang a glass ornament (up to two) |
| 🎀 Pinch with both hands in the middle, pull apart | A red velvet bow unrolls across the top |

The view is mirrored, so "right hand" means the hand on the right half of the screen.

Keyboard shortcuts for testing without a camera: `B` bells, `O` ornament, `R` bow.

## Run locally

No build step. Browsers only allow the camera on `localhost` or HTTPS, so serve the folder:

```bash
python3 -m http.server 8000
```

Open http://localhost:8000 in Chrome.

## Deploy

Settings → Pages → deploy from the `main` branch root. You get an HTTPS link you can send to anyone.

## How it's built

- Hand + face landmarks: [MediaPipe Tasks Vision](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker), bundled in the repo so it works offline
- Frost, fog, droplets and refraction: hand-written WebGL shaders
- Gold dust, nebula and tree: WebGL particles
- Pine branch, glass ornaments, crystal star, bow and frosted tree: AI-generated images by the author, cut out by hand

## Known limitations

- Pucker detection needs decent lighting.
- Tracking two hands is CPU-heavy; older laptops may stutter.
- Tested properly only on desktop Chrome.

## License: free to play and remix, not for commercial use

- Code: [PolyForm Noncommercial 1.0.0](./LICENSE)
- Images in `deco/`: [CC BY-NC 4.0](./LICENSE-ASSETS), credit required

Personal projects, sending it to friends, learning, research, forking your own version: all fine.
Selling it, putting it in a paid product, or using it in brand campaigns: not allowed without permission.

For commercial licensing, reach out on GitHub: [@jinyang0530](https://github.com/jinyang0530)

Third-party fonts and models keep their own licenses, see [THIRD_PARTY.md](./THIRD_PARTY.md).
