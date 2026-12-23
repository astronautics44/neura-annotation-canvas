# Changelog

All notable changes to `@astronautics44/neura-annotation-canvas`.

## 2.9.0

An app can supply its own input for a new comment, the scale editor refuses text
that is not an amount, and the tool rail's buttons have names. One prop added,
none changed.

### Added

- **`renderCommentInput`** replaces the plain text box in the new-comment box
  with the app's own, which is handed `submit(text)` and `cancel()`. Without it
  the box is as before. `CommentInputControls` is exported.
- The scale editor reads mixed fractions: `1 1/2` and `1-1/2`.

### Fixed

- **The scale editor refuses a paper, real or inches amount that is not wholly a
  number.** It read the number at the front and dropped the rest, so `11/8"=1'`
  was applied as 11, and `1 1/2` as 1.
- **The scale editor's error sits beside its inputs.** It took a second line in a
  bar one line tall, which pushed the inputs out of sight.
- **Every button in the tool rail has an accessible name**, matching its tooltip.
- The new-comment box stays inside the canvas near its right and bottom edges.

## 2.8.2

A long filter in the annotations panel no longer hides its clear button. No
prop or type changed.

### Fixed

- **The filter's text stops short of the `✕`.** The input was padded 8px on
  the right while the clear button sits over that edge, so a filter longer than
  the box ran underneath the button and all but hid it. The right side is now
  padded like the left, where the search icon sits.
- The clear button is named "Clear filter" for screen readers and on hover.

## 2.8.1

Bold marks, so class colours are easier to tell apart. Behind
`boldAnnotations`; no type changed.

### Added

- **`boldAnnotations`**, default `false`. With it on, strokes are 3px (4px
  hovered), engine marks draw at full opacity, and area fills are about twice
  as strong.

### Unchanged

- Without `boldAnnotations` every mark draws exactly as before. Selection,
  handles, dashes and the payload are unchanged.

## 2.8.0

Live line lengths: while a line or polyline is drawn, each segment shows its
real-world length. Behind `showLineLengths`; no type changed.

### Added

- **`showLineLengths`**, default `false`. With it on, and with `dpi` and
  `drawingScale` set, the segment following the pointer is labelled with its
  length as it grows, from `0"` on: `1'1"`, `3'0"`. A polyline's placed
  segments keep their labels until it is finished. An imperial scale reads in
  feet and inches to the nearest inch, a metric one as the size chip does; an
  arc reads its curve length. Labels are screen-sized and take no clicks.

### Unchanged

- Finished marks draw exactly as before; the labels exist only while drawing.
- Without `showLineLengths`, or without a scale, nothing is drawn and no
  behaviour changes. The payload has nothing new in it.

## 2.7.2

A resolved comment marker is no longer greyed out. No prop or type changed.

### Changed

- **A resolved thread's marker is drawn at full strength**, outlined in the
  theme's `success` colour with a small check badge, instead of at half opacity
  in the muted grey. A dimmed marker was the one cue on a sheet that could not
  be found, and an answered question still has to be. Open threads stay in
  `danger`.

## 2.7.1

The open thread's marker is filled. No prop or type changed.

### Changed

- **A selected comment marker is inverted**: filled with its outline colour,
  its count in white. At rest a marker is still white with a coloured outline
  and count, so the thread being read stands out from every other cue on the
  sheet instead of differing only by a thicker outline.

## 2.7.0

Snapping, the PlanSwift way: a point placed near the end of a line or polyline
lands exactly on it. Behind `enableSnap`; no type changed.

### Added

- **`enableSnap`**, default `false`. With it on, any drawing tool's click lands
  on the start or end of a visible line or polyline when the pointer is within
  10 screen pixels of it, and a red square marks the end it will land on. A
  dragged vertex snaps the same way, to other marks' ends.
- **`F3` and a Snap button in the status bar** turn snapping off and on; it
  starts on. Holding `Alt/Option` suspends it for one click or drag.
- The snapped mark is a new annotation of its own: it shares the point, and the
  mark it snapped to is unchanged.

### Fixed

- The status bar's size readout ignores `curves` when `enableCurves` is off,
  matching the chip and card.

### Unchanged

Without `enableSnap`, points land where they are clicked and `F3` is not
bound. Only line and polyline ends are snap targets.

## 2.6.0

