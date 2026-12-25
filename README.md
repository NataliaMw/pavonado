# Pavonado

Painting with a torch on polished steel.

There is no colour picker. Straw, bronze, purple and blue are the thickness of the oxide that each spot grew, from how hot it got and for how long. *Pavonado* is what a gunsmith calls a blued finish.

![The bench: a mirror plate that holds the window and Cerro Santa Ana, three spots of heat colour, the tools on a stone top and the samples on the wall](docs/bench.png)

**Try it:** https://nataliamw.github.io/pavonado/

## Run it

```
npm install
npm run dev
npm run build
```

`npm run build` writes a single file, `dist/index.html`, with the code, font and sample plates inside. Open it from disk; it needs no server and no network.

## At the bench

Press and hold on the plate to bring the flame down. Lift it and the colour keeps moving while the heat does. The groove already cut into the plate shows what a hard edge is.

The steel is a mirror. It holds the workshop window and what is outside it: the Guayas, Cerro Santa Ana, the houses of Las Peñas and the lighthouse.

There are no buttons to read. Touch a tool to pick it up, tap the edge of the plate to lift it to the window, drag the edge up to the wall to hang it, ring the bell for sound. Hovering names each thing.

| Key | Tool or action |
| --- | --- |
| 1 | Torch |
| 2 | Wet rag: cools, and wipes clay off |
| 3 | Graver: a groove stops the flame and the heat |
| 4 | Clay resist: no colour grows under it |
| 5 | Brass heat sink: click to set it down, click again to take it up |
| 6 | Grinding stone: the only way back to bare steel, with a swirl that turns the light |
| 7 | A drop of water: it sits, dances or vanishes with the heat under it |
| Arrows, Space | Move the tool and use it (Shift moves faster) |
| L, W, H | Lift to the window, open the wall, hang this plate |
| R, E | Replay the heat, export a PNG (with the plate lifted) |
| M, Esc | Sound, back to the bench |
| Tab | Walk every object with a visible outline |

On the wall, the three samples (a hummingbird throat, a jewel beetle, the Guayas at dusk under Cerro Santa Ana) can be hung beside your plate. Point at any plate there and it colours itself again, in the order it was painted. There is no score. You look. The samples were made by the same simulation, scripted in `scripts/recipes.ts`; `npm run samples` rebuilds them.

![The wall with the samples and one saved plate](docs/rack.png)

That replay stores when each spot first coloured, not every temperature, so it shows the order of the work rather than the heat itself. The replay on a lifted plate (R) is the recorded heat of the current session.

## How the colour is made

- **Heat** spreads on a grid of 262,144 cells (512 by 512 on a wide screen) at 30 steps a second, with an implicit solver (`src/sim/heat.ts`). The flame feeds a small reservoir that releases over about a second, which is why the front keeps advancing after you lift.
- **Oxide** grows as d⁵ = d⁵ + d_ref(T)⁵ · dt / 2.2 s (`src/sim/oxide.ts`). A low heat held long reaches a later colour; nothing ever thins.
- **Colour** is thin film interference on steel, computed per thickness (`src/color/film.ts`).

This is a model tuned to look and handle like temper colours, not a metallurgy tool. The optical constants and the thickness at each temperature were fitted to the chart. Interference alone gets the hue; brightness at each step is corrected to the chart, extra saturation is applied and the onset below light straw is blended in. Past light blue, growth is slowed on purpose and the colours (pale green, faint gold, rose, then grey scale) are chosen by hand, so that overheating reads as a decision.

Hue of the computed ramp against the chart, in degrees (from the test run):

| Step | Temperature | Film | Computed | Chart |
| --- | --- | --- | --- | --- |
| Light straw | 205 °C | 82 nm | 41 | 46 |
| Dark straw | 225 °C | 91 nm | 35 | 37 |
| Brown | 260 °C | 102 nm | 22 | 27 |
| Purple | 282 °C | 114 nm | 304 | 304 |
| Dark blue | 310 °C | 123 nm | 225 | 227 |
| Light blue | 335 °C | 131 nm | 208 | 209 |

## Frame time, as measured

The target was a median of 16.7 ms at 1440 by 900. **It is not met while painting.**

Headless Chromium, ANGLE Metal on an Apple M3, device scale factor 1, on a machine with a load average of 50 to 100 from other work, same script against both versions:

| Case | Median frame interval | Median script time per frame |
| --- | --- | --- |
| Empty WebGL canvas (baseline) | 16.7 ms | |
| Painting for 6 s, first version | 33 to 50 ms | 6 to 8 ms |
| Painting for 6 s, this version | 33 ms | 9 ms |

It has not been measured on an idle machine, in a visible browser window, at device scale factor 1.5 or 2, or on a phone. The canvas is capped at a scale factor of 1.5. Phone layout was checked only with an emulated 390 by 844 viewport. The Canvas 2D fallback compiles but was not run after the redesign.

## Also not verified

Sound has not been listened to. Tilting a real phone has not been tried. Keyboard and reduced motion were exercised in headless Chromium only; no screen reader was used.

## Tests

```
npm test
```

They cover the order of the rings, growth after the flame lifts, that no cell ever thins, the groove with the flame close to it, the slow overheating, the feathered grinding stone, turning the plate, the painting order, clay, brass, the rag, the oxide law, the hue table, the drop, saving, the layout at both widths and that the window stays on the steel at any tilt.

## Licences

Code: MIT. Overpass: SIL Open Font License, in `licenses/Overpass-OFL.txt`.
