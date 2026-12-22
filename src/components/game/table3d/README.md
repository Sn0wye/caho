# table3d — the WebGL table

A real 3D table in the spirit of Tabletop Simulator, built on three.js with
react-three-fiber. It is the `'3d'` game layout (`../use-game-layout.ts`) and
renders the whole Room in one scene: lobby, rounds, judging, result, podium.

Play it with no backend at `http://localhost:3210/demo` (bots; see
`src/app/demo/page.tsx` for the query params). Screenshot it with
`node scripts/shot3d.mjs` (usage in the file header).

## Layers

`table-3d.tsx` mounts one lazy chunk per layer, each behind an error boundary.
Layers **never import each other** (shared helpers such as `scene/lighting.ts`
and `scene/warm-up.tsx` aside). They share only:

- `useGame()` (`@/hooks/game`) — the game state, cursors and actions.
- `use-table.ts` — `useSeats()`, `useStage()`, `useHandSize()`, `useJudge()`,
  `useAnswerCards()`.
- `seats.ts` and `felt-cards.ts` — seating and the judging grid in table space,
  free of three.js so the demo's bots can use them too.
- `space.ts` — the world's units, the table-space ↔ world mapping and every
  pose two layers must agree on (`heldHandSlot`, `playedPose`, `deckSpot`,
  `trophySpot`, `flatPose`).
- `store.ts` — `useTable3D` (hovered answer, cursor pin, dragging, camera view,
  mute, whether the curtain is up), the `fx` one-shot event bus and
  `shadows.invalidate()`.
- `tempo.ts` — every timing: deals, reveals, the gavel, the camera.
- `merge.ts` — folds a prop's coloured parts into one geometry.

| Layer   | Entry (default export)   | In Canvas | Owns                                                      |
| ------- | ------------------------ | --------- | --------------------------------------------------------- |
| env     | `scene/environment.tsx`  | yes       | room, table, lights, reflections                          |
| cards   | `cards/cards-3d.tsx`     | yes       | every card: decks, Hands, played piles, answers, trophies |
| players | `players/players-3d.tsx` | yes       | pawns, nameplates, gavel, 3D cursors, confetti            |
| camera  | `camera/camera-rig.tsx`  | yes       | the camera: seat view, orbit, zoom, cinematic moves       |
| toys    | `toys/toys-3d.tsx`       | yes       | physics toys (Rapier)                                     |
| hud     | `hud/hud.tsx`            | no (DOM)  | everything 2D over the scene                              |
| sound   | `audio/sound.tsx`        | no (DOM)  | synthesized sound, driven by `fx`                         |

`?layers=env,cards` mounts only those layers.

## World

Y is up. The felt is the plane `y = 0`, centred on the origin. Table space (the
cursor space every client and the backend share, ADR-0006) maps as
`table (x, y) → world (x, 0, y)`: one world unit is one table radius. Seat 0
sits at table `(0, +1)`, i.e. world `+Z`.

Cards are modelled in local XY: face toward `+Z`, back toward `-Z`, top toward
`+Y`. A `CardPose` rotation is an Euler in `'YXZ'` order.

Seating (`useSeats`) has the same order and colours on every client. This Player
has no pawn: they are the camera.

## What the table shows (`useStage`)

| Stage      | On the table                                                                                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lobby`    | Pawns drop in as Players join; decks wait on the felt                                                                                                                 |
| `dealing`  | Game started, first Round not here yet                                                                                                                                |
| `playing`  | Black Card face up in the centre; others hold fanned Hands; a face-down pile appears in front of each Player who played                                               |
| `judging`  | Piles gather, shuffle and deal face up into the `layoutFeltCards` grid facing the Judge; answers lie flat, and the one under the Judge's cursor rises on every screen |
| `result`   | The winning answer is celebrated; the Black Card flies to the winner's trophy pile. The next Round is already in `useGame()` underneath: don't show it yet            |
| `finished` | Podium                                                                                                                                                                |

Cards on the felt lie flat, so from a seat they are foreshortened. The HUD makes
up for it: whatever face-up card the pointer rests on (an answer, the Round's
Black Card, a pick) shows upright and full size in the top right corner
(`hud/card-preview.tsx`), as the finished sentence. A button turns that off.

## Pace

Nothing makes a Player wait. A move takes at most a third of a second, a whole
Hand is dealt in under one, and whatever answers a Player's own click starts on
that same frame. The gavel is the beat of a result: the winning card, the
fanfare, the confetti and the banner all start from `GAVEL_HIT`. A click on the
table skips a result that has been up for a moment.

Nothing moves without a reason: no camera shake or parallax, no idle wobble.

The camera has no damping. A drag moves it with the pointer, in the same frame,
and what faces it (the Black Card, the result) turns with it. Its own moves have
a fixed length and end. There is no motion blur or any other full-screen effect.

Sounds follow the same rule (`audio/recipes.ts`): paper, wood and one pentatonic
scale, so overlaps agree, and progress climbs that scale. In development
`window.__cahoSoundCheck()` renders each one and checks its length and level.

## Staying at 120 fps

A frame has 8.3 ms. What keeps the table under it:

- **The room's light is baked.** `<StaticBatch>` computes it once per vertex
  (`roomLight`) and folds everything that never moves into one mesh per look.
  Only the lamp, its bounce and a fill are live, for what moves.
- **Few draw calls.** Cards nobody can read are two `InstancedMesh`es; chips are
  one per colour; pawns, gavel, dice and duck are one merged geometry each.
- **Shadows on demand.** The map is redrawn only on frames where something
  called `shadows.invalidate()`. Move a caster without calling it and its shadow
  stays behind. Pawn shadows are painted on the floor (`pawn-shadows.tsx`).
- **No shader is built during play.** `<WarmUp>` builds them all, then draws the
  whole scene once behind the curtain, hidden objects included. So: mount what
  may show up later with `visible={false}` rather than on demand, give a
  material its `map` from the start, and don't switch `transparent`,
  `alphaHash` or `toneMapped` on a live material.
- **Physics sleeps** while every toy is at rest.
- **No `backdrop-blur`** over the canvas: the browser redoes it every frame.

`<ResolutionGuard>` draws fewer pixels if a screen still can't keep up.

Measure before and after touching any of this:

```sh
node scripts/bench3d.mjs              # uncapped, to compare two builds
node scripts/bench3d.mjs --headed     # a real window: does it hold 120?
```

Use a production build (`bun run build && bun run start -p 3210`): the dev
server is about twice as slow.

## Sharing a Room

Every client draws the same table from its own seat. Cursors are exchanged in
table space, the judging grid is `layoutFeltCards` (same rects everywhere), and
a cursor's `card` is the Hand slot its owner hovers. Change one of those three
and Players on an older build see cursors in the wrong place.

A Player on the flat layout (`'classic'`) can share the Room. They have no
cursor and don't see the others'.