Arcs drawn the PlanSwift way: `A`, the arc's middle point, its end. Behind
`enableCurves`, like the rest of curves; no type or prop changed.

### Added

- **`A` while drawing a line or polyline** arms an arc for the next segment.
  The next click places the arc's middle point, the click after it the end,
  and the segment becomes an arc through all three. Drawing carries on
  straight; press `A` again for the next arc.
- **A live preview** bends through the middle point to the pointer until the
  end is clicked, and the hint reads what to click next.
- **`Cmd/Ctrl+Z` while drawing takes back the last click** — the arc's middle
  point, then the armed arc, then the last vertex — instead of undoing the last
  edit.
- **`Esc` with an arc armed drops only the arc**; a second `Esc` cancels the
  drawing as before.

### Unchanged

The result is the same `curves` entry 2.5.0 stores, so consumers need no
change. Bending a segment afterwards by its handle works as in 2.5.0. Without
`enableCurves`, `A`, `Cmd/Ctrl+Z` and `Esc` while drawing behave exactly as
before.

## 2.5.0

Curved segments on lines and polylines. A contract change, additive:
`CanonicalAnnotation` gains an optional field, and a consumer that does not
turn it on sees nothing new.

### Added

- **`enableCurves`**, default `false`. With it on, the handle in the middle of
  each segment of a selected line or polyline bends that segment: drag it and
  the curve passes through the pointer, lopsided when dragged towards one end.
  It snaps straight within 6 screen pixels of the chord, and a double-click
  straightens it.
- **Alt/Option-drag on that handle splits the segment**, which is what a plain
  drag does without curves. A bent segment splits into two bends tracing the
  same curve, the new vertex on it. In `edgeSplitMode="anyPoint"` the rest of a
  bent edge splits along the curve.
- **`CanonicalAnnotation.curves`**, one entry per segment: a quadratic Bézier
  control point in image pixels, or `null` for straight. Absent when nothing is
  bent; a list of the wrong length is ignored. `points` are unchanged, so a
  consumer reading only them gets the chords.
- **Lengths follow the curve**: the chip, the card and `measure.perimeter` use
  the exact arc length of a bent segment. Box-select reaches the bulge.
- **`geo.curveThrough(start, end, through)`** turns an arc reported as three
  points into a `curves` entry, and **`geo.flattenCurves(points, curves,
  steps?)`** turns a bent path into straight pieces.
- A **Curves** fixture in the harness.

### Changed

- Bends follow every edit: moving a vertex carries the bends either side of it,
  deleting an inner vertex joins its segments into one straight one, and move,
  duplicate and paste move the control points.
- Splitting an edge is one undo step. It used to push two, the first of which
  undid nothing.

### Unchanged

Without `enableCurves` the segment handle splits exactly as before and `curves`
is neither drawn nor measured on the canvas; editing the vertices of a mark that
carries it drops it. Polygons do not bend.

## 2.4.0

Volume as a symbol size: three dimensions in one unit. A contract change,
additive: `SymbolSize` gains an optional field and nothing existing moved.

### Added

- **`volume` in the default attribute dropdown**, after `gauge`. With it picked
  the Value field reads **Dimensions (L × W × H)** and takes `3x4x5`,
  `3 × 4 × 5`, `3*4*5` or `3 by 4 by 5`. The one unit applies to all three, and
  the total (`60in³`) shows as you type.
- **`SymbolSize.dimensions`**, `[l, w, h]` in `unit`, set only on a volume.
  `value` holds their product in cubic `unit`, so a consumer reading `value`
  alone still gets a number. On load the product is recomputed from
  `dimensions`.
- **Display**: `volume 3×4×5in` on the chip and card, `volume - 3×4×5in (60in³)`
  in the panel.

### Unchanged

Every one-dimensional size is stored and shown exactly as before. A label with
its own `symbolSizeAttributes` sees volume only if it lists it.

## 2.3.1

Optional annotations get a section of their own in the annotations panel. Panel
only: `canonical.ts` and every prop are unchanged.

### Added

- **An Optional section**, after Groups and before the classes, shown with
  `enableOptional` on and at least one annotation optional. A dashed swatch, the
  count, an eye and a chevron.
- **Its name selects every optional annotation the canvas shows**, as a group's
  name selects its members.
- **Its rows are the optional annotations**, each linking to its class the way a
  group member does. An annotation that is grouped and optional is listed under
  its group, under Optional and under its class.
