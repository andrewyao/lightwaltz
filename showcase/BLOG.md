# Which figure can follow?

You have just danced a Reverse Turn. You are standing on your right foot, holding your partner, and facing diagonally toward the wall. Your left foot is free. The music has already started the next bar, so what can you dance now?

There are 46 figures in Light Waltz, and the answer here is two of them.

![The interactive explainer: footprints on a parquet floor, with the figures that can follow and the ones that are refused](explainer.png)

Light Waltz builds a waltz routine and has a 3D couple dance it in the browser. A routine is a chain of figures, and a figure is a short set pattern of steps. This post is about what makes one figure fit after another, and what the program does when nothing fits.

There is an interactive version in [explainer.html](explainer.html). GitHub shows that file as source, so download it and open it in a browser. It runs the project's own TypeScript modules.

## Four questions for each figure

Each figure is stored as rows of steps. A row holds the count, what he does, what she does, the direction, and how far his body turns in eighths of a circle. This is the start of the Natural Turn, a turn to the right:

```ts
['1', 'RF fwd', 'LF back', 'fwd', 0],
['2', 'LF side', 'RF side', 'side', -2, S('R')],
['3', 'RF closes to LF', 'LF closes to RF', 'close', -1, S('R')],
```

The state a figure leaves behind is computed from those rows. The free foot is [the one that did not take weight last](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/data/figures.ts#L96 "const freeFoot: Foot = lastWeighted.foot"). The position is how the couple stands, such as closed, which is face to face, or promenade, which is opened into a V. Two of the four questions compare that state with the start of the next figure:

```ts
return from.end.freeFoot === to.start.freeFoot
  && positionCompatible(from.end.position, to);
```

That is [`stateCompatible` in `graph.ts`](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/model/graph.ts#L43 "export function stateCompatible("). The third question is which way the couple faces. Dancers travel anticlockwise around the room, and a figure starts at certain angles to that direction. The program allows [an eighth of a turn](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/model/graph.ts#L6 "export const ALIGNMENT_TOLERANCE = 1;") either way, because dancers can turn a little more or less than the chart says. Near a corner it also tries the direction of the next wall, which is a quarter turn to the left.

The fourth question is whether the figure is on a list. Every figure in the data carries a list of what may follow it.

## The list does most of the work

There are 2,116 ordered pairs of figures, and the lists hold 150. Of the pairs left out, 1,038 need the wrong foot. But 687 pass the tests for foot, position and facing, and are still left out. Being able to move the right foot does not make a pair a normal thing to dance, and the program has no rule for that. The data has to say it.

The foot test sounds like the busy one while a routine is being built. It refuses nothing. All 150 listed pairs already agree on the foot, so removing that test from the generator would change no routine.

Its real use is on the list itself. [`validate`](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/model/graph.ts#L65 "export function validate(") checks every listed pair for foot, position and facing. It also walks through the steps of each figure and checks that both dancers only move a foot that is free. [A test](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/model/model.test.ts#L10 "it('has no problems in the real data'") expects no problems. Another test adds a pair with the wrong foot and expects the validator to notice.

Some figures break the simple rule. In a Hesitation Change he closes his foot without putting weight on it, so the same foot moves again. Figures like that carry [a flag](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/model/graph.ts#L159 "function validateWeightChanges("), and the validator reports a step without weight in any figure that lacks it.

## Good choices still lead to dead ends

The app can write a routine by itself. It starts with a Natural Turn, lists the figures that fit, and picks one at random. The odds favour figures that travel along the wall, take the corner, and have not been danced recently. Then it does the same from the new place on the floor.

Every choice is legal, and the couple can still reach a place with no legal choice left. So the generator goes back:

```ts
for (const c of ordered(candidates(routine, opts.levels, room), recent, random)) {
  if (c.overshoot > 0.5) continue;
  const next = walk({ ...routine, entries: [...routine.entries, entry] });
  if (next) return next;
}
return undefined;
```

I shortened the new entry to `entry` here. The rest is [the loop in `generateRoutine`](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/model/routine.ts#L263 "for (const c of ordered(candidates(routine, opts.levels, room), recent, random)) {"). If `walk` fails further along, the loop tries the next figure in the order. A budget of 2,000 calls stops a hopeless search, and the longest routine found is returned.

For the explainer I added a switch that turns this off, so the first dead end is final. With figures up to Silver level and 32 bars asked for, I ran seeds 1 to 200 both ways. Going back finished all 200 routines. Without it, 7 finished, and the average length was 13.4 bars.

The 193 stuck routines failed for two reasons. In 125, no listed figure started the way the couple was facing. In the other 68, the figures that fit would all carry him more than half a metre past [the margin at the edge of the floor](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/model/routine.ts#L22 "export const DEFAULT_ROOM: Room =").

The fix is cheap. The generator took back 7.6 figures per routine on average, and 28 at most. It works hardest with the smallest set. With Newcomer figures only and 64 bars, it took back 100 figures on average and 337 at most. It still finished all 200.

## From a figure to a pose

A finished routine holds very little: a starting place, and for each figure its name, a small turn adjustment and whether it took a corner. Everything else is worked out from that.

[`choreography.ts`](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/motion/choreography.ts#L181 "export function buildTimeline(") adds up the turns and lengths and puts each foot on the floor. [`swing.ts`](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/motion/swing.ts#L401 "export function frames(") blends the separate steps into continuous travel, and adds the rise onto the toes and the sideways lean called sway. [`pose.ts`](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/motion/pose.ts#L1267 "export function poseStep(") finds 26 joints for each dancer. The last part, the rig, puts the bones of the two dressed models on those joints.

The pose for a beat depends only on the routine and the beat. That is why you can drag the progress bar backward and see the same pose again. The moving folds of the skirt follow the same idea. The app [solves the pose 0.24 beats earlier](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/main.ts#L400 "const past = poseCouple(tl, Math.max(0, state.beat - 0.24)) ?? pose;") and lets the cloth trail toward it.

One detail makes the couple look as if they hear the music. The chart starts a step on its count, but dancers arrive on the count. So the steps [run up to 0.7 beats ahead](https://github.com/andrewyao/lightwaltz/blob/8d4b771b220206e23332c0c32542325e1fef4c06/src/motion/pose.ts#L1238 "export const ANTICIPATION = .7;") of the music.

## My learnings

- A check can be useless in one place and necessary in another. The foot test refuses nothing while a routine grows, and it keeps wrong pairs off the lists.
- Passing every rule is weaker than being right. 687 pairs pass the tests for foot, position and facing without being on a list, and no rule in the program can say why.
- Legal steps do not add up to a finished routine. Picking well at each step finished 7 of 200, and going back finished them all.
- Explaining a refusal needs more than the code that makes it. The app only needs to know which figures fit, so the explainer had to work out the reason for each of the others.
- Keeping only the choices, and computing the rest from them, lets the progress bar move in both directions.
