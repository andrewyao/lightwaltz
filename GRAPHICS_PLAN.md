# Lightwaltz graphics improvement plan

Use the [NDCA International Bronze Waltz demonstration](https://www.youtube.com/watch?v=jqs-1gNGo2U) as a visual reference. Aim for an elegant competition look while keeping footwork, posture and timing easy to study from any angle.

## Baseline

- [x] Capture the current Natural Turn and Whisk and Chassé from the front, side and back. Save the routine, beat positions, camera angles and viewport size for repeatable comparisons.
- [x] Record playback frame times on the same device for comparison with the updated renderer.

## 1. Competition costumes

- [x] Keep the existing Practice outfits and add a Competition selector that preserves the current beat and camera.
- [x] Give the leader a fitted black ballroom jacket, white shirt, tie, high-waisted wide trousers and black patent shoes.
- [x] Give the follower a deep crimson gown with fitted long sleeves and champagne satin heels.
- [x] Model lapels, cuffs, seams and trouser drape. Use subtle fabric texture and distinct highlights for wool, satin and patent leather.

**Review** the long stride at [1:20–1:22](https://www.youtube.com/watch?v=jqs-1gNGo2U&t=80s). Both legs should remain distinct through the stride, with the trouser cuffs clearing the floor and the shoes visible.

## 2. Layered skirt movement

- [x] Extend the existing skirt in `src/render/tailoring.ts` with an opaque base, a translucent chiffon layer and a lightly ruffled hem.
- [x] Let each knee shape the folds independently. Increase flare with turn speed and let the hem settle gradually as the couple slows.
- [x] Sample earlier beats for fabric motion so playback and scrubbing reproduce the same shape.

**Review** the turn at [2:51–2:54](https://www.youtube.com/watch?v=jqs-1gNGo2U&t=171s). Check for legs passing through fabric, flickering layers and abrupt changes in the hem when reversing playback by scrubbing.

## 3. Ballroom silhouette

- [x] Smooth the joins between torso, shoulders, sleeves and elbows. Give the leader a broader shoulder line and keep the arm frame steady through turns.
- [x] Refine the follower’s neckline and upper-back curve while preserving partner contact and the joined grip.

**Review** the rear view at [2:15](https://www.youtube.com/watch?v=jqs-1gNGo2U&t=135s). Inspect the couple in silhouette from three angles. The head positions, elbow line and supporting leg should be easy to identify.

## 4. Lighting and materials

- [x] Tune the ballroom’s soft key light and add a subtle rim light around hair, shoulders and the gown.
- [x] Strengthen shadows under planted shoes and add gentle occlusion at folds and overlapping limbs. Reduce background contrast and floor reflections where they compete with the dancers.
- [x] Tune skin, hair and clothing under the same lighting.

**Review** a heel strike, a rise onto the toes and a foot closure. Check that the planted foot looks grounded and the black jacket retains detail against the partner and the background.

## 5. Demonstration camera

- [x] Add a chest-height preset with a narrower field of view. Move the camera back to keep both dancers, joined hands and shoes in frame.
- [x] Smooth horizontal tracking and limit vertical camera movement so viewers can see the dancers’ rise and fall. Preserve manual orbit, pan and zoom.
- [x] Offer a neutral studio backdrop and optional figure names and beat indicators clear of the feet.

**Review** a full routine on wide and narrow screens. Check framing through corners, long strides and turns, including when labels are visible.

## 6. Faces and hair

- [x] Soften skin shading and jaw-to-neck transitions, refine eyelids and eye reflections, and add finer hair detail.
- [x] Check profiles and three-quarter views for visible seams, distracting highlights and unnatural gaze. Confirm that details remain subtle at the normal viewing distance.

## Final validation

- [x] Compare the same beats and camera angles against the baseline in both outfits. Check full-speed playback, half speed, pausing and scrubbing.
- [x] Compare frame times with the baseline, especially with layered fabric and shadows enabled.
- [x] Run `npm test` and `npm run build`. Confirm that costume and camera changes preserve the routine, foot placements and beat timing.

## Review notes

- Use Silver, 32 requested bars, seed 6. The generated routine lasts 99 beats. Compare Natural Turn at beat 1.35, Chassé from Promenade Position at 22.35 and Whisk at 88.35. Beats are measured from zero. At 1320 × 880, use the initial orbit offset and rotate it 90° and 180° around the vertical axis.
- In headless Chrome, the median animation frame interval was about 17 ms before and after the changes over 21 intervals at the start of playback. This short sample measures browser scheduling. It does not measure GPU time or performance on a phone.
- Checked the Demonstration camera every half beat at 1320 × 880 and 390 × 844. Head, wrist and shoe reference points stayed inside the viewport. Manual zoom and pan can still move them outside it.
- The skirt is procedural. The two layers follow the legs and a pose 0.24 beats earlier. Close leg crossings can still show small intersections. The pose solver and step timing are unchanged.