- **Its eye hides optional annotations from the canvas.** Hidden ones cannot be
  picked, box-selected or selected with `Cmd/Ctrl+A`, and leave the selection
  when hidden, exactly as a hidden class does. Marking a selection optional
  while they are hidden clears the selection.
- It folds with **Collapse all** and starts folded under
  `annotationGroupsCollapsed`.


Annotations can be marked optional. A contract change, additive: nothing
existing moved, and a consumer that does not turn it on sees nothing new.

### Added

- **`CanonicalAnnotation.optional`**, `true` or absent. Read and drawn only
  when the canvas has `enableOptional`.
- **`enableOptional`**, default `false`. With it on, `O` or **Optional (n)** on
  the selection bar marks the selection optional, and reads **Not optional**
  when every selected annotation already is. One undo step and one `onChange`
  for any selection size.
- **Optional annotations are drawn dashed** in their label's or group's colour,
  every shape type; a count mark is a dashed outline. The dash is in screen
  pixels, applied on the stroke path that already ignores the zoom, so nothing
  is divided by the scale and the memoised shape gains one boolean prop.
- **An optional row in the annotations panel carries a dashed Optional tag**,
  under its class and under its group.
- `npm test --workspace=package`: the package's first tests, on Node's own
  runner against the build, covering the reducer half of the toggle.

### Unchanged

Relabelling, bulk class changes, grouping and moving keep the flag.
`Cmd/Ctrl+Shift+O` is still the hollow toggle; plain `O` was unbound.

## 2.2.2

A consumer that has to remount the canvas can keep the view the person was
looking at. Nothing changes for one that does not.

### Added

- **`initialViewport`** — where the canvas opens, instead of fitting the image to
  its container. Initial state, like `annotations`: read once at mount, never
  again. **Passing it also stops the canvas fitting by itself**, on load and on
  container resize, because the consumer has said where the view belongs.
- **`onViewportChange`** — where the view landed, once a gesture settles. The
  other half of `initialViewport`: keep it in a ref, hand it back after a
  remount.
- **`Viewport`** is exported. It was already the shape of both of the above
  (`{ scale, x, y }`), just not reachable from outside.

### Unchanged

Omit both props and this release is behaviourally identical to 2.2.1: the image
is fitted when it loads and again whenever the container resizes, exactly as
before. Nothing existing was renamed, removed or given a new default.

**It restores the view and nothing else.** Undo history does not survive a
remount and is not something a prop can hand back; a consumer that needs the
stack to live across a save must avoid the remount rather than restore it.

## 2.2.1

The Groups section of the annotations panel works like the class sections below
it. No prop or type changed.

### Changed

- **A group lists its members**, collapsible with its own chevron, and follows
  `annotationGroupsCollapsed` and **Collapse all** like a class does.
- **Clicking a group's name selects every member** and pans them into view. The
  separate select button is gone.
- **A pencil beside the name renames the group.** Double-clicking the name still
  works.
- **A member row names its class, with an arrow.** Clicking it selects only that
  annotation, opens its class and scrolls the list to it there. Clicking the
  group's name selects the whole group again.
- **A class's colour swatch is the size of a group's** (12px, was 8px), so class
  colours are as easy to tell apart as group colours.

## 2.2.0

Two additions for drawings carrying many classes and many marks: grouping marks
by where they are rather than what they are, and a panel that can open folded.

### Added

- **Annotation groups**, behind `enableGroups` (default `false`). Select any mix
  of shapes and labels, on the canvas or in the list, press `G` or **Group (n)**
  on the selection bar, and pick a group or type the name of a new one. A
  group's colour replaces the label colour of every member, on the canvas and
  in the list. The annotations panel gains a **Groups** section: rename in place
  (double-click), recolour, select every member, delete (members are ungrouped,
  never deleted). An annotation is in at most one group.
  - `CanonicalAnnotation.group?: string` and `AnnotationGroup { id, name, color }`
    are new in `canonical.ts`. Both are additive; nothing reads them unless
    grouping is on.
  - `groups` (initial state, like `annotations`), `onGroupsChange(groups)`, and a
    second argument to `onSave(annotations, groups)`. A one-argument `onSave`
    keeps working.
  - Every group action is one undo step, and undo restores the group list with
    the annotations: undoing a group's creation removes the group and its
    membership together.

