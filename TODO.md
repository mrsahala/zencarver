# To do

Ideas to implement later, in no fixed order.

## Air tricks
When the rider gets enough air, do a simple trick. Classic old-school ones for now:
method, indy, shifty, nose grab.

## Scrolling canvas
"Next canvas" should continue the same mountain downward and to the left or right, with a
smooth scroll between canvases, instead of cutting to an unrelated scene.
Open question: what the larger mountain looks like.

## Rider body geometry, and a studio mode
Keep tuning the rider's body shapes. It is hard to tweak and evaluate in the game, so:
- define benchmark movement patterns (lines) and tune key frames against them;
- add a "studio" mode where those benchmarks can be viewed.

Status: the studio is at `/studio` (11 benchmark lines, slow motion, scrubbing, key frames,
an "under snow" view). The rider is now built from eight key poses (`POSES` in `rider.js`)
that the game blends, and the studio has an editor for them (drag handles in side, behind,
top and turnable views; fixed limb lengths; saved in the browser; export/import).
Still to do: tune the poses, agree the benchmark set, bake exported poses in as defaults,
add joint-angle limits beyond the basic ones, more key poses if needed (e.g. edge change).

## Rider configuration
A rider config where the rider can be changed:
- stance: regular or goofy (done: a setting in the studio, saved in the browser, used by the game),
  and stance angles;
- direction;
- some body dimensions (male / female);
- eventually clothing.

## Snowfall
The falling snow is a bit boring. Make it more dynamic and realistic:
different sized flakes, wind.

## Terrain rendering benchmarks
Benchmark and compare different terrain rendering approaches and aesthetics
(could share the studio mode).
