# lightwaltz
From a series of waltz figures, create a 3D routine that I can watch from any angle.

```sh
npm install
npm run dev     # http://localhost:5173
npm test        # graph, routine and pose checks
npm run build
```

To publish at [andrewyao.app/waltz](https://andrewyao.app/waltz/), run `scripts/deploy-web.sh`. It builds into the sibling `../andrewyao-app` checkout's `public/waltz` (or `$ANDREWYAO_APP_DIR`); commit and push there, or run its `scripts/deploy-all.sh waltz`.

## Competition dancers

The viewer loads the two compressed GLBs in `src/render/assets` together. The procedural couple stays on screen while they load and remains available if either download fails. The live pose solver drives the rigs, including the animated heads. The skirt, wrist floats and coat tails sample the current pose and the pose 0.24 beats earlier, so seeking backward reproduces the same folds. Blender is only needed to [rebuild the assets](scripts/competition/README.md#web-assets).

## Blender film

Run `sh scripts/competition/film.sh scene` to build the editable eight-bar competition waltz with its original score. See the [film instructions](scripts/competition/README.md) for requirements, camera previews and the full 1080p render.

## What it does

1. **Figure graph.** `src/data/figures.ts` holds the ISTD International Waltz syllabus, Newcomer to Silver, plus Gold and open figures charted from the [Roundalab waltz standards](https://roundalab.org/wp-content/uploads/Standards/6-WZ.pdf): each figure's steps for man and lady (foot, direction, turn, rise, sway, position) and which figures may follow it. `src/model/graph.ts` validates every edge. It checks that the free foot matches, that the positions are compatible, and that the alignment works on the same wall or around a corner. It also checks that both dancers move their free foot at every step, that every step changes weight, so a figure ending on one foot is followed by the other, and that every figure can be reached. The only exceptions are figures whose chart has a step without weight (`istdWithoutWeight` in `figures.ts`): the Hesitation Change, Drag Hesitation, Reverse Corté and Double Reverse Spin. After such a step that foot steps again. A step marked as a hold moves neither of the man's feet while the lady steps.
2. **Routines.** `generateRoutine` in `src/model/routine.ts` is a seeded random walk over the graph that knows where the couple is on the floor. It turns corners, stays near the wall, keeps off the edges, avoids doubling back on its direction of travel, and backtracks out of dead ends. The page opens with a set lap of the room, written wall by wall in `src/model/lap.ts`: a preparation step and 28 bars. The viewer names the wall being danced; the first and third are long, the second and fourth short. Signs on the ballroom walls carry the same names. The lap starts in a corner facing diagonally to the wall. Each figure's travel bends a little from its chart (`veer` and `off` in `lap.ts`), so the couple follows the walls instead of drifting across the room. **Generate** replaces it with a random routine; reload the page to get it back. You can also build a routine by hand, figure by figure, from the legal choices. **Save for Blender** saves the current routine for the [Blender build](scripts/competition/README.md#build-a-routine-from-the-app).
3. **Dancers.** `src/motion/choreography.ts` places the feet on the floor. `src/motion/swing.ts` blends the couple’s travel across beats, runs the body's travel ahead of the feet, and times the knee bend, rise, sway and shoulder lead. `src/motion/pose.ts` solves the legs, foot roll and ballroom hold. Feet close fully on a closing step, with the lady's pair ahead of the man's. When partners' shoes would overlap, the free foot gives way: standing shoes part fore and aft or sideways, and a swinging shoe passes to the side. The partners’ feet are not mirror images: whoever steps back into a turn points the next foot ahead to where the turn will finish, and in promenade the hips and feet open into a V. An elastic band joins his right thigh to her left, drawing those knees together while the feet turn on their own. The transparent red skirt covers fitted brown knee-length shorts. Her skirt follows the knees and trails the turn by sampling an earlier beat, so it moves the same way when scrubbing and playing.
4. **Camera.** The camera follows the couple. Orbit, pan and zoom to change the angle.

Playback has a synthesized oom-pah-pah accompaniment on the same beat clock; the **Music** box turns it off. Controls: Space plays or pauses; ← and → step one step at a time. The **Figure graph** button shows the graph and each figure's chart. Click a highlighted figure to add it.

## Viewing the dancers

Open the gear menu to choose a camera. Choose **Demonstration** for a wider view of the couple with smooth tracking. Choose **Leader’s eyes** to look down at the floor as the man, with both bodies translucent. His next step is marked where the shoe will land, with its foot and count, and the two after it are fainter. On a desktop, a small window in the bottom right corner shows the view from behind him at the same time. Choose **Leader’s back** to fill the screen with that view, which turns as he does. Step with ← and → to move on. **Step labels** and **Footprints** can be hidden independently. Both settings are in the gear menu. Set **Tempo** beside the progress bar to slow the dance and its music, from 5 to 40 bars a minute.

## Swing and sway

The couple starts moving through the standing legs as the free shoes brush the floor. On every forward step on one the heel touches first and the sole rolls down as the knee takes the weight. Going backward, the toe reaches first and the heel settles later. Both partners transfer weight over the same fraction of the count, except when one dancer holds or touches without taking weight.

On a full travelling bar, the couple lowers into the first stride, carries the weight across on two and rises as the feet collect on three. The knees and heels follow a shared arc between the low point and the crest. Each shoe bends at the ball, so the heel rises over a flat forefoot, while a heel lead tilts the whole shoe. The hips travel 10 cm into the sway so the line inclines from the feet, and the opposite shoulder swings into each drive. Sway passes through centre as the partners change sides. Their travel continues through a foot closure, while a charted hold settles into its shape.

The standard forward or backward drive covers 0.96 m and the full second stride covers 0.86 m, so the couple stays tall over long legs instead of kneeling into the step. A swinging foot travels steadily beneath the body and lands as the weight arrives. The reaching knee is nearly straight at heel contact and bends as it takes the weight. Syncopations, pivots and steps with explicit lengths keep their own distances.

## Ballroom hold

`src/motion/pose.ts` shapes both torsos before `src/motion/hold.ts` solves the arms. The leader stays tall and carries his elbows just below the moving shoulder line. The follower stands 12 cm to his right in closed hold, and keeps waist contact as she extends back and to her left. Her head turn follows sway and shoulder rotation. Both look along the shared travel line in promenade.

The leader’s right palm follows a fixed point on the follower’s left shoulder blade. The pose and fitted dress use the same curved torso surface in `src/motion/torso.ts`, and five spine bones carry the skinned models along that curve. Each shoulder hangs from a clavicle that swings toward the hand but stays below level, so the frame is wide without lifting. His right elbow bends to reach that wrist. Her left hand rests near his shoulder and her forearm follows the top of his sleeve. The joined hands share a clasp near his eye level that moves inward as needed to keep both wrists in reach.

Each arm uses fixed lengths from clavicle to shoulder, shoulder to elbow and elbow to wrist. Hand joints mark contacts, while wrist joints locate the cuffs and hand meshes. The renderer uses those positions directly in both outfits.

## Rendering

The ballroom uses procedural window bays, a parquet floor with blurred planar reflections, and shadows that follow the couple. The local head and hand meshes in `src/render/assets` were adapted from the [MakeHuman hm08 base mesh](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj) and the [young male and female macro targets](https://github.com/makehumancommunity/makehuman/tree/master/makehuman/data/targets/macrodetails). These are [CC0 core assets](https://static.makehumancommunity.org/about/license.html). The cropped meshes use metres and vertex colors. The head pivots at eye level, and the left hand extends from the wrist along +Y with the thumb toward +Z. The renderer mirrors it for the right hand.

## Conventions

Angles are in eighths of a turn, counter-clockwise positive, so a reverse turn is positive. Alignment is measured against the LOD: DC = 1, DW = -1, backing LOD = 4.

## Needs review

The `follows` lists and the step charts are drafted from ISTD conventions, not copied from the technique book. Figures flagged with a `note` in `figures.ts` disagree with the chart in a known way:

- **Closed Impetus:** the chart ends backing DC. With 3/8 R from backing LOD, the body model ends facing DC, so it is followed by the Closed Change (RF).
- **Reverse Corté:** the body turns 1/8 L, where the chart has 3/8 with the body turning less.
- **Back Lock:** drafted as the LF-starting lock, so it fits after Natural Turn 1–3 and Drag Hesitation.

Natural Turn 1–3, Reverse Turn 1–3 and Reverse Turn 4–6 are separate graph nodes, because many amalgamations use only half a turn. The Closed Changes are split into the RF and LF changes.

The open figures are drafted to chain foot to foot. Where the Roundalab chart would leave the wrong foot free, the draft changes it, and each such figure carries a `Review:` note: Chassé (RF), Throwaway Oversway, Side Lock, Side Lock (backing), Tipple Chassé, Bounce Fallaway, Standing Spin, Same Foot Lunge, Closed Weave and Cross Chassé.