- **`annotationGroupsCollapsed`**, optional, default `false`. Starts every class
  group in the annotations panel collapsed, including one created later, so a
  drawing with many classes opens on the class headers rather than on every
  row. Chevrons, **Collapse all** and selecting a shape on the canvas still open
  groups exactly as before. Omitting the prop changes nothing for an existing
  consumer.

## 2.1.0

Correcting a CV engine's output is mostly one job repeated: a class came back
under the wrong name, or a scattered handful of marks did. Both took one click
per mark. Both are now one step.

### Added

- **Bulk class change across a selection.** Select any number of annotations —
  marquee, `Ctrl/Cmd+A`, shift-click on the canvas, or the list — and press `R`,
  or click **Change class (n)** on the floating selection bar, or the **✎ n**
  button in the annotations panel header. One popover, one class, every selected
  annotation moved onto it. Previously `R` and the floating bar did nothing
  above a selection of one, so a hundred wrong marks meant a hundred popovers.

- **Translate a whole class into another.** Hover a class group header in the
  annotations panel and click **✎**: every annotation filed under it moves to
  the class you pick. `Door → · 10 annotations` — the popover says what it is
  about to do. The same action sits on the **Unknown label** bucket, which is
  the fastest fix for an engine that emitted a class name the registry does not
  carry. The source class stays in the registry; a registry is the client's
  schema, not something a relabel should edit.

- **Select every annotation of one class**, from the same group header. Pairs
  with the bulk delete that was already there, and with the bulk relabel above.

- **Shift-click ranges in the annotations list.** `Shift` now extends the
  selection from the last row picked deliberately to the row clicked, running
  down the list as drawn — group by group, skipping collapsed groups. `⌘`/`Ctrl`
  keeps toggling one row at a time. The anchor follows a single shape clicked on
  the canvas too, so picking a shape on the drawing and shift-clicking a row
  selects everything between them.

- **A caption on the label popover** naming what a pick will apply to, whenever
  that is more than the one shape under the cursor.

### Changed

- **`Shift`-click on a list row is a range, not a toggle.** It used to do the
  same thing as `⌘`-click. A consumer that renders its own list is unaffected;
  the canvas's own shift-click still adds to the selection, as it always did.

- **One undo step per bulk action.** A class change over 200 annotations is one
  entry on the stack and one `onChange`, the way bulk delete and bulk move
  already were.

### Notes

- A bulk relabel writes `meta.symbolSize` **only when the popover collected
  one**, and otherwise leaves every annotation's existing size alone. This
  differs from relabelling a single shape on purpose, where an empty size field
  clears the size: doing that across a hundred shapes would wipe a hundred
  hand-entered takeoff dimensions as a side effect of a class change.

- `source` and `confidence` are untouched by a relabel, in bulk or singly — an
  engine mark that gets reclassified is still an engine mark.

- Nothing new is exported and no prop changed. This is UI over the same reducer
  state, and `onChange` / `onSave` payloads have the same shape they always had.

## 2.0.4

The other half of 2.0.3, found by measuring the same screen again after it
shipped. Zoom was fixed; moving the pointer was not.

### Fixed

- **Hovering a mark no longer re-renders every other mark.** `hoveredId` is
  state on the canvas, so a pointer crossing a drawing rebuilt every shape on
  it, and panning drags the pointer across marks by definition. Measured on the
  live takeoff screen at 2.0.3, 186 marks at 2x device pixel ratio: **19 ms per
  pointer move over marks, 49 ms at worst**, against a wheel event that by then
  cost 0.1 ms. Each annotation is now its own `React.memo` component
  (`AnnotationShape`), so a hover re-renders the two shapes whose state
  actually moved. On 451 marks: **6.5 ms to 3.0 ms** for a hover, and a pan
  across marks is **0.4 ms** per event.

- **A pan that starts on a mark pans.** Pressing with space held or the middle
  button over a mark was swallowed by the shape, which dragged itself instead,
  so on a dense sheet the gesture that moves the sheet moved a symbol — and the
  denser the drawing, the harder that was to avoid. The shape now declines any
  press that is a pan gesture, and ignores a non-primary button for selection.

- **Hover is suppressed while panning.** Nobody hovering a mark is asking for
  its label chip halfway through dragging the sheet, and the chip is a mount
  and a text measurement per mark crossed.

### Changed

