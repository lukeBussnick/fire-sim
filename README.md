# Fire

**[Play Fire in your browser](https://lukebussnick.github.io/fire-sim/)**

Drag the red match tip across the dark strip on the front of the box. Keep holding it to carry the flame. You can also tap the strip to strike the match. Move slowly above the flame to bend it, then try a quick flick.

Fire is an interactive tabletop simulation built with JavaScript, Canvas 2D and Web Audio. Every burn evolves as you play.

![A lit match and candle casting warm light across the walnut table](assets/preview.jpg)

## Play locally

1. Choose **Code → Download ZIP** on GitHub and extract the entire folder.
2. Open **index.html** in a modern browser. Keep the scripts and the **assets** folder together.
3. If the **Start** button appears, tap it to open the table and enable sound. The speaker toggles sound and the moon dims the room. Fire remembers your mute setting.

No install, account or internet connection is required after download. If your browser restricts local files, run `python3 -m http.server 8000 --bind 127.0.0.1` in the extracted folder (use `py` instead of `python3` on Windows). Open [localhost](http://127.0.0.1:8000/) and press Ctrl+C in the terminal when finished.

## Try it

With a keyboard, press **Tab** until the striker is outlined. Press **Enter** or **Space** to strike, then **Tab** to the candle and press **Enter** to light it. Use the same keys to operate the other controls. When the torch has focus, ↑ and ↓ adjust the jet. Free movement and stirring the air use a pointer or touch.

| Gesture | What happens |
| --- | --- |
| Drag the middle of a match | Carry it. Grab the far end of a lit match to tilt it, or use ↑ and ↓. |
| Release a match | Pause briefly first to set it down gently. Release in motion to drop it. Burnt ends can break off on impact. |
| Bring a flame to the wick | Light the candle. You can also tap the candle while holding a lit match. Tap the lit candle to snuff it. |
| Tap the brass torch | Cycle through three flame sizes and off. Swipe down to lower it. |
| Tap a fresh match or press M | Borrow a flame from a lit candle or torch. |
| Choose **New match** | Add a match. At four, a spent or unlit match makes room. If all four are burning, put one out first. |
| Choose **Reset all** at lower left | Start again with a clean table. Your sound preference stays the same. |

## Inside the simulation

The flame heats the wood ahead of it. The angle of the match changes how much heat reaches that wood, which changes how quickly the flame travels. Each flame has its own detailed flow field. A coarser shared field carries drafts and smoke between objects.

| Start here | What to look for |
| --- | --- |
| [index.html](index.html), [scene.js](scene.js) | Layout, pointer input, simulation steps and rendering |
| [physics.js](physics.js), [air.js](air.js), [smoke.js](smoke.js) | Fuel, combustion, airflow and smoke transport |
| [matches.js](matches.js), [wood.js](wood.js), [strike.js](strike.js), [scorch.js](scorch.js) | Match handling, grain, friction and surface marks |
| [candle.js](candle.js), [wax.js](wax.js), [burner.js](burner.js) | Wick, wax and torch |
| [tabletop.js](tabletop.js), [room.js](room.js), [emission.js](emission.js) | Contact, shadows, reflections and flame color |
| [audio.js](audio.js), [quality.js](quality.js) | Synthesized sound and adaptive rendering |

This is a visual experiment with tuned 2D physics. Temperatures and rates are approximate, and some processes are accelerated. It cannot predict real fire hazards. Rendering detail adapts to device performance. The only preference saved by the app is the sound toggle, when browser storage is available.

## Development

Edit the files directly and reload the page. There is no build step or dependency install. To run the simulation tests with Node.js 22, use `node --test physics.test.js tabletop.test.js`. Test input, appearance and sound separately in the browser.

For background, see [Real-Time Fluid Dynamics for Games](https://graphics.cs.cmu.edu/nsp/course/15-464/Spring07/papers/StamFluidforGames.pdf) and [Physically Based Modeling and Animation of Fire](https://www-graphics.stanford.edu/~henrik/papers/fire/). See [asset credits](assets/README.md) for artwork provenance.

## License and reuse

- **Code and documentation** use the [MIT License](LICENSE). Keep the copyright and license notice with copies or substantial portions.
- **Textures and preview image** use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). You can share and adapt them, including commercially. See the [credit example and artwork terms](assets/README.md#reuse).
- **Fire wordmark** has separate terms. Copies of Fire can keep the logo. If you rename your project, use your own branding. See [wordmark permissions](assets/README.md#fire-wordmark).