- **`perfectDrawEnabled` is off on annotation shapes.** Every mark has a fill,
  a stroke and an opacity below 1, which is exactly the combination that makes
  Konva render the shape into a throwaway buffer canvas first. On 451 marks
  that was five sixths of the paint: **5.4 ms to 1.2 ms** per layer draw. What
  it buys is that a semi-transparent fill does not show through the inner half
  of its own stroke, which at these stroke widths is not visible.

## 2.0.3

### Fixed

- **Zoom, pan and pointer movement no longer render the component.** The
  viewport was React state, so every wheel tick and every pan mousemove
  re-rendered every shape on the sheet, and the cursor readout in the status bar
  was state too, so every pointer movement over the canvas did the same whether
  or not anything was being dragged. Each of those renders rebound five events
  on every shape, because the handlers were closures written in the render.
  Measured on a sheet carrying 451 marks at 2× device pixel ratio: 12.7 ms per
  wheel event and 10 ms per mousemove before, 0.1 ms and 0.2 ms after, with
  the frame itself costing about 5 ms. A Mac with a 120 Hz display and a
  trackpad was the machine that showed it, because it delivers an input event
  per frame and paints four times the pixels; a 60 Hz laptop at 1× was near
  enough the budget to look fine.

  Three changes, none of them visible:

  - The viewport lives in a ref, is painted straight onto the stage once per
    animation frame while a gesture runs, and is written into React state
    100 ms after the last event. Anything that must hold at the instant of an
    input reads the ref.
  - Everything sized in screen pixels — count marks, handles, vertices, label
    chips and cards, comment bubbles, the in-progress drawing overlay — is laid
    out inside a `ScreenSpace` group counter-scaled by the stage scale, and
    strokes use Konva's `strokeScaleEnabled = false`. Nothing divides by the
    scale any more, so a shape's props do not change when the zoom does.
  - Each annotation's event handlers are created once and dispatch through a
    ref, so react-konva has nothing to rebind on a render.

  The status bar's cursor readout is its own component fed by a small store.
  The harness gained an **Engine Stress** fixture of 450 marks for measuring
  this; the three engine fixtures carry a dozen shapes each and could not show
  it.

## 2.0.2

### Reverted

- **"Create <name>" is back regardless of `onLabelsChange`**, as it was through
  2.0.0. 2.0.1 hid it from consumers that did not wire the callback; other
  consumers rely on the row and the product owner wants it offered everywhere.
  The rule stands as documentation instead: a consumer that lets users create
  classes must handle `onLabelsChange`, because that callback is the only way a
  minted class leaves the canvas.

### Changed

- **Wheel zoom has two gains.** 2.0.1 made the step proportional to `deltaY`
  and calibrated it to a mouse notch, which left a trackpad pinch smooth and
  about ten times less travel per gesture than before. A pinch arrives as a
  wheel event with `ctrlKey` in small deltas, so it now gets a gain roughly five
  times steeper per pixel: a short pinch is about ×2.7, a notch about ×1.22.
  Any single event is capped at ×1.5. `zoomSpeed` still scales the whole curve.

## 2.0.1

A fix and two performance changes, all found on one screen: a takeoff review
carrying a hundred and forty marks, in `takeoff-client`.

### Fixed

- **"Create <name>" is offered only when `onLabelsChange` is wired.** The class
  it mints lives in the canvas's own state, under an id the canvas invented, and
  that callback is the only way it can leave. A consumer that did not listen
  never learned the class existed, could not save the marks filed under it, and
  lost both the moment `labels` was re-seeded — the marks fell to *Unknown label*
  with their work gone, while the consumer's own save reported success. Now the
  popovers and the panel offer creation only where its output can go somewhere.
  A consumer that wants canvas-minted classes wires `onLabelsChange`, which the
  harness already did; nothing else changes for it.

### Changed

- **The annotations panel no longer re-renders on every viewport change.**
  `scale` and `stagePos` are state on the canvas, so a wheel tick or a pan
  mousemove is a render of the whole component, and the panel — a row of DOM
  per annotation, none of which reads the viewport — was re-rendering every row
  with it, because its handlers were fresh closures on every render. It is
  `React.memo` now, the handlers it is given are stable, and the resolved theme
  and the dimension context are memoised so the memo holds. On the drawing that
  found this, that was the difference between a pan that follows the hand and
  one that moves in steps.

- **Wheel zoom follows the gesture rather than the event count.** A mouse notch
  is one event with a large `deltaY`; a trackpad pinch is dozens with small
  ones. Each used to apply a fixed ×1.1, so a pinch climbed a staircase. The
  step is now proportional to the delta, calibrated so a notch is still exactly
  ×1.1, clamped so a flung wheel cannot jump more than about a third in one
  event, and `deltaMode` is honoured. **`zoomSpeed`** (default `1`) scales the
  whole curve.

### Upgrading from 2.0.0

A patch by the product owner's call. `zoomSpeed` is a new optional prop, which semver would ordinarily make a minor; it is recorded here so nobody reads the number as a promise that the API did not grow.

No runtime change is required unless you were relying on the canvas minting
classes **without** listening to `onLabelsChange`. If you were, wire it — that
is a one-line change and the behaviour is then identical. Everything else is
additive: `zoomSpeed` is optional and defaults to the old notch step.

## 2.0.0

Commenting. A major version by choice — the feature is additive and every 1.x
consumer keeps working untouched (see **Upgrading from 1.3.0** at the end of this
entry for the one type-level caveat).

### Added

- **Commenting.** A comment tool, an in-canvas box to write one, and two cues on
  the drawing. Gated behind **`enableComments`, which defaults to `false`** — off,
  there is no tool button, no `M` binding, and nothing rendered, so a consumer
  that never adopts this behaves exactly as it did in 1.3.0.

  The split is the same one the adapter rule draws. The package knows a thread
  *exists*, where it is pinned and how long it is. It never sees a body, an
  author or a timestamp. Reading a thread, replying, resolving and persistence
  are the consumer's, in the consumer's own panel.

  ```tsx
  <AnnotationCanvas
    enableComments
    comments={anchors}                       // display-only: id, position, count
    onCommentCreate={(d) => store(d.text)}   // the canvas collected the text
    onCommentSelect={(id) => openThread(id)}
    onCommentDelete={(id) => remove(id)}
  />
  ```

- **Two anchor kinds.** `{ kind: "point", at: [x, y] }` pins a thread to a spot
  on the drawing; `{ kind: "annotation", annotationId }` pins it to a shape, and
  it moves with that shape. An anchor whose annotation is deleted or hidden by
  the class filter is skipped, not drawn at the origin.

- **Three ways in, so it is not hotkey-only.** With the comment tool active,
  clicking blank paper starts a free-form thread and clicking a shape attaches
  one — what is under the cursor decides which. With a shape selected, the
  **Comment** button on the selection bar and the `M` key both attach to it.

- **Cues sized in screen pixels, never hidden.** Both cues are the same
  speech-bubble glyph as the toolbar's comment tool, drawn in a loud red outline
  over an opaque fill — a construction sheet is dense grey linework, and a cue
  that blends into it is not a cue. Position tells them apart: a free-form thread
  rests its tail on the point it marks, an attached one is centred on its shape's
  top-right corner.

  Both stay the same size from 5% to 2000% zoom, and neither honours the 30%
  cutoff that hides label chips — the marker is the only signal a thread exists,
  and zoomed out is exactly when you are looking for one. The count shows when a
  thread has more than one comment; resolved threads dim and drop to the muted
  colour.

- **`onCommentDelete` is what makes deletion appear.** Wire it and markers gain a
  hover `x` and answer the `Delete` key; leave it off and they are read-only
  cues. Free-form pins are fixed once placed — repositioning is a delete and a
  re-place.

- **`selectedCommentId`** is controlled in the same shape as `selectedIds`; omit
  it and the canvas owns the highlight.

- **Undo and redo cover comments**, through one shared history. Creating or
  deleting a thread on the canvas takes a place in the same stack as annotation
  edits, so `Ctrl+Z` walks back the things the user actually did, in order,
  whichever kind each one was.

  The canvas cannot carry a comment step out itself — it never held the thread's
  content — so it hands you an intent through **`onCommentUndo`** and you apply
  it: `restore` puts a thread back, `remove` takes it away. They are exact
  inverses, so redo needs nothing extra.

  ```tsx
  onCommentUndo={(op) => setDeleted(op.id, op.action === "remove")}
  ```

  This asks one thing of you: **soft-delete**. Keep a tombstone of a removed
  thread so `restore` brings the conversation back and not just the marker.

  Leaving `onCommentUndo` unwired is safe and is not the old behaviour — comment
  steps still occupy the stack. The keystroke is consumed and nothing happens,
  rather than falling through to revert an unrelated annotation edit the user was
  not thinking about. That fall-through was the pre-1.4 behaviour of this stack
  and it was wrong.

  **Only canvas-initiated operations enter this history** — the marker's `x`, the
  `Delete` key, and a thread created through the comment box. A delete the user
  performs in *your* panel is your action, and the canvas cannot see it; offer
  undo for that yourself.

### Which annotation is in focus

There is no new prop for this. `onSelectionChange` (1.3.0) already reports what
is selected on the canvas, which is the signal to load that shape's thread into
your panel. The harness wires exactly that.

### Commenting works under `readonly`

`readonly` means the drawing cannot be edited. Leaving a note is not an edit, and
a view-only review is the main place someone leaves one — so the comment tool,
the comment box and the selection bar's **Comment** button all stay live there,
while every mutating control on that bar stays hidden. Availability is controlled
by `enableComments` and the `tools` list, not by `readonly`.

### Payloads are untouched

Comments never enter `onChange` or `onSave`. The annotation array is byte-identical
to what 1.3.0 emitted for the same edits.

### Upgrading from 1.3.0

**No runtime change is required.** Every new prop is optional, `enableComments`
defaults to `false`, and with it off the canvas renders and behaves exactly as
1.3.0 did — same toolbar, same bindings, same payloads. Bump the version and
ship; adopt commenting whenever you are ready.

The one thing to know is type-level: **`ToolType` gains `"comment"`**. Passing
`tools` is unaffected. The only code this can break is an exhaustive `switch` or
`Record<ToolType, …>` over the union in consumer code, which now needs a
`comment` arm or a default.

`ThemeVars` is deliberately **unchanged** — markers reuse `danger` for the open
outline and `textSecondary` for the resolved one, rather than adding a required
key that every full theme literal would then have to supply. Retheme the marker
colour by overriding `danger`.

---

## 1.3.0

### Added

- **`selectedIds?: string[]`** and **`onSelectionChange?: (ids: string[]) => void`**
  — selection becomes controllable, in the same controlled-with-callback shape
  `activeLabel` / `onActiveLabelChange` already has. Omit `selectedIds` entirely
  and the component owns selection exactly as it always has, so this is additive
  and changes nothing for existing consumers.

  It exists because a consumer that renders its own list beside the canvas
  (`showAnnotationsPanel: false`, added in 1.1.0) had no way to link the two: a
  click on their row could not mark the shape, and a click on the shape could not
  scroll their row into view. Faking it by remounting with a different label
  colour was the only option, and a remount resets zoom and pan — which on a
  legend strip is exactly the state the user had just set up.

  ```tsx
  const [selected, setSelected] = useState<string[]>([]);
  <AnnotationCanvas selectedIds={selected} onSelectionChange={setSelected} ... />
  ```

  `onSelectionChange` never fires for a change that arrived through
  `selectedIds`, and never fires with a set equal to the current one, so echoing
  it straight back into the prop does not loop.

- **`revealSelection?: boolean`** — pans to centre the selection when it is off
  screen, however the selection changed, including through `selectedIds`. That
  is what makes "click a row in my own list, show me its shape" work rather than
  marking a shape the user cannot see.

  A shape already on screen is left where it is, because panning under somebody
  who can already see what they clicked is disorienting and over a thirty row
  list it would mean the picture jumping on every click. Zoom is never touched.
  Defaults to `false`.

  The built-in annotations panel now routes its own centre-on-select through the
  same helper, so the internal list and a consumer's list behave identically.

### Fixed

- **A click on a shape now selects it under `readonly`.** Every other way of
  selecting already worked there — marquee drag, click on empty space to clear,
  Ctrl+A, and a click on a row of the annotations panel — so a view-only embed
  had a selection reachable four ways and not the obvious one. Selecting mutates
  nothing; dragging and deleting keep their own `readonly` guards.

  Consumers rendering `readonly` will now see the selection outline appear on a
  shape click where previously nothing happened.

---

## 1.2.0

### Changed

- **Selecting an annotation from the list raises it to the top of the z-order.**
  Clicking a row in the annotations panel now moves that annotation to the end
  of the array, so it draws above everything it overlaps. Picking a shape out of
  a dense stack from the list no longer leaves it buried under its neighbours.

  New internal reducer action `BRING_TO_TOP`. Canvas clicks are unaffected —
  whatever you click there is already the topmost hit.

### Payload note

Array order **is** part of the `onChange` / `onSave` payload — it is the z-order.
So a list-row click now emits an `onChange` with the same annotations in a
different order. No annotation, field or id changes. Consumers that key off ids
see nothing new; consumers that depend on array position should read the order
from the payload rather than assuming it is stable across selections.

The reorder deliberately does **not** take an undo snapshot — selecting a shape
should not consume an undo step.

### Fixed

- The reorder is suppressed under `readonly`. Array order is part of the payload,
  so raising a shape is a mutation, and `readonly` means no mutations — a
  view-only embed no longer emits `onChange` when the user clicks a list row.

---

## 1.1.0

### Added

- **`showAnnotationsPanel?: boolean`** — hides the annotations list panel beside
  the canvas. Defaults to `true`, so no existing consumer changes behaviour.

  When `false` the panel is not rendered at all and the canvas takes the **full
  width of its container** — no reserved gutter, no empty column. On a full
  architectural sheet in a constrained viewport this is the difference between
  drawing at ~20% zoom and drawing at a size a box can actually be placed
  accurately at.

  ```tsx
  <AnnotationCanvas showAnnotationsPanel={false} tools={["select", "bbox"]} ... />
  ```

  Intended for consumers who render their own list — a single label class makes
  the built-in rows (`#9a4XReH · bbox`) an id and a geometry type and nothing
  more.

### Payload guarantee

**`onChange` and `onSave` emit byte-identical payloads whether the panel is shown
or hidden.** This is not a promise about the current implementation being
careful — it is structural. The panel is a read-only view over the same
`useReducer` state the canvas draws from; it holds no annotation data of its own.
Nothing about hiding it touches an annotation, a field, or the array ordering.
The only state the panel owns is view-local (group collapse, class visibility,
row hover), and none of it is part of the canonical output. Building a region set
from `onChange` is safe with the panel hidden.

### Behaviour when the panel is hidden

Everything below works on the canvas and does not depend on the panel:

| Action           | Path                                                                |
| ---------------- | ------------------------------------------------------------------- |
| Select a shape   | Click it on the canvas; shift/⌘-click to add; drag a marquee for many |
| Select all       | `Ctrl/Cmd+A`                                                        |
| Delete           | `Delete` / `Backspace` on the selection                             |
| Relabel          | `R` with exactly one shape selected                                 |
| Zoom / pan / fit | Unchanged                                                           |

The one thing that is only in the panel is the per-class visibility filter (the
eye toggles). With the panel hidden the class filter is **not applied**, so a
consumer that flips `showAnnotationsPanel` to `false` mid-session cannot strand
hidden shapes with no control left to bring them back.

### Accessibility note

Hiding the panel removes **no** keyboard access, because the panel never provided
any. Its rows are click-only (`div` with `onClick`, no `tabIndex`, no key
handler), and the per-row relabel/delete buttons mount only on mouse hover, so
they are not tab-reachable either.

Reaching a *specific* shape by keyboard is not supported today — with or without
the panel. The keyboard paths to a selection are `Ctrl/Cmd+A`, then `Delete` or
`R` to act on it. Shape-level keyboard navigation is a real gap, but it is a
pre-existing one that this prop neither creates nor worsens. Flagged here rather
than fixed silently; it belongs in its own change.

### Documentation

- **`annotations` is initial state, not a controlled prop** — now documented
  explicitly in the README. The prop seeds internal state on mount and re-seeds
  whenever the array's **identity** changes, which discards in-progress edits and
  undo history.

  The canvas skips the re-seed when the incoming array is the exact array it last
  emitted through `onChange` (so feeding `onChange` output back in is safe), but
  it cannot skip a new array built during render. Passing a freshly built array
  each render loops: re-seed → `onChange` → parent `setState` → render → new
  array identity → re-seed, until React throws "Maximum update depth exceeded".

  Build the array once (`useMemo`) and remount with `key` when the stored set
  genuinely changes. Also documented: `onChange` fires once on mount with the
  seeded array, before the user has touched anything.

---

## 1.0.2 and earlier

Released before this changelog was kept. See the
[GitHub releases](https://github.com/astronautics44/neura-annotation-canvas/releases).
