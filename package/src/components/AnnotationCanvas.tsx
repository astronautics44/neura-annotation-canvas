"use client";

import React, {
  useReducer,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KonvaEventObject } from "konva/lib/Node";
import type { Stage as StageType } from "konva/lib/Stage";
import { Stage, Layer, Image as KonvaImage, Rect, Line, Circle, Ellipse, Group, Shape, Text } from "react-konva";
import useImage from "use-image";
import type { AnnotationGroup, CanonicalAnnotation, LabelMap, SymbolSize, ToolType } from "../types/canonical";
import type { CommentAnchor, CommentDraft, CommentInputControls, CommentTarget, CommentUndoOp } from "../types/comments";
import type { ThemeVars } from "../theme";
import { resolveTheme, themeToCssVars } from "../theme";
import { newId } from "../utils/ids";
import { GroupPopover } from "./GroupPopover";
import { formatSymbolSize, parseSymbolSize } from "../utils/symbolSize";
import { formatAnnotationCalculatedSize } from "../utils/dimensions";
import type { DrawingScale } from "../utils/drawingScale";
import { DrawingScaleEditor } from "./DrawingScaleEditor";
import { Toolbar } from "./Toolbar";
import { LabelPanel } from "./LabelPanel";
import { LabelPopover } from "./LabelPopover";
import { ShapeOpsBar } from "./ShapeOpsBar";
import { ActiveLabelBar } from "./ActiveLabelBar";
import { AnnotationChip } from "./AnnotationChip";
import { AnnotationCard } from "./AnnotationCard";
import { CommentMarkers } from "./CommentMarkers";
import { CommentComposer } from "./CommentComposer";
import { ScreenSpace } from "./ScreenSpace";
import { AnnotationShape, type AnnotationHandlers, type ShapeOps } from "./AnnotationShape";
import { LineLengthLabels } from "./LineLengthLabels";
import { CursorReadout } from "./CursorReadout";
import { createValueStore } from "./valueStore";
import {
  INITIAL_VIEWPORT, VIEWPORT_SETTLE_MS, paintViewport, screenToImage, imageToScreen as viewportToScreen,
  type Viewport,
} from "./viewport";
import {
  hollowAnnotations,
  intersectAnnotations,
  isAreaAnnotation,
  mergeAnnotations,
  subtractAnnotations,
  toggleHollow,
  type ShapeMeta,
} from "../utils/booleanOps";
import {
  MIN_ZOOM, MAX_ZOOM, CLOSE_DIST, KEY_ZOOM_STEP,
  WHEEL_ZOOM_PER_PX, PINCH_ZOOM_PER_PX, WHEEL_MAX_EXPONENT, WHEEL_LINE_PX, WHEEL_PAGE_PX,
  AUTO_COLORS, zoomBtnStyle,
  type DrawState, type Action,
} from "./canvasConstants";
import {
  hexToRgba, bboxToKonva, centroid, bboxHandles,
  slugify, annotationReducer, getAnnotationBounds, boxesIntersect, allOptional,
  optionalMarks, isShownOnCanvas, shifted, nearestEndpoint,
  toolForKey,
} from "./canvasHelpers";
import {
  bendSegment, clickPathDraft, curvesOf, distanceToChord, insertVertex, moveVertex, pathBounds, previewControl,
  removeVertex, toggleArcDraft, undoPathDraft, withCurves, withoutCurves, type PathDraft,
} from "../utils/curves";

export type { DrawingScale } from "../utils/drawingScale";

/** How close together two recolours of one group must be to share an undo step. */
const RECOLOR_STEP_MS = 1500;
/** Where the group popover opens: just under the selection bar, in screen pixels. */
const GROUP_POPOVER_TOP = 48;
/** Fallback when a mark names a class the label map does not carry. */
const DEFAULT_SHAPE_COLOR = "#ffffff";
/**
 * How close to its chord, in screen pixels, a dragged bend handle snaps the
 * segment straight again.
 */
const CURVE_SNAP_PX = 6;
/** How near an endpoint, in screen pixels, the pointer must come to snap to it. */
const SNAP_RADIUS_PX = 10;
/** The square drawn on the endpoint the pointer has snapped to, in screen pixels. */
const SNAP_MARKER_SIZE = 10;
/** In-progress drawing overlay, in screen pixels. */
const DRAW_DASH = [4, 4];
const DRAW_VERTEX_RADIUS = 4;
const DRAW_CLOSE_RADIUS = 6;
const DRAW_CENTRE_RADIUS = 3;
const HINT_OFFSET = 10;
const HINT_HEIGHT = 18;
const HINT_CHAR_WIDTH = 7;
const HINT_PADDING = 12;
const DRAW_POINT_RADIUS = 8;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Props {
  // --- required ---
  image: string;
  labels: LabelMap[];

  // --- data ---
  annotations?: CanonicalAnnotation[];
  /**
   * `groups` is the group list as it stands, and is always passed. A handler
   * taking only the annotations keeps working.
   */
  onSave: (annotations: CanonicalAnnotation[], groups: AnnotationGroup[]) => void;
  onChange?: (annotations: CanonicalAnnotation[]) => void;
  /**
   * Fires with the full label registry whenever the user creates a class from
   * a label popover or the annotations panel.
   *
   * **A consumer that lets the user create classes must listen here.** The
   * class lives in the canvas's own state under an id the canvas invented, and
   * this callback is the only way it leaves: a consumer that ignores it cannot
   * persist the class or the marks filed under it, and the next `labels` prop
   * re-seeds the registry without it.
   */
  onLabelsChange?: (labels: LabelMap[]) => void;

  // --- selection ---
  /**
   * Ids of the annotations that should be selected. Controlled — pass
   * `onSelectionChange` to track what the user does on the canvas. Omit
   * entirely to let the component own selection exactly as it always has.
   *
   * Selection is not a mutation, so this works under `readonly` too.
   */
  selectedIds?: string[];
  /**
   * Fires whenever the selection changes on the canvas: a click on a shape, a
   * marquee drag, select-all, Escape, or a click on empty space.
   *
   * Never fires for a change that came in through `selectedIds`, and never
   * fires with a set equal to the current one, so a controlled consumer that
   * echoes this straight back into `selectedIds` does not loop.
   */
  onSelectionChange?: (ids: string[]) => void;
  /**
   * Bring the selection on screen when it is off screen, by panning to centre
   * it. Applies however the selection changed, including through `selectedIds`,
   * which is what makes "click a row in my own list, show me its shape" work.
   *
   * A shape that is already visible is left where it is: panning under somebody
   * who can already see the thing they clicked is disorienting. Zoom is never
   * touched. Default: false, so nothing changes for existing consumers.
   */
  revealSelection?: boolean;

  // --- comments ---
  /**
   * Master switch for commenting. Default: **false** — with it off there is no
   * comment tool, no `M` binding, and nothing rendered, so an existing consumer
   * that never heard of this feature behaves exactly as it did before.
   *
   * Commenting is not an annotation mutation, so it stays available under
   * `readonly` — a view-only review is the main place someone leaves a note.
   */
  enableComments?: boolean;
  /**
   * Threads to draw cues for. Display-only and fully controlled: the canvas
   * never mutates this array and never reads comment content, because it has
   * none — an anchor is an id, a position and a count.
   *
   * Comments never enter the `onChange` / `onSave` payload.
   */
  comments?: CommentAnchor[];
  /**
   * The user asked for a new thread — by clicking empty canvas in comment mode
   * (free-form), clicking a shape in comment mode, or pressing `M` with one
   * shape selected (attached). Nothing exists yet: open your composer, persist,
   * then push a `CommentAnchor` into `comments`.
   *
   * The canvas collects the text itself, in a small box at the marker — so
   * `draft.text` is what the user wrote. Store it and push a `CommentAnchor`
   * into `comments`. Reading, replying and resolving stay yours.
   *
   * Return a promise — the shape `onPendingShapeCommit` uses — and the
   * provisional marker clears when it settles. Return nothing and it clears
   * when `comments` changes identity, on Escape, or on a tool change.
   */
  onCommentCreate?: (draft: CommentDraft) => void | Promise<unknown>;
  /**
   * Your own input for a new comment, in place of the plain text box and its
   * buttons: one that can tag people, for example. The canvas keeps the frame
   * around it, focuses its first field, keeps its keystrokes off the canvas'
   * shortcuts, and closes it on Escape or a click elsewhere. An input that uses
   * Escape itself calls `preventDefault()`. Leave it out for the plain box.
   */
  renderCommentInput?: (controls: CommentInputControls) => React.ReactNode;
  /**
   * A marker was clicked, or the selection was cleared. `screenPos` is the
   * marker's position in container-relative px, for anchoring a thread popover.
   */
  onCommentSelect?: (id: string | null, screenPos?: { x: number; y: number }) => void;
  /**
   * Delete the thread behind a marker. Wiring this is what makes the hover `x`
   * and the `Delete` key appear on markers — leave it off and markers are
   * read-only cues.
   */
  onCommentDelete?: (id: string) => void;
  /**
   * Undo or redo a comment operation the user performed on the canvas.
   *
   * Comment operations share the annotation undo stack, so Ctrl+Z always undoes
   * the last thing the user did, whichever kind it was. The canvas cannot carry
   * one out itself — it never held the thread's content — so it hands you an
   * intent and you apply it: `restore` puts a thread back, `remove` takes it
   * away. The two are exact inverses, so redo needs nothing extra.
   *
   * This requires you to **soft-delete**: keep a tombstone of a removed thread
   * so `restore` can bring back the conversation, not just the marker.
   *
   * Leave it unwired and comment steps still occupy the stack, deliberately: the
   * keystroke is consumed rather than falling through and reverting an unrelated
   * annotation edit.
   */
  onCommentUndo?: (op: CommentUndoOp) => void;
  /** Which thread is highlighted. Controlled; omit to let the canvas own it. */
  selectedCommentId?: string | null;

  // --- tools ---
  tools?: ToolType[];

  // --- behavior ---
  readonly?: boolean;

  // --- feature toggles ---
  /** Show zoom in / zoom out / fit buttons in the status bar. Default: true */
  showZoomControls?: boolean;
  /** Show undo / redo buttons in the toolbar. Default: true */
  showUndoRedo?: boolean;
  /** Enable Ctrl/Cmd+A to select all annotations. Default: true */
  enableSelectAll?: boolean;
  /** Show fullscreen toggle button in the status bar. Default: true */
  showFullscreen?: boolean;
  /**
   * Show the annotations list panel beside the canvas. Set false to give the
   * full container width to the canvas — nothing is reserved where the panel
   * would have been. Selection, relabelling and deletion all stay available on
   * the canvas itself. Default: true
   */
  showAnnotationsPanel?: boolean;
  /**
   * Start every class section in the annotations panel collapsed, and every
   * annotation group when grouping is on, so a drawing with many classes opens
   * on a list of headers rather than on every row. One that appears later starts
   * collapsed too. The chevrons, "collapse all" and selecting a shape on the
   * canvas still open them.
   * Default: false
   */
  annotationGroupsCollapsed?: boolean;
  /**
   * Let the user put annotations into named, coloured groups: select any mix of
   * shapes and labels, press `G` or **Group** on the selection bar, and pick or
   * name a group. A member is drawn in its group's colour instead of its label's.
   * The annotations panel lists the groups, where they are renamed, recoloured,
   * selected and deleted. Membership rides on `CanonicalAnnotation.group`.
   * Default: false, and nothing about groups appears without it.
   */
  enableGroups?: boolean;
  /**
   * The groups to start with. Initial state, exactly like `annotations`: copied
   * in, owned by the canvas afterwards, and replaced when a new array arrives.
   */
  groups?: AnnotationGroup[];
  /** Fires with the whole group list after any group is created, renamed, recoloured or deleted. */
  onGroupsChange?: (groups: AnnotationGroup[]) => void;
  /**
   * Let the user mark annotations optional: select any mix of shapes and
   * labels and press `O` or **Optional** on the selection bar. An optional
   * annotation is drawn dashed and keeps its label and its group; the flag
   * rides on `CanonicalAnnotation.optional`. What optional means is the
   * consumer's. Default: false, and the field is neither read nor drawn
   * without it.
   */
  enableOptional?: boolean;
  /**
   * When label chips are visible on annotations.
   * - "always"         — always shown when zoom ≥ 30% (default)
   * - "hover"          — only while the cursor is over the annotation
   * - "selected"       — only when the annotation is selected
   * - "hover+selected" — on hover OR when selected
   */
  labelVisibility?: "always" | "hover" | "selected" | "hover+selected";
  /**
   * How the label overlay is rendered on each annotation.
   * - "chip" — compact inline chip with label text (default)
   * - "card" — expanded detail card showing type, coordinates, size, confidence, etc.
   */
  labelDisplayMode?: "chip" | "card";
  /**
   * Gesture that commits a polyline in progress.
   * - "enter"        — press Enter to finish (default)
   * - "right-click"  — right-click anywhere on the canvas
   * - "double-click" — double-click to place the last point and finish
   */
  polylineFinishAction?: "enter" | "right-click" | "double-click";
  /**
   * Gesture that commits a count (multi-point) session in progress.
   * - "enter"        — press Enter to finish (default)
   * - "right-click"  — right-click anywhere on the canvas
   * - "double-click" — double-click to place the last point and finish
   */
  countFinishAction?: "enter" | "right-click" | "double-click";
  /**
   * Where a new vertex can be inserted when splitting an edge of a selected
   * line / polyline / polygon.
   * - "midpoint" — a fixed handle at the exact midpoint of each segment (default)
   * - "anyPoint" — hover anywhere along a segment to insert the vertex at that point
   */
  edgeSplitMode?: "midpoint" | "anyPoint";
  /**
   * Curved segments on lines and polylines. Default false.
   *
   * With it on, the handle in the middle of each segment of a selected line or
   * polyline bends that segment: drag it and the segment curves through the
   * pointer, double-click it to straighten, Alt/Option-drag it to split the
   * segment as it did before. Bends are stored in `CanonicalAnnotation.curves`
   * and measured along the curve. With it off, `curves` is neither drawn nor
   * measured, the handle splits exactly as it always has, and editing the
   * vertices of a mark that carries `curves` drops them: the person edited the
   * straight mark they could see.
   */
  enableCurves?: boolean;
  /**
   * Snapping, as PlanSwift has it. Default false.
   *
   * With it on, a click that places a point while drawing — any tool — lands
   * exactly on the end of an existing line or polyline when the pointer comes
   * within 10 screen pixels of one, and a square marks the end it will land
   * on. Dragging a vertex snaps the same way. The new mark is its own
   * annotation; it only shares the point. `F3` or the magnet in the status
   * bar turns snapping off and on, and holding Alt/Option suspends it.
   */
  enableSnap?: boolean;
  /**
   * While a line or polyline is being drawn, write each segment's real-world
   * length along it, updating live as the pointer moves. Finished shapes show
   * no lengths. Default false.
   *
   * Needs `dpi` and `drawingScale`; without them nothing is drawn. An imperial
   * scale reads in feet and inches to the nearest inch (`3'0"`), a metric one
   * as the chips do (`4.25m`).
   */
  showLineLengths?: boolean;
  /**
   * Draw every mark with thicker, fully opaque strokes and stronger fills so
   * class colours read clearly over a busy drawing. Default false.
   */
  boldAnnotations?: boolean;
  /**
   * What happens when the user deletes a vertex from a polygon that has only
   * three left — the point at which a polygon can no longer stay a polygon.
   * - "block"    — the deletion is refused, polygons always keep ≥3 vertices (default)
   * - "polyline" — the polygon degrades to a 2-point open polyline
   * - "line"     — the polygon degrades to a line
   *
   * Compound polygons (hollow / boolean-op results, which carry `meta.rings`)
   * always block — there is no meaningful open-path form for them.
   */
  polygonMinVertexAction?: "block" | "polyline" | "line";

  // --- scale ---
  /** Scanner resolution of the image in dots per inch. Required for real-world dimension display. */
  dpi?: number;
  /**
   * Drawing scale extracted by the CV engine (or set by the user).
   * value: real-world units per 1 paper unit.
   *   metric 1:100  → { value: 100, unit: "mm", label: "1:100" }
   *   imperial 1/4"=1' → { value: 48, unit: "in", label: '1/4"=1\'' }
   */
  drawingScale?: DrawingScale;
  /** Fires when the user edits the scale in the status bar. */
  onDrawingScaleChange?: (scale: DrawingScale) => void;
  /**
   * How far one wheel gesture zooms. At `1` a mouse notch is about ×1.22 and a
   * short trackpad pinch about ×2.7, each on its own gain so both feel right.
   * `0.5` halves the whole curve, `2` doubles it. Default: 1
   */
  zoomSpeed?: number;

  // --- viewport ---
  /**
   * Where the canvas opens: the zoom and pan to start at, instead of fitting the
   * image to its container.
   *
   * **Initial state, like `annotations`.** Read once, at mount, and never again:
   * the canvas owns the viewport afterwards, and a consumer that set it later
   * would be moving the view out from under the person using it. Changing it
   * does nothing.
   *
   * Omit it and nothing about this component changes — the image is fitted when
   * it loads and again whenever the container resizes, exactly as every version
   * before this one did.
   *
   * **Pass it and the canvas never fits by itself**, on load or on resize. That
   * is the point: the consumer has said where the view belongs, and a fit would
   * be this component overruling them.
   *
   * What it is for is a consumer that must remount the canvas — a React `key`
   * changed because a save gave its shapes new ids — and does not want the
   * person looking at it to lose the corner of the drawing they had zoomed into.
   * Read the viewport from `onViewportChange`, keep it, hand it back here.
   *
   * It restores the view and nothing else. Undo history does not survive a
   * remount and cannot be handed back.
   */
  initialViewport?: Viewport;
  /**
   * Fires when the viewport settles, with where it landed.
   *
   * Settles rather than continuously: a gesture is painted straight onto the
   * stage every frame and only written into React state once the events stop, and
   * this follows the state. A long trackpad pinch calls this once at the end
   * rather than sixty times on the way.
   *
   * Keep it cheap, and prefer a ref to state — it is the other half of
   * `initialViewport`, which is read at mount, so nothing needs to render from it.
   */
  onViewportChange?: (viewport: Viewport) => void;

  // --- sticky class ---
  /**
   * Master switch for the pinned-class feature — the chip, the 1–9 / 0 hotkeys,
   * the popover's "keep for next shapes" checkbox, and promptless committing.
   * When false the canvas asks for a label on every shape, as it always has.
   * Default: true
   */
  enableActiveLabel?: boolean;
  /**
   * Pins a label class so every shape drawn afterwards is committed with it and
   * the label popover never opens. Controlled — pass `onActiveLabelChange` to
   * track user edits. Omit entirely to let the component own the state.
   */
  activeLabel?: string | null;
  /** Initial pinned class when `activeLabel` is not controlled. */
  defaultActiveLabel?: string;
  /** Fires when the pinned class changes (picker, popover pin checkbox, hotkey). */
  onActiveLabelChange?: (canonicalClassId: string | null) => void;
  /**
   * Show the floating pinned-class chip above the canvas. Set false to keep the
   * feature but drive it from your own UI via `activeLabel`. Ignored when
   * `enableActiveLabel` is false. Default: true
   */
  showActiveLabelBar?: boolean;

  /**
   * When provided, replaces the built-in label popover for newly drawn shapes.
   * Resolve with label metadata to commit the shape, or null to cancel.
   * Skipped entirely while a class is pinned — the pinned label wins.
   */
  onPendingShapeCommit?: (context: {
    geometryType: string;
    phase: string;
    position: { x: number; y: number };
  }) => Promise<{
    label: string;
    symbolSize?: SymbolSize;
    meta?: Record<string, unknown>;
  } | null>;

  // --- layout ---
  className?: string;
  theme?: Partial<ThemeVars>;
}

const PENDING_SHAPE_PHASES = [
  "bbox-pending",
  "polygon-pending",
  "polyline-pending",
  "line-pending",
  "point-pending",
  "circle-pending",
  "count-pending",
] as const;

type PendingShapePhase = (typeof PENDING_SHAPE_PHASES)[number];

/**
 * One entry in the undo history.
 *
 * Annotation edits are stored as a snapshot of the array *before* the change.
 * Comment operations cannot be — the canvas has no comment data to snapshot —
 * so they are stored as a pair of inverse intents handed back to the consumer.
 * Both kinds share one stack, which is what keeps Ctrl+Z in the order the user
 * actually did things.
 */
type HistoryStep =
  | { kind: "annotations"; snapshot: CanonicalAnnotation[]; groups: AnnotationGroup[] }
  | { kind: "comment"; back: CommentUndoOp; forward: CommentUndoOp };

/** Stable empty set, so the "no class filter" case never changes identity. */
const EMPTY_HIDDEN_CLASSES: Set<string> = new Set();

function isPendingShapePhase(phase: DrawState["phase"]): phase is PendingShapePhase {
  return (PENDING_SHAPE_PHASES as readonly string[]).includes(phase);
}

/**
 * Whether two selections are the same set, so an unchanged one is never
 * announced.
 *
 * This is what stops a controlled consumer that echoes `onSelectionChange`
 * straight back into `selectedIds` from looping forever.
 */
type PathDrawing = Extract<DrawState, { phase: "polyline-drawing" | "line-drawing" }>;

/** A line or polyline being drawn, as the arc helpers see it. */
function drawDraft(draw: PathDrawing): PathDraft {
  return draw.phase === "polyline-drawing"
    ? { pts: draw.pts, curves: draw.curves, arc: draw.arc }
    : { pts: [draw.start], curves: [], arc: draw.arc };
}

/** The drawing with the arc helpers' result put back. A line keeps its one start point. */
function withDraft(draw: PathDrawing, draft: PathDraft): DrawState {
  return draw.phase === "polyline-drawing"
    ? { ...draw, pts: draft.pts, curves: draft.curves, arc: draft.arc }
    : { ...draw, arc: draft.arc };
}

/** Bounds of a mark as the canvas draws it: its bends count only when curves are on. */
function boundsOf(ann: CanonicalAnnotation, curved: boolean): { x: number; y: number; w: number; h: number } {
  const curves = curved ? curvesOf(ann) : undefined;
  return curves ? pathBounds(ann.points, curves) : getAnnotationBounds(ann);
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/** The pinned class, plus the symbol size captured when it was pinned. */
interface StickyLabel {
  id: string;
  symbolSize?: SymbolSize;
}

export function AnnotationCanvas({
  image,
  labels: labelsProp,
  annotations: initialAnnotations,
  onSave,
  onChange,
  onLabelsChange,
  selectedIds: selectedIdsProp,
  onSelectionChange,
  revealSelection = false,
  enableComments = false,
  comments,
  onCommentCreate,
  renderCommentInput,
  onCommentSelect,
  onCommentDelete,
  onCommentUndo,
  selectedCommentId,
  tools,
  readonly = false,
  showZoomControls = true,
  showUndoRedo = true,
  enableSelectAll = true,
  showFullscreen = true,
  showAnnotationsPanel = true,
  annotationGroupsCollapsed = false,
  enableGroups = false,
  enableOptional = false,
  groups: initialGroups,
  onGroupsChange,
  labelVisibility = "always",
  labelDisplayMode = "chip",
  polylineFinishAction = "enter",
  countFinishAction = "enter",
  edgeSplitMode = "midpoint",
  enableCurves = false,
  enableSnap = false,
  showLineLengths = false,
  boldAnnotations = false,
  polygonMinVertexAction = "block",
  dpi,
  drawingScale: drawingScaleProp,
  onDrawingScaleChange,
  zoomSpeed = 1,
  initialViewport,
  onViewportChange,
  enableActiveLabel = true,
  activeLabel: activeLabelProp,
  defaultActiveLabel,
  onActiveLabelChange,
  showActiveLabelBar = true,
  onPendingShapeCommit,
  className,
  theme: themeProp,
}: Props) {
  /*
   * Resolved once per theme, not once per render. This object reaches every
   * chip, card and marker as a prop, and a fresh identity on every viewport
   * change would defeat any memo below it.
   */
  const resolved = useMemo(() => resolveTheme(themeProp), [themeProp]);
  const rootRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<StageType>(null);
  const [containerSize, setContainerSize] = useState({ w: 800, h: 600 });
  const [img] = useImage(image, "anonymous");

  // Internal label registry — initialized from prop, grows when user creates labels
  const [labels, setLabels] = useState<LabelMap[]>(labelsProp);
  useEffect(() => { setLabels(labelsProp); }, [labelsProp]);

  const [annotations, dispatch] = useReducer(annotationReducer, initialAnnotations ?? []);
  const [annotationGroups, setAnnotationGroups] = useState<AnnotationGroup[]>(initialGroups ?? []);
  const annotationGroupsRef = useRef(annotationGroups);
  annotationGroupsRef.current = annotationGroups;

  // Undo/redo history (refs — don't need to trigger renders)
  const past = useRef<HistoryStep[]>([]);
  const future = useRef<HistoryStep[]>([]);
  const annotationsRef = useRef(annotations);
  const annotationHandlers = useRef(new Map<string, AnnotationHandlers>());
  annotationsRef.current = annotations;
  // Tracks last click timestamps for double-click finish detection
  const lastPolylineClickRef = useRef<number>(0);
  const lastCountClickRef = useRef<number>(0);

  // Expose undo/redo availability to the toolbar
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const [tool, setTool] = useState<ToolType>("select");
  const [panMode, setPanMode] = useState(false);
  const [draw, setDraw] = useState<DrawState>({ phase: "idle" });
  /**
   * Selection, owned here or by the consumer.
   *
   * Controlled the way `activeLabel` already is: pass `selectedIds` and the
   * prop is the truth, omit it and the internal state is. The wrapper below is
   * what lets the fifteen existing `setSelectedIds` call sites stay exactly as
   * they were, including the ones that pass an updater function.
   */
  const [selectedIdsState, setSelectedIdsState] = useState<string[]>([]);
  const selectionIsControlled = selectedIdsProp !== undefined;
  const selectedIds = selectionIsControlled ? selectedIdsProp : selectedIdsState;

  /* Read by the setter below so it can resolve an updater without depending on
     the current value, which is what keeps its identity stable across renders.
     The big keydown effect lists it in its dependencies. */
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;

  const setSelectedIds = useCallback(
    (next: string[] | ((prev: string[]) => string[])) => {
      const previous = selectedIdsRef.current;
      const value = typeof next === "function" ? next(previous) : next;
      if (sameIds(value, previous)) return;
      /* Under control the prop is the truth and the consumer echoes the change
         back; writing internal state as well would give two sources for one
         fact and a flicker on every rejected selection. */
      if (!selectionIsControlled) setSelectedIdsState(value);
      onSelectionChangeRef.current?.(value);
    },
    [selectionIsControlled],
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  /*
   * The viewport lives in a ref and is mirrored into state.
   *
   * The ref is the truth: a wheel tick or a pan mousemove writes it and paints
   * it straight onto the Konva stage, which costs one layer draw. State is
   * what React last rendered with, and it is brought up to date once the
   * gesture settles. It used to be state alone, and every one of those events
   * was a render of every shape on the sheet, with the shapes' stroke widths
   * and handle radii all divided by the scale so every prop changed too. On a
   * trackpad that is an event per frame, and on a sheet carrying a few hundred
   * marks each of them cost more than the frame.
   *
   * Anything that must hold at the instant of an input reads the ref. Anything
   * rendered reads state, and is laid out so that a stale scale is harmless:
   * strokes are drawn with `strokeScaleEnabled` off, and everything else sized
   * in screen pixels sits in a `ScreenSpace` group that `paintViewport` keeps
   * counter-scaled by name.
   */
  const [viewport, setViewport] = useState<Viewport>(initialViewport ?? INITIAL_VIEWPORT);
  const viewportRef = useRef<Viewport>(initialViewport ?? INITIAL_VIEWPORT);
  const paintedViewport = useRef<Viewport>(initialViewport ?? INITIAL_VIEWPORT);
  /*
   * Whether the consumer is placing the view, decided once at mount.
   *
   * A ref rather than reading the prop, because the answer must not change when
   * the prop does: a consumer that stops passing one mid-life has not asked for
   * the image to jump back to a fit, and one that starts passing one has not
   * asked for anything at all — `initialViewport` is initial state.
   */
  const viewportIsTheirs = useRef(initialViewport !== undefined);
  const paintFrame = useRef<number | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scale = viewport.scale;
  const stagePos = viewport;
  const [cursor] = useState(() => createValueStore<readonly [number, number]>([0, 0]));

  /*
   * Painting is per frame, not per event. A trackpad can deliver more wheel
   * events than the display has frames, and the counter-scale of a few hundred
   * groups is the one part of a paint that is not free, so the ref takes every
   * event and the stage takes the latest value once per frame.
   */
  const cancelScheduledPaint = useCallback(() => {
    if (paintFrame.current !== null) {
      cancelAnimationFrame(paintFrame.current);
      paintFrame.current = null;
    }
  }, []);

  const schedulePaint = useCallback(() => {
    if (paintFrame.current !== null) return;
    paintFrame.current = requestAnimationFrame(() => {
      paintFrame.current = null;
      const stage = stageRef.current;
      if (!stage) return;
      paintViewport(stage, viewportRef.current);
      paintedViewport.current = viewportRef.current;
      stage.draw();
    });
  }, []);

  const applyViewport = useCallback((next: Viewport, commit: "now" | "settled") => {
    viewportRef.current = next;
    if (settleTimer.current) {
      clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    if (commit === "now") {
      cancelScheduledPaint();
      setViewport(next);
      return;
    }
    schedulePaint();
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      setViewport(viewportRef.current);
    }, VIEWPORT_SETTLE_MS);
  }, [cancelScheduledPaint, schedulePaint]);

  useEffect(() => () => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    cancelScheduledPaint();
  }, [cancelScheduledPaint]);

  /*
   * A render that lands mid-gesture — a hover, say — carries the settled
   * viewport in its props, so any screen-space group it mounts is sized for
   * that, and react-konva has just written the settled stage transform back.
   * Put the stage where the ref says before the frame is painted. When state
   * is current there is nothing to do: the props already say the same thing.
   */
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const live = viewportRef.current;
    if (live === viewport && live === paintedViewport.current) return;
    paintViewport(stage, live);
    paintedViewport.current = live;
    stage.batchDraw();
  });

  const zoomBy = useCallback((factor: number) => {
    const current = viewportRef.current;
    applyViewport({ ...current, scale: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current.scale * factor)) }, "now");
  }, [applyViewport]);

  // ---------------------------------------------------------------------------
  // Comments
  //
  // The canvas holds no comment content — only which marker is highlighted,
  // which is hovered, and where an unsaved draft sits. Everything else is the
  // consumer's.
  // ---------------------------------------------------------------------------

  const [internalCommentId, setInternalCommentId] = useState<string | null>(null);
  const [hoveredCommentId, setHoveredCommentId] = useState<string | null>(null);
  const [draftComment, setDraftComment] = useState<[number, number] | null>(null);
  /** Identifies the draft in flight, so a slow composer cannot retire a newer one. */
  const draftTokenRef = useRef<string | null>(null);
  /** The comment box that is open, if any. */
  const [pendingComment, setPendingComment] = useState<
    { target: CommentTarget; at: [number, number] } | null
  >(null);

  // handleUndo/handleRedo are stable callbacks, so the live handler is reached
  // through a ref rather than by rebuilding them on every render.
  const onCommentUndoRef = useRef(onCommentUndo);
  onCommentUndoRef.current = onCommentUndo;

  /** Record a comment operation in the same history as annotation edits. */
  const pushCommentStep = useCallback((back: CommentUndoOp, forward: CommentUndoOp) => {
    past.current = [...past.current, { kind: "comment", back, forward }];
    future.current = [];
    if (past.current.length > 100) past.current = past.current.slice(-100);
    setCanUndo(true);
    setCanRedo(false);
  }, []);

  /** Empty unless commenting is switched on, so the render path stays dead by default. */
  const commentAnchors = useMemo(
    () => (enableComments ? comments ?? [] : []),
    [enableComments, comments],
  );
  const commentControlled = selectedCommentId !== undefined;
  const activeCommentId = commentControlled ? selectedCommentId ?? null : internalCommentId;

  const imageToScreen = useCallback(
    (pt: [number, number]) => viewportToScreen(viewportRef.current, pt),
    [],
  );

  const selectComment = useCallback((id: string | null, at: [number, number] | null) => {
    if (!commentControlled) setInternalCommentId(id);
    onCommentSelect?.(id, at ? imageToScreen(at) : undefined);
  }, [commentControlled, onCommentSelect, imageToScreen]);

  /** Open the comment box. Nothing is emitted until the user actually writes. */
  const beginComment = useCallback((target: CommentTarget, at: [number, number]) => {
    // Only a free-form pin gets a provisional marker; an attached one already
    // has a shape to hang off, so there is nothing extra to show.
    if (target.kind === "point") setDraftComment(at);
    setPendingComment({ target, at });
  }, []);

  const cancelComment = useCallback(() => {
    setPendingComment(null);
    setDraftComment(null);
  }, []);

  const submitComment = useCallback((written: string) => {
    const text = written.trim();
    if (!pendingComment || !text) return;
    const draft: CommentDraft = {
      id: newId(),
      target: pendingComment.target,
      screenPos: imageToScreen(pendingComment.at),
      text,
    };
    setPendingComment(null);
    draftTokenRef.current = draft.id;
    pushCommentStep(
      { action: "remove", id: draft.id },
      { action: "restore", id: draft.id },
    );
    const result = onCommentCreate?.(draft);
    // A thenable result means the consumer will tell us when the thread has
    // landed, and the provisional marker can retire.
    if (result && typeof (result as Promise<unknown>).then === "function") {
      void (result as Promise<unknown>).then(
        () => { if (draftTokenRef.current === draft.id) setDraftComment(null); },
        () => { if (draftTokenRef.current === draft.id) setDraftComment(null); },
      );
    }
  }, [pendingComment, onCommentCreate, imageToScreen, pushCommentStep]);

  const deleteComment = useCallback((id: string) => {
    // Captured before the consumer drops it, so undo can redraw the marker even
    // though only they can rebuild the conversation behind it.
    const anchor = commentAnchors.find((a) => a.id === id);
    pushCommentStep(
      { action: "restore", id, ...(anchor ? { anchor } : {}) },
      { action: "remove", id },
    );
    onCommentDelete?.(id);
    if (!commentControlled && internalCommentId === id) setInternalCommentId(null);
    setHoveredCommentId(null);
  }, [onCommentDelete, commentControlled, internalCommentId, commentAnchors, pushCommentStep]);

  // The draft marker's whole job is to cover the gap between the click and the
  // consumer storing the thread, so a new `comments` array is what retires it.
  const lastCommentsRef = useRef(comments);
  useEffect(() => {
    if (lastCommentsRef.current !== comments) {
      lastCommentsRef.current = comments;
      setDraftComment(null);
    }
  }, [comments]);
  const [spaceDown, setSpaceDown] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [draggingAnnotation, setDraggingAnnotation] = useState<{ id: string; startImg: [number, number] } | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<{ annId: string; handleIdx: number; startImg: [number, number] } | null>(null);
  const [draggingVertex, setDraggingVertex] = useState<{ annId: string; vertIdx: number; startImg: [number, number] } | null>(null);
  /** Live cursor position on a hovered edge segment, used by edgeSplitMode "anyPoint". */
  /**
   * The bend handle being dragged. `moved` holds off the undo snapshot until
   * the pointer actually moves, so the press of a double-click is not a step.
   */
  /** Snapping is on: the prop allows it and the person has not turned it off. */
  const [snapOn, setSnapOn] = useState(true);
  const snapActive = enableSnap && snapOn;
  /** The endpoint the pointer has snapped to, for the marker. Changes only when the target does. */
  const [snapTarget, setSnapTarget] = useState<[number, number] | null>(null);
  const [draggingCurve, setDraggingCurve] = useState<{ annId: string; segIdx: number; moved: boolean } | null>(null);
  const [edgeHover, setEdgeHover] = useState<{ annId: string; segIdx: number; pos: [number, number] } | null>(null);
  /** Drag-box multi-select while the select tool is active. */
  const [marquee, setMarquee] = useState<{ start: [number, number]; cur: [number, number]; additive: boolean } | null>(null);
  /** Label class ids whose annotations are hidden from the canvas (list filter). */
  const [hiddenClassesState, setHiddenClasses] = useState<Set<string>>(new Set());
  /**
   * The eye toggle in the annotations list is the only way to hide a class, and
   * the only way to bring it back. With the list hidden there is no control, so
   * the filter is not applied — otherwise a consumer flipping
   * `showAnnotationsPanel` to false mid-session would strand hidden shapes with
   * no way to restore them.
   */
  const hiddenClasses = showAnnotationsPanel ? hiddenClassesState : EMPTY_HIDDEN_CLASSES;
  /**
   * Whether optional marks are hidden from the canvas, by the Optional
   * section's eye. Applied only while that eye can be reached, for the same
   * reason as the class filter above.
   */
  const [optionalHiddenState, setOptionalHiddenState] = useState(false);
  const optionalHidden = showAnnotationsPanel && enableOptional && optionalHiddenState;

  /**
   * Pinned annotation class. While set, a finished shape is committed straight
   * away with this label instead of opening the label popover. The symbol size
   * is remembered alongside it so labels that require one stay promptless too.
   */
  const [stickyLabelState, setStickyLabelState] = useState<StickyLabel | null>(
    defaultActiveLabel ? { id: defaultActiveLabel } : null,
  );
  /** Whether the pinned-class dropdown is open. */
  const [labelPickerOpen, setLabelPickerOpen] = useState(false);

  const stickyControlled = activeLabelProp !== undefined;
  const stickyLabel: StickyLabel | null = !enableActiveLabel
    ? null
    : stickyControlled
      ? activeLabelProp
        ? stickyLabelState?.id === activeLabelProp ? stickyLabelState : { id: activeLabelProp }
        : null
      : stickyLabelState;

  /** Pin (or unpin, with null) a class and follow it with the label's default tool. */
  const setActiveLabel = useCallback((next: StickyLabel | null) => {
    if (!enableActiveLabel) return;
    // Kept even when controlled — caches the symbol size the prop can't carry
    setStickyLabelState(next);
    setLabelPickerOpen(false);
    onActiveLabelChange?.(next?.id ?? null);
    if (!next) return;
    const lm = labels.find((l) => l.canonicalClassId === next.id);
    const dt = lm?.defaultTool;
    if (dt && (!tools || tools.includes(dt))) {
      setPanMode(false);
      setTool(dt);
    }
  }, [enableActiveLabel, labels, tools, onActiveLabelChange]);

  /** Toggle canvas visibility of a set of label classes, dropping any now-hidden
   *  annotations from the current selection so hidden shapes can't be edited. */
  const handleVisibilityChange = useCallback((next: Set<string>) => {
    setHiddenClasses(next);
    setSelectedIds((prev) =>
      prev.filter((id) => {
        const ann = annotationsRef.current.find((a) => a.id === id);
        return ann ? !next.has(ann.label) : false;
      }),
    );
  }, []);

  /** Hide or show every optional mark, dropping hidden ones from the selection. */
  const handleOptionalVisibilityChange = useCallback((hide: boolean) => {
    setOptionalHiddenState(hide);
    if (!hide) return;
    setSelectedIds((prev) =>
      prev.filter((id) => annotationsRef.current.find((a) => a.id === id)?.optional !== true),
    );
  }, []);

  // Fullscreen state
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      // requestFullscreen on the root element; fall back to documentElement for compatibility
      const target = rootRef.current ?? document.documentElement;
      target.requestFullscreen({ navigationUI: "hide" }).catch((err: unknown) => {
        console.error("[annotation-engine] fullscreen request failed:", err);
      });
    } else {
      document.exitFullscreen().catch((err: unknown) => {
        console.error("[annotation-engine] exit fullscreen failed:", err);
      });
    }
  }, []);

  // Drawing scale — local override wins over prop
  const [drawingScale, setDrawingScale] = useState<DrawingScale | undefined>(drawingScaleProp);
  useEffect(() => { setDrawingScale(drawingScaleProp); }, [drawingScaleProp]);
  const [scaleEditing, setScaleEditing] = useState(false);

  // Internal clipboard — stores copied annotations for Ctrl+C / Ctrl+V
  const [clipboard, setClipboard] = useState<CanonicalAnnotation[]>([]);

  /*
   * Which annotations the relabel popover is open for.
   *
   * Many, not one: the same popover serves a double-click on a single shape
   * and a bulk change of class across a whole selection, so the only thing
   * separating those two is the length of this array.
   */
  const [relabelIds, setRelabelIds] = useState<string[]>([]);
  /** The annotations the group popover is about to act on; empty when it is closed. */
  const [groupingIds, setGroupingIds] = useState<string[]>([]);

  // Snapshot current state before a mutating action (for undo)
  const snapshot = useCallback(() => {
    past.current = [
      ...past.current,
      { kind: "annotations", snapshot: [...annotationsRef.current], groups: annotationGroupsRef.current },
    ];
    future.current = [];
    if (past.current.length > 100) past.current = past.current.slice(-100);
    setCanUndo(true);
    setCanRedo(false);
  }, []);

  // Dispatch with undo tracking
  const dispatchAndNotify = useCallback((action: Action) => {
    if (action.type !== "LOAD") snapshot();
    dispatch(action);
  }, [snapshot]);

  useEffect(() => {
    onChange?.(annotations);
  }, [annotations]); // eslint-disable-line react-hooks/exhaustive-deps

  /*
   * Not on mount: the consumer handed this list in and has nothing to learn from
   * hearing it back, and a draft that compares against what it sent would read
   * the echo as an unsaved change.
   */
  const groupsAnnounced = useRef(false);
  useEffect(() => {
    if (!groupsAnnounced.current) {
      groupsAnnounced.current = true;
      return;
    }
    onGroupsChange?.(annotationGroups);
  }, [annotationGroups]); // eslint-disable-line react-hooks/exhaustive-deps

  // The same echo guard as `annotations` below: a consumer feeding
  // `onGroupsChange` straight back must not reload what it was just given.
  useEffect(() => {
    if (initialGroups && initialGroups !== annotationGroupsRef.current) {
      setAnnotationGroups(initialGroups);
    }
  }, [initialGroups]);

  useEffect(() => {
    // Skip reloading when the incoming prop is the very array this component
    // last emitted through onChange. Controlled consumers feed onChange output
    // back into the `annotations` prop (the documented pattern); without this
    // guard that echo re-dispatches LOAD, which mutates internal state, which
    // re-fires onChange — an infinite update loop.
    if (initialAnnotations && initialAnnotations !== annotationsRef.current) {
      past.current = [];
      future.current = [];
      annotationHandlers.current.clear();
      setCanUndo(false);
      setCanRedo(false);
      dispatch({ type: "LOAD", payload: initialAnnotations });
    }
  }, [initialAnnotations]);

  // Container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setContainerSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setContainerSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const fitToScreen = useCallback(() => {
    if (!img) return;
    const padding = 32;
    const s = Math.min((containerSize.w - padding * 2) / img.width, (containerSize.h - padding * 2) / img.height, 1);
    applyViewport({ scale: s, x: (containerSize.w - img.width * s) / 2, y: (containerSize.h - img.height * s) / 2 }, "now");
  }, [img, containerSize, applyViewport]);

  /*
   * Fit the image when it loads, and again whenever the container resizes,
   * because `fitToScreen` closes over `containerSize`.
   *
   * **Unless the consumer placed the view**, in which case this never runs: they
   * passed `initialViewport`, the state above already opens there, and fitting
   * would be this component deciding it knows better. That also means a resize
   * leaves their zoom alone, which is the whole reason a consumer reaches for
   * the prop.
   */
  useEffect(() => {
    if (viewportIsTheirs.current) return;
    if (img) fitToScreen();
  }, [img, fitToScreen]);

  /*
   * Tell the consumer where the view landed, so they can hand it back through
   * `initialViewport` after a remount.
   *
   * Keyed on the settled state rather than on the ref, so a gesture reports once
   * when it stops rather than once a frame. Nothing here sets state, so a
   * consumer writing this into a ref cannot loop.
   */
  useEffect(() => { onViewportChange?.(viewport); }, [viewport, onViewportChange]);

  /**
   * Bring annotations on screen by panning to their centre, and only when at
   * least one of them is off screen.
   *
   * Leaving a visible shape where it is matters: panning under somebody who can
   * already see the thing they just clicked is disorienting, and over a list of
   * thirty rows it would mean the picture jumping on every row click.
   *
   * Zoom is never touched. A shape too small to make out is a real problem on a
   * tall strip, and the answer to it is the user's own zoom control rather than
   * a component deciding for them how close is close enough.
   */
  const revealAnnotations = useCallback((ids: readonly string[]) => {
    const centres = ids
      .map((id) => annotationsRef.current.find((a) => a.id === id))
      .filter((ann): ann is CanonicalAnnotation => ann !== undefined)
      .map((ann) => (ann.type === "point" ? ann.points[0]! : centroid(ann.points)));
    if (centres.length === 0) return;

    const current = viewportRef.current;
    const offScreen = centres.some((centre) => {
      const { x: sx, y: sy } = viewportToScreen(current, centre);
      return sx < 0 || sx > containerSize.w || sy < 0 || sy > containerSize.h;
    });
    if (!offScreen) return;

    const cx = centres.reduce((sum, c) => sum + c[0], 0) / centres.length;
    const cy = centres.reduce((sum, c) => sum + c[1], 0) / centres.length;
    applyViewport({ ...current, x: containerSize.w / 2 - cx * current.scale, y: containerSize.h / 2 - cy * current.scale }, "now");
  }, [containerSize, applyViewport]);

  /*
   * Reveal on a change of selection, never on a change of viewport.
   *
   * `revealAnnotations` reads the viewport through its ref, so it is not
   * rebuilt on a pan; the effect is still keyed to the selection alone through
   * a ref of its own, so that a change of container size cannot yank the user
   * back to a shape they scrolled away from while it was still selected.
   *
   * The frame's delay is for the one ordering that would otherwise be wrong: a
   * consumer mounting with a selection already set races the fit-to-screen
   * effect above, which lands its own `stagePos` in the following commit.
   */
  const revealRef = useRef(revealAnnotations);
  revealRef.current = revealAnnotations;
  const lastRevealed = useRef<readonly string[]>([]);

  useEffect(() => {
    if (!revealSelection || !img) return;
    if (sameIds(selectedIds, lastRevealed.current)) return;
    lastRevealed.current = selectedIds;
    if (selectedIds.length === 0) return;
    const frame = requestAnimationFrame(() => revealRef.current(selectedIds));
    return () => cancelAnimationFrame(frame);
  }, [revealSelection, img, selectedIds]);

  const handleUndo = useCallback(() => {
    if (past.current.length === 0) return;
    const step = past.current[past.current.length - 1]!;
    past.current = past.current.slice(0, -1);

    if (step.kind === "comment") {
      // The step rides to the future unchanged — `back` undoes it, `forward`
      // redoes it, so there is nothing to invert here.
      future.current = [step, ...future.current];
      // With no `onCommentUndo` wired this is a deliberate no-op: the keystroke
      // is consumed rather than falling through and reverting an unrelated
      // annotation edit the user was not thinking about.
      onCommentUndoRef.current?.(step.back);
    } else {
      future.current = [
        { kind: "annotations", snapshot: annotationsRef.current, groups: annotationGroupsRef.current },
        ...future.current,
      ];
      dispatch({ type: "LOAD", payload: step.snapshot });
      setAnnotationGroups(step.groups);
    }

    setCanUndo(past.current.length > 0);
    setCanRedo(true);
  }, []);

  const handleRedo = useCallback(() => {
    if (future.current.length === 0) return;
    const step = future.current[0]!;
    future.current = future.current.slice(1);

    if (step.kind === "comment") {
      past.current = [...past.current, step];
      onCommentUndoRef.current?.(step.forward);
    } else {
      past.current = [
        ...past.current,
        { kind: "annotations", snapshot: annotationsRef.current, groups: annotationGroupsRef.current },
      ];
      dispatch({ type: "LOAD", payload: step.snapshot });
      setAnnotationGroups(step.groups);
    }

    setCanUndo(true);
    setCanRedo(future.current.length > 0);
  }, []);

  // Clone a set of annotations with fresh IDs and a pixel offset (image-space)
  const cloneAnnotations = useCallback((
    ids: string[],
    offset: [number, number] = [20, 20],
  ): CanonicalAnnotation[] =>
    ids
      .map((id) => annotationsRef.current.find((a) => a.id === id))
      .filter((a): a is CanonicalAnnotation => a != null)
      .map((a) => ({ ...shifted(a, offset), id: newId(), source: "human" as const })),
    []);

  const selectedAreaAnnotations = useCallback((): CanonicalAnnotation[] => {
    return selectedIds
      .map((id) => annotationsRef.current.find((a) => a.id === id))
      .filter((a): a is CanonicalAnnotation => a != null && isAreaAnnotation(a));
  }, [selectedIds]);

  const applyShapeReplace = useCallback((results: CanonicalAnnotation[]) => {
    if (results.length === 0) return;
    dispatchAndNotify({
      type: "REPLACE_MANY",
      removeIds: selectedIds,
      add: results,
    });
    setSelectedIds(results.map((r) => r.id));
  }, [selectedIds, dispatchAndNotify]);

  const handleMerge = useCallback(() => {
    const results = mergeAnnotations(selectedAreaAnnotations(), newId);
    applyShapeReplace(results);
  }, [selectedAreaAnnotations, applyShapeReplace]);

  const handleSubtract = useCallback(() => {
    const results = subtractAnnotations(selectedAreaAnnotations(), newId);
    applyShapeReplace(results);
  }, [selectedAreaAnnotations, applyShapeReplace]);

  const handleIntersect = useCallback(() => {
    const results = intersectAnnotations(selectedAreaAnnotations(), newId);
    applyShapeReplace(results);
  }, [selectedAreaAnnotations, applyShapeReplace]);

  const handleCutHole = useCallback(() => {
    const results = hollowAnnotations(selectedAreaAnnotations(), newId);
    applyShapeReplace(results);
  }, [selectedAreaAnnotations, applyShapeReplace]);

  const handleToggleFill = useCallback(() => {
    const id = selectedIds[0];
    if (!id) return;
    const ann = annotationsRef.current.find((a) => a.id === id);
    if (!ann || !isAreaAnnotation(ann)) return;
    dispatchAndNotify({ type: "UPDATE", payload: toggleHollow(ann) });
  }, [selectedIds, dispatchAndNotify]);

  /**
   * Mark the selection optional, or not optional when every selected mark
   * already is. One reducer action, so one undo step and one `onChange`
   * whatever the selection's size.
   */
  const handleToggleOptional = useCallback(() => {
    if (selectedIds.length === 0) return;
    const optional = !allOptional(annotationsRef.current, selectedIds);
    dispatchAndNotify({ type: "SET_OPTIONAL_MANY", ids: selectedIds, optional });
    // Marks made optional while optional marks are hidden leave the canvas,
    // and a selection of shapes nobody can see is one nobody can act on.
    if (optional && optionalHidden) setSelectedIds([]);
  }, [selectedIds, dispatchAndNotify, optionalHidden]);

  const handleBringForward = useCallback(() => {
    const id = selectedIds[0];
    if (!id) return;
    dispatchAndNotify({ type: "REORDER", id, direction: "forward" });
  }, [selectedIds, dispatchAndNotify]);

  const handleSendBackward = useCallback(() => {
    const id = selectedIds[0];
    if (!id) return;
    dispatchAndNotify({ type: "REORDER", id, direction: "backward" });
  }, [selectedIds, dispatchAndNotify]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;

      // While a line or polyline is being drawn with curves on, Cmd/Ctrl+Z takes
      // back the last click, as PlanSwift does, rather than the last edit.
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === "z" && enableCurves
        && (draw.phase === "polyline-drawing" || draw.phase === "line-drawing")) {
        e.preventDefault();
        const draft = drawDraft(draw);
        const back = undoPathDraft(draft);
        setDraw(back ? withDraft(draw, back) : { phase: "idle" });
        return;
      }

      // Undo: Cmd/Ctrl+Z
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key === "z") {
        e.preventDefault();
        handleUndo();
        return;
      }

      // Redo: Cmd/Ctrl+Shift+Z  or  Ctrl+Y
      if (((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === "z") ||
        (e.ctrlKey && e.key === "y")) {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Copy: Cmd/Ctrl+C
      if ((e.metaKey || e.ctrlKey) && e.key === "c" && selectedIds.length > 0) {
        e.preventDefault();
        setClipboard(
          selectedIds
            .map((id) => annotationsRef.current.find((a) => a.id === id))
            .filter((a): a is CanonicalAnnotation => a != null),
        );
        return;
      }

      // Paste: Cmd/Ctrl+V
      if ((e.metaKey || e.ctrlKey) && e.key === "v" && clipboard.length > 0 && !readonly) {
        e.preventDefault();
        const copies = clipboard.map((a) => ({ ...shifted(a, [20, 20]), id: newId(), source: "human" as const }));
        // Subsequent pastes keep drifting so the user can see them stacking
        setClipboard(copies);
        snapshot();
        dispatch({ type: "ADD_MANY", payload: copies });
        setSelectedIds(copies.map((c) => c.id));
        return;
      }

      // Duplicate in place: Cmd/Ctrl+D
      if ((e.metaKey || e.ctrlKey) && e.key === "d" && selectedIds.length > 0 && !readonly) {
        e.preventDefault();
        const copies = cloneAnnotations(selectedIds);
        snapshot();
        dispatch({ type: "ADD_MANY", payload: copies });
        setSelectedIds(copies.map((c) => c.id));
        return;
      }

      // Select all: Cmd/Ctrl+A
      if (enableSelectAll && (e.metaKey || e.ctrlKey) && e.key === "a") {
        e.preventDefault();
        setSelectedIds(annotationsRef.current.filter((a) => isShownOnCanvas(a, hiddenClasses, optionalHidden)).map((a) => a.id));
        return;
      }

      if (e.code === "Space") { setSpaceDown(true); return; }

      if ((e.metaKey || e.ctrlKey) && e.key === "0") { e.preventDefault(); fitToScreen(); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === "=") { e.preventDefault(); zoomBy(KEY_ZOOM_STEP); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === "-") { e.preventDefault(); zoomBy(1 / KEY_ZOOM_STEP); return; }
      if ((e.metaKey || e.ctrlKey) && e.key === "s") { e.preventDefault(); onSave(annotationsRef.current, annotationGroupsRef.current); return; }

      // Pinned class: 1–9 pins the nth label, 0 unpins
      if (enableActiveLabel && !readonly && !e.metaKey && !e.ctrlKey && !e.altKey && /^[0-9]$/.test(e.key)) {
        if (e.key === "0") { setActiveLabel(null); return; }
        const lm = labels[Number(e.key) - 1];
        if (lm) { setActiveLabel({ id: lm.canonicalClassId }); return; }
        return;
      }

      if (enableComments && (e.key === "m" || e.key === "M") && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // Without this the same keystroke lands in the comment box it just opened.
        e.preventDefault();
        // One shape selected in select mode: comment on it directly. Otherwise
        // this is just the tool shortcut.
        if (tool === "select" && selectedIds.length === 1 && draw.phase === "idle") {
          const target = annotationsRef.current.find((a) => a.id === selectedIds[0]);
          if (target) {
            const b = getAnnotationBounds(target);
            beginComment({ kind: "annotation", annotationId: target.id }, [b.x + b.w, b.y]);
            return;
          }
        }
        setPanMode(false); setTool("comment"); setDraw({ phase: "idle" });
        return;
      }
      if (e.key === "h" || e.key === "H") { setPanMode((p) => !p); setDraw({ phase: "idle" }); return; }
      if (e.key === "Escape" && pendingComment) {
        // The comment box owns Escape while it is open — closing it should not
        // also throw the user out of comment mode.
        cancelComment();
        return;
      }
      // PlanSwift's snap key.
      if (e.key === "F3" && enableSnap) {
        e.preventDefault();
        setSnapOn((on) => !on);
        setSnapTarget(null);
        return;
      }
      // Escape while an arc is armed drops only the arc, not the path.
      if (e.key === "Escape" && (draw.phase === "polyline-drawing" || draw.phase === "line-drawing") && draw.arc) {
        setDraw({ ...draw, arc: null });
        return;
      }
      // PlanSwift's arc key: the next two clicks are the arc's middle and end.
      if ((e.key === "a" || e.key === "A") && !e.metaKey && !e.ctrlKey && !e.altKey && enableCurves && !readonly
        && (draw.phase === "polyline-drawing" || draw.phase === "line-drawing")) {
        e.preventDefault();
        setDraw(withDraft(draw, toggleArcDraft(drawDraft(draw))));
        return;
      }
      if (e.key === "Escape") {
        setMarquee(null); setPanMode(false); setTool("select"); setDraw({ phase: "idle" }); setRelabelIds([]); setGroupingIds([]);
        setDraftComment(null);
        if (enableComments && activeCommentId) selectComment(null, null);
        return;
      }
      if (e.key === "v" || e.key === "V") { setPanMode(false); setTool("select"); setDraw({ phase: "idle" }); return; }
      const keyedTool = toolForKey(e.key, tools);
      if (keyedTool) { setPanMode(false); setTool(keyedTool); setDraw({ phase: "idle" }); return; }

      // Shape boolean ops (area shapes only)
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !readonly) {
        if (e.key === "U" || e.key === "u") { e.preventDefault(); handleMerge(); return; }
        if (e.key === "I" || e.key === "i") { e.preventDefault(); handleIntersect(); return; }
        if (e.key === "H" || e.key === "h") { e.preventDefault(); handleCutHole(); return; }
        if (e.key === "O" || e.key === "o") { e.preventDefault(); handleToggleFill(); return; }
        if (e.key === "_" || e.key === "-") { e.preventDefault(); handleSubtract(); return; }
      }

      if ((e.key === "Delete" || e.key === "Backspace") && enableComments && activeCommentId && onCommentDelete) {
        e.preventDefault();
        deleteComment(activeCommentId);
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.length > 0 && !readonly) {
        if (selectedIds.length === 1) {
          dispatchAndNotify({ type: "DELETE", id: selectedIds[0]! });
        } else {
          dispatchAndNotify({ type: "DELETE_MANY", ids: selectedIds });
        }
        setSelectedIds([]);
        return;
      }

      // Relabel: R key with a selection, and not mid-draw. With more than one
      // shape selected the same keystroke is the bulk change of class.
      if ((e.key === "r" || e.key === "R") && !e.metaKey && !e.ctrlKey && selectedIds.length >= 1 && draw.phase === "idle" && !readonly) {
        e.preventDefault();
        setRelabelIds(selectedIds);
        return;
      }

      // Group: G with a selection, the same shape as R.
      if ((e.key === "g" || e.key === "G") && !e.metaKey && !e.ctrlKey && selectedIds.length >= 1 && draw.phase === "idle" && enableGroups && !readonly) {
        e.preventDefault();
        setGroupingIds(selectedIds);
        return;
      }

      // Optional: O with a selection. Plain O only: Cmd/Ctrl+Shift+O is the
      // hollow toggle above. A comment box is a textarea, which the guard at
      // the top of this handler does not cover, so it is checked here.
      if ((e.key === "o" || e.key === "O") && !e.metaKey && !e.ctrlKey && !e.altKey && selectedIds.length >= 1 && draw.phase === "idle" && enableOptional && !readonly && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        handleToggleOptional();
        return;
      }

      if (e.key === "Enter" && draw.phase === "polygon-drawing" && draw.pts.length >= 3) {
        const pos = draw.pts[draw.pts.length - 1] ?? [0, 0];
        setDraw({ phase: "polygon-pending", pts: draw.pts, pos: pos as [number, number] });
        return;
      }
      if (e.key === "Enter" && draw.phase === "polyline-drawing" && draw.pts.length >= 2 && polylineFinishAction === "enter") {
        const pos = draw.pts[draw.pts.length - 1] ?? [0, 0];
        setDraw({ phase: "polyline-pending", pts: draw.pts, pos: pos as [number, number], curves: draw.curves });
        return;
      }
      if (e.key === "Enter" && draw.phase === "count-drawing" && draw.pts.length >= 1 && countFinishAction === "enter") {
        const pos = draw.pts[draw.pts.length - 1] ?? [0, 0];
        setDraw({ phase: "count-pending", pts: draw.pts, pos: pos as [number, number] });
        return;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => { window.removeEventListener("keydown", onKeyDown); window.removeEventListener("keyup", onKeyUp); };
  }, [tools, draw, enableGroups, enableOptional, handleToggleOptional, enableSelectAll, fitToScreen, handleRedo, handleUndo, onSave, selectedIds, dispatchAndNotify, clipboard, cloneAnnotations, readonly, snapshot, relabelIds, handleMerge, handleSubtract, handleIntersect, handleCutHole, handleToggleFill, polylineFinishAction, countFinishAction, hiddenClasses, optionalHidden, labels, setActiveLabel, enableActiveLabel, tool, enableComments, activeCommentId, beginComment, deleteComment, selectComment, onCommentDelete, pendingComment, cancelComment, enableCurves, enableSnap]);

  // ---------------------------------------------------------------------------
  // Stage event handlers
  // ---------------------------------------------------------------------------

  const getImagePos = useCallback((e: KonvaEventObject<MouseEvent>): [number, number] => {
    const stage = e.target.getStage();
    if (!stage) return [0, 0];
    const ptr = stage.getPointerPosition();
    if (!ptr) return [0, 0];
    return screenToImage(viewportRef.current, ptr.x, ptr.y);
  }, []);

  /**
   * Where a point placed at `raw` lands: on the nearest visible line or
   * polyline end within reach when snapping is active, or where it was.
   */
  const snapPoint = useCallback((raw: [number, number], suspended: boolean, exclude?: string): [number, number] => {
    if (!snapActive || suspended) return raw;
    const shown = annotationsRef.current.filter((a) => isShownOnCanvas(a, hiddenClasses, optionalHidden));
    return nearestEndpoint(shown, raw, SNAP_RADIUS_PX / viewportRef.current.scale, exclude) ?? raw;
  }, [snapActive, hiddenClasses, optionalHidden]);

  /**
   * Inserts a new vertex at `pos` after segment index `segIdx`, then starts
   * dragging it. A bent segment splits into two bends tracing the same curve.
   */
  const splitEdgeAt = useCallback((ann: CanonicalAnnotation, segIdx: number, pos: [number, number]) => {
    const { ann: split, at } = insertVertex(enableCurves ? ann : withoutCurves(ann), segIdx, pos);
    const updated: CanonicalAnnotation = { ...split, type: ann.type === "line" ? "polyline" : ann.type };
    annotationsRef.current = annotationsRef.current.map((a) => a.id === ann.id ? updated : a);
    dispatchAndNotify({ type: "UPDATE", payload: updated });
    setDraggingVertex({ annId: ann.id, vertIdx: segIdx + 1, startImg: at });
    setEdgeHover(null);
  }, [dispatchAndNotify, enableCurves]);

  /** Makes segment `segIdx` of a line or polyline straight again, as one undo step. */
  const straightenSegment = useCallback((ann: CanonicalAnnotation, segIdx: number) => {
    if (readonly || !curvesOf(ann)?.[segIdx]) return;
    const updated = bendSegment(ann, segIdx, null);
    annotationsRef.current = annotationsRef.current.map((a) => a.id === ann.id ? updated : a);
    dispatchAndNotify({ type: "UPDATE", payload: updated });
  }, [readonly, dispatchAndNotify]);

  /**
   * Removes vertex `vertIdx` from a poly-based shape; the two edges that met at
   * the deleted vertex collapse into a single new edge between its neighbours.
   *
   * Open shapes (polyline/line) always stop at 2 points. A 3-vertex polygon is
   * the configurable case: `polygonMinVertexAction` decides whether the deletion
   * is refused or the shape degrades to an open line/polyline.
   */
  const deleteVertex = useCallback((ann: CanonicalAnnotation, vertIdx: number) => {
    if (readonly) return;

    const next = ann.points.filter((_, i) => i !== vertIdx) as [number, number][];
    let type = ann.type;

    if (ann.type === "polygon") {
      if (next.length < 3) {
        // Compound polygons have no open-path equivalent — the remaining rings
        // would be orphaned, so they hold the floor regardless of the setting.
        const isCompound = Boolean((ann.meta as ShapeMeta | undefined)?.rings?.length);
        if (polygonMinVertexAction === "block" || isCompound) return;
        if (next.length < 2) return;
        type = polygonMinVertexAction;
      }
    } else if (next.length < 2) {
      return;
    }

    // An open path's bends follow its vertices; the two segments meeting at an
    // inner vertex join into one straight one.
    const updated: CanonicalAnnotation = ann.type === "line" || ann.type === "polyline"
      ? removeVertex(enableCurves ? ann : withoutCurves(ann), vertIdx)
      : { ...ann, type, points: next };
    annotationsRef.current = annotationsRef.current.map((a) => (a.id === ann.id ? updated : a));
    dispatchAndNotify({ type: "UPDATE", payload: updated });
  }, [readonly, polygonMinVertexAction, dispatchAndNotify, enableCurves]);

  /**
   * Deletes a corner of a bbox. A rectangle is defined by two corners, so it
   * has no meaningful "3-corner" form — the shape is converted to a polygon
   * whose vertices are the three remaining corners, which then connect into a
   * closed triangle. `cornerIdx` is 0..3 clockwise from top-left.
   */
  const deleteBboxCorner = useCallback((ann: CanonicalAnnotation, cornerIdx: number) => {
    if (readonly || ann.type !== "bbox") return;
    const { x, y, w, h } = bboxToKonva(ann.points);
    const corners: [number, number][] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    const next = corners.filter((_, i) => i !== cornerIdx) as [number, number][];
    const updated: CanonicalAnnotation = { ...ann, type: "polygon", points: next };
    annotationsRef.current = annotationsRef.current.map((a) => (a.id === ann.id ? updated : a));
    dispatchAndNotify({ type: "UPDATE", payload: updated });
  }, [readonly, dispatchAndNotify]);


  const panStart = useRef<{ x: number; y: number; stageX: number; stageY: number } | null>(null);

  const shouldPan = useCallback((e: KonvaEventObject<MouseEvent>) =>
    panMode || spaceDown || e.evt.button === 1, [panMode, spaceDown]);

  const handleStageMouseDown = useCallback((e: KonvaEventObject<MouseEvent>) => {
    if (shouldPan(e)) {
      panStart.current = { x: e.evt.clientX, y: e.evt.clientY, stageX: viewportRef.current.x, stageY: viewportRef.current.y };
      setIsPanning(true);
      return;
    }
    const isStageClick = e.target === e.target.getStage() || e.target.name() === "bg-image";
    let imgPos = getImagePos(e);

    // Comment mode is deliberately above the readonly gate: leaving a note is
    // not an edit to the drawing.
    if (tool === "comment") {
      // A click that landed on a shape is that shape's to handle — it becomes an
      // attached thread, not a free pin.
      if (!isStageClick) return;
      beginComment({ kind: "point", at: imgPos }, imgPos);
      return;
    }

    if (readonly) return;

    if (tool !== "select") imgPos = snapPoint(imgPos, e.evt.altKey);

    if (tool === "select") {
      if (isStageClick) {
        setMarquee({ start: imgPos, cur: imgPos, additive: e.evt.shiftKey });
      }
      return;
    }
    if (tool === "bbox") { setDraw({ phase: "bbox-drawing", start: imgPos, cur: imgPos }); return; }

    if (tool === "polygon") {
      if (draw.phase === "polygon-drawing") {
        if (draw.pts.length >= 3) {
          const first = draw.pts[0]!;
          const dx = first[0] - imgPos[0], dy = first[1] - imgPos[1];
          if (Math.sqrt(dx * dx + dy * dy) * viewportRef.current.scale < CLOSE_DIST) {
            setDraw({ phase: "polygon-pending", pts: draw.pts, pos: imgPos });
            return;
          }
        }
        setDraw({ ...draw, pts: [...draw.pts, imgPos] });
      } else {
        setDraw({ phase: "polygon-drawing", pts: [imgPos], cur: imgPos });
      }
      return;
    }

    if (tool === "polyline") {
      if (draw.phase === "polyline-drawing") {
        // An arc's two clicks are never a double-click finish.
        if (polylineFinishAction === "double-click" && !draw.arc) {
          const now = Date.now();
          if (now - lastPolylineClickRef.current < 300 && draw.pts.length >= 2) {
            // Second click within 300ms — commit without adding another vertex
            lastPolylineClickRef.current = 0;
            setDraw({ phase: "polyline-pending", pts: draw.pts, pos: imgPos, curves: draw.curves });
            return;
          }
          lastPolylineClickRef.current = now;
        } else {
          lastPolylineClickRef.current = 0;
        }
        setDraw(withDraft(draw, clickPathDraft(drawDraft(draw), imgPos)));
      } else {
        if (polylineFinishAction === "double-click") lastPolylineClickRef.current = Date.now();
        setDraw({ phase: "polyline-drawing", pts: [imgPos], cur: imgPos, curves: [], arc: null });
      }
      return;
    }

    if (tool === "line") {
      if (draw.phase === "line-drawing") {
        const next = clickPathDraft(drawDraft(draw), imgPos);
        if (next.pts.length < 2) setDraw(withDraft(draw, next));
        else setDraw({ phase: "line-pending", points: [draw.start, imgPos], pos: imgPos, curve: next.curves[0] ?? null });
      } else {
        setDraw({ phase: "line-drawing", start: imgPos, cur: imgPos, arc: null });
      }
      return;
    }

    if (tool === "point") { setDraw({ phase: "point-pending", pt: imgPos, pos: imgPos }); return; }
    if (tool === "circle") { setDraw({ phase: "circle-drawing", center: imgPos, cur: imgPos }); return; }

    if (tool === "count") {
      if (draw.phase === "count-drawing") {
        if (countFinishAction === "double-click") {
          const now = Date.now();
          if (now - lastCountClickRef.current < 300 && draw.pts.length >= 1) {
            lastCountClickRef.current = 0;
            setDraw({ phase: "count-pending", pts: draw.pts, pos: imgPos });
            return;
          }
          lastCountClickRef.current = now;
        }
        setDraw({ ...draw, pts: [...draw.pts, imgPos] });
      } else {
        if (countFinishAction === "double-click") lastCountClickRef.current = Date.now();
        setDraw({ phase: "count-drawing", pts: [imgPos], cur: imgPos });
      }
      return;
    }
  }, [shouldPan, readonly, tool, draw, getImagePos, polylineFinishAction, countFinishAction, beginComment, snapPoint]);

  const handleStageMouseMove = useCallback((e: KonvaEventObject<MouseEvent>) => {
    const stage = stageRef.current;
    if (!stage) return;
    const ptr = stage.getPointerPosition();
    if (!ptr) return;
    const rawPos = screenToImage(viewportRef.current, ptr.x, ptr.y);
    // Snapping applies to points being placed: by a drawing tool, or by a
    // dragged vertex. Selecting, moving and panning use the raw position.
    const placing = (!readonly && tool !== "select" && tool !== "comment" && !panMode) || draggingVertex !== null;
    const snapped = placing ? snapPoint(rawPos, e.evt.altKey, draggingVertex?.annId) : rawPos;
    const target = snapped !== rawPos ? snapped : null;
    setSnapTarget((prev) => (prev?.[0] === target?.[0] && prev?.[1] === target?.[1] ? prev : target));
    const imgPos = placing ? snapped : rawPos;
    cursor.set(imgPos);

    if (panStart.current) {
      const dx = e.evt.clientX - panStart.current.x;
      const dy = e.evt.clientY - panStart.current.y;
      applyViewport({ ...viewportRef.current, x: panStart.current.stageX + dx, y: panStart.current.stageY + dy }, "settled");
      return;
    }

    if (marquee) {
      setMarquee({ ...marquee, cur: imgPos });
      return;
    }

    if (draw.phase === "bbox-drawing") setDraw({ ...draw, cur: imgPos });
    if (draw.phase === "polygon-drawing") setDraw({ ...draw, cur: imgPos });
    if (draw.phase === "polyline-drawing") setDraw({ ...draw, cur: imgPos });
    if (draw.phase === "line-drawing") setDraw({ ...draw, cur: imgPos });
    if (draw.phase === "circle-drawing") setDraw({ ...draw, cur: imgPos });
    if (draw.phase === "count-drawing") setDraw({ ...draw, cur: imgPos });

    if (draggingAnnotation) {
      const dx = imgPos[0] - draggingAnnotation.startImg[0];
      const dy = imgPos[1] - draggingAnnotation.startImg[1];
      // Move all selected annotations when dragging one that belongs to the selection
      const idsToMove = selectedIds.includes(draggingAnnotation.id) ? selectedIds : [draggingAnnotation.id];
      if (idsToMove.length === 1) {
        dispatch({ type: "MOVE", id: idsToMove[0]!, delta: [dx, dy] });
      } else {
        dispatch({ type: "MOVE_MANY", ids: idsToMove, delta: [dx, dy] });
      }
      setDraggingAnnotation({ ...draggingAnnotation, startImg: imgPos });
    }

    if (draggingHandle) {
      const ann = annotationsRef.current.find((a) => a.id === draggingHandle.annId);
      if (ann) {
        if (ann.type === "circle") {
          const { x, y, w } = bboxToKonva(ann.points);
          const cx = x + w / 2, cy = y + w / 2;
          const r = Math.max(4, Math.hypot(imgPos[0] - cx, imgPos[1] - cy));
          dispatch({ type: "UPDATE", payload: { ...ann, points: [[cx - r, cy - r], [cx + r, cy + r]] } });
        } else {
          const dx = imgPos[0] - draggingHandle.startImg[0];
          const dy = imgPos[1] - draggingHandle.startImg[1];
          const { x, y, w, h } = bboxToKonva(ann.points);
          const handle = bboxHandles(x, y, w, h)[draggingHandle.handleIdx];
          if (handle) {
            dispatch({ type: "UPDATE", payload: { ...ann, points: handle.resizeFn(dx, dy, ann.points as [[number, number], [number, number]]) } });
          }
        }
        setDraggingHandle({ ...draggingHandle, startImg: imgPos });
      }
    }

    if (draggingVertex) {
      const ann = annotationsRef.current.find((a) => a.id === draggingVertex.annId);
      if (ann) {
        dispatch({ type: "UPDATE", payload: moveVertex(enableCurves ? ann : withoutCurves(ann), draggingVertex.vertIdx, imgPos) });
        setDraggingVertex({ ...draggingVertex, startImg: imgPos });
      }
    }

    if (draggingCurve) {
      const ann = annotationsRef.current.find((a) => a.id === draggingCurve.annId);
      const a = ann?.points[draggingCurve.segIdx];
      const b = ann?.points[draggingCurve.segIdx + 1];
      if (ann && a && b) {
        if (!draggingCurve.moved) {
          snapshot();
          setDraggingCurve({ ...draggingCurve, moved: true });
        }
        const straight = distanceToChord(imgPos, a, b) * viewportRef.current.scale < CURVE_SNAP_PX;
        const updated = bendSegment(ann, draggingCurve.segIdx, straight ? null : imgPos);
        annotationsRef.current = annotationsRef.current.map((x) => (x.id === ann.id ? updated : x));
        dispatch({ type: "UPDATE", payload: updated });
      }
    }
  }, [draw, cursor, applyViewport, draggingAnnotation, draggingHandle, draggingVertex, draggingCurve, snapshot, selectedIds, dispatch, marquee, enableCurves, readonly, tool, panMode, snapPoint]);

  const handleStageMouseUp = useCallback((e: KonvaEventObject<MouseEvent>) => {
    if (panStart.current) {
      panStart.current = null;
      setIsPanning(false);
      applyViewport(viewportRef.current, "now");
      return;
    }

    if (marquee) {
      const box = bboxToKonva([marquee.start, marquee.cur]);
      const dragged = box.w > 4 || box.h > 4;
      if (!dragged) {
        if (!marquee.additive) setSelectedIds([]);
      } else {
        const hits = annotationsRef.current
          .filter((ann) => isShownOnCanvas(ann, hiddenClasses, optionalHidden))
          .filter((ann) => boxesIntersect(box, boundsOf(ann, enableCurves)))
          .map((ann) => ann.id);
        if (marquee.additive) {
          setSelectedIds((prev) => [...new Set([...prev, ...hits])]);
        } else {
          setSelectedIds(hits);
        }
      }
      setMarquee(null);
      return;
    }

    if (readonly) return;
    const imgPos = snapPoint(getImagePos(e), e.evt.altKey);
    if (draw.phase === "bbox-drawing") {
      const { w, h } = bboxToKonva([draw.start, imgPos]);
      if (w < 8 || h < 8) { setDraw({ phase: "idle" }); return; }
      setDraw({ phase: "bbox-pending", points: [draw.start, imgPos], pos: imgPos });
    }
    if (draw.phase === "circle-drawing") {
      const r = Math.hypot(imgPos[0] - draw.center[0], imgPos[1] - draw.center[1]);
      if (r < 4) { setDraw({ phase: "idle" }); return; }
      const [cx, cy] = draw.center;
      setDraw({ phase: "circle-pending", points: [[cx - r, cy - r], [cx + r, cy + r]], pos: imgPos });
    }
    setDraggingAnnotation(null);
    setDraggingHandle(null);
    setDraggingVertex(null);
    setDraggingCurve(null);
  }, [readonly, draw, getImagePos, marquee, hiddenClasses, optionalHidden, enableCurves, snapPoint]);

  const handleStageContextMenu = useCallback((e: KonvaEventObject<MouseEvent>) => {
    if (polylineFinishAction === "right-click" && draw.phase === "polyline-drawing" && draw.pts.length >= 2) {
      e.evt.preventDefault();
      const pos = draw.pts[draw.pts.length - 1]!;
      setDraw({ phase: "polyline-pending", pts: draw.pts, pos, curves: draw.curves });
      return;
    }
    if (countFinishAction === "right-click" && draw.phase === "count-drawing" && draw.pts.length >= 1) {
      e.evt.preventDefault();
      const pos = draw.pts[draw.pts.length - 1]!;
      setDraw({ phase: "count-pending", pts: draw.pts, pos });
    }
  }, [polylineFinishAction, countFinishAction, draw]);

  const handleWheel = useCallback((e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const ptr = stage.getPointerPosition();
    if (!ptr) return;
    /*
     * The step follows the gesture rather than the event count.
     *
     * A mouse wheel notch is one event with a large `deltaY`; a trackpad pinch
     * or two-finger scroll is dozens of events with small ones. A fixed factor
     * per event made the second gesture jump a full step on every one of those,
     * so zooming read as a staircase. Scaling by the delta makes a small
     * movement a small change and a notch the same step it always was, and
     * `deltaMode` is honoured so a browser reporting lines or pages rather than
     * pixels gets the same feel, and a pinch gets its own gain. `zoomSpeed`
     * tunes the whole curve.
     */
    const pixels = e.evt.deltaY * (e.evt.deltaMode === 1 ? WHEEL_LINE_PX : e.evt.deltaMode === 2 ? WHEEL_PAGE_PX : 1);
    // A pinch arrives as a wheel event with ctrlKey, in small deltas; a notch
    // does not. They get different gains, or one of them is wrong. See the
    // constants for the calibration.
    const gain = e.evt.ctrlKey ? PINCH_ZOOM_PER_PX : WHEEL_ZOOM_PER_PX;
    const exponent = Math.max(-WHEEL_MAX_EXPONENT, Math.min(WHEEL_MAX_EXPONENT, -pixels * gain * zoomSpeed));
    const factor = Math.exp(exponent);
    const current = viewportRef.current;
    const newScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, current.scale * factor));
    if (newScale === current.scale) return;
    const [mouseX, mouseY] = screenToImage(current, ptr.x, ptr.y);
    applyViewport({ scale: newScale, x: ptr.x - mouseX * newScale, y: ptr.y - mouseY * newScale }, "settled");
  }, [zoomSpeed, applyViewport]);

  /*
   * `readonly` is deliberately not a guard here, and this is a fix rather than a
   * new feature.
   *
   * Selecting a shape mutates nothing, and every other way of selecting one
   * already worked under `readonly`: a marquee drag selects, clicking empty
   * space clears, Ctrl+A selects all, and a click on a row of the annotations
   * panel selects. Only a direct click on the shape itself was refused, so a
   * view-only embed had a selection a user could reach four ways and not the
   * obvious one. Dragging and deleting keep their own `readonly` guards, in
   * `handleAnnotationMouseDown` and `onDeleteSelected`, because those do mutate.
   */
  const handleAnnotationClick = useCallback((id: string, e: KonvaEventObject<MouseEvent>) => {
    // The middle button is the pan gesture, never a selection.
    if (e.evt.button !== 0) return;
    if (tool === "comment" && !panMode) {
      e.cancelBubble = true;
      const target = annotationsRef.current.find((a) => a.id === id);
      if (!target) return;
      const b = getAnnotationBounds(target);
      beginComment({ kind: "annotation", annotationId: id }, [b.x + b.w, b.y]);
      return;
    }
    if (tool !== "select" || panMode) return;
    e.cancelBubble = true;
    if (e.evt.shiftKey || e.evt.metaKey || e.evt.ctrlKey) {
      setSelectedIds((prev) =>
        prev.includes(id) ? prev.filter((sid) => sid !== id) : [...prev, id],
      );
    } else if (!selectedIds.includes(id)) {
      // Plain click on an unselected annotation replaces the selection.
      setSelectedIds([id]);
    }
    // Plain click on an already-selected annotation keeps the current multi-selection
    // so the user can drag the group without collapsing it.
  }, [tool, panMode, selectedIds, setSelectedIds, beginComment]);

  const handleAnnotationMouseDown = useCallback((id: string, e: KonvaEventObject<MouseEvent>) => {
    // A pan that starts over a mark is still a pan. Without this the shape
    // swallowed the press and dragged itself instead, so space-dragging or
    // middle-dragging across a busy sheet moved a mark rather than the sheet,
    // and the denser the drawing the harder that was to avoid.
    if (shouldPan(e)) return;
    if (tool !== "select" || readonly || panMode) return;
    e.cancelBubble = true;

    // Modifier clicks toggle selection on mouse-up; don't start a drag here.
    if (e.evt.shiftKey || e.evt.metaKey || e.evt.ctrlKey) return;

    if (e.evt.altKey) {
      // Alt+drag: duplicate the selection (or just this annotation) and drag the copies
      const idsToClone = selectedIds.includes(id) ? selectedIds : [id];
      const copies = cloneAnnotations(idsToClone, [0, 0]);
      snapshot();
      dispatch({ type: "ADD_MANY", payload: copies });
      setSelectedIds(copies.map((c) => c.id));
      // Drag the copy that corresponds to the annotation the user grabbed
      const cloneIdx = idsToClone.indexOf(id);
      const dragId = copies[cloneIdx]?.id ?? copies[0]?.id;
      if (dragId) setDraggingAnnotation({ id: dragId, startImg: getImagePos(e) });
      return;
    }

    // Keep existing selection when clicking a selected annotation (so drag moves all)
    if (!selectedIds.includes(id)) {
      setSelectedIds([id]);
    }
    // Snapshot once here — drag moves use raw dispatch so no per-frame cloning
    snapshot();
    setDraggingAnnotation({ id, startImg: getImagePos(e) });
  }, [tool, readonly, panMode, shouldPan, getImagePos, selectedIds, cloneAnnotations, snapshot]);

  const commitPendingShape = useCallback((
    pendingDraw: DrawState,
    result: { label: string; symbolSize?: SymbolSize; meta?: Record<string, unknown> },
  ) => {
    const meta: Record<string, unknown> = { ...(result.meta ?? {}) };
    if (result.symbolSize) meta.symbolSize = result.symbolSize;
    const base = {
      label: result.label,
      source: "human" as const,
      ...(Object.keys(meta).length > 0 ? { meta } : {}),
    };

    if (pendingDraw.phase === "bbox-pending") {
      dispatchAndNotify({ type: "ADD", payload: { id: newId(), type: "bbox", points: pendingDraw.points, ...base } });
    } else if (pendingDraw.phase === "polygon-pending") {
      dispatchAndNotify({ type: "ADD", payload: { id: newId(), type: "polygon", points: pendingDraw.pts, ...base } });
    } else if (pendingDraw.phase === "polyline-pending") {
      dispatchAndNotify({ type: "ADD", payload: withCurves({ id: newId(), type: "polyline", points: pendingDraw.pts, ...base }, pendingDraw.curves) });
    } else if (pendingDraw.phase === "line-pending") {
      dispatchAndNotify({ type: "ADD", payload: withCurves({ id: newId(), type: "line", points: pendingDraw.points, ...base }, [pendingDraw.curve]) });
    } else if (pendingDraw.phase === "point-pending") {
      dispatchAndNotify({ type: "ADD", payload: { id: newId(), type: "point", points: [pendingDraw.pt], ...base } });
    } else if (pendingDraw.phase === "circle-pending") {
      dispatchAndNotify({ type: "ADD", payload: { id: newId(), type: "circle", points: pendingDraw.points, ...base } });
    } else if (pendingDraw.phase === "count-pending") {
      const pts = pendingDraw.pts;
      snapshot();
      dispatch({
        type: "ADD_MANY",
        payload: pts.map((pt) => ({
          id: newId(),
          type: "point" as const,
          points: [pt] as [number, number][],
          ...base,
        })),
      });
    }
  }, [dispatch, dispatchAndNotify, snapshot]);

  const handleLabelSelect = useCallback((label: string, symbolSize?: SymbolSize) => {
    const meta = symbolSize ? { symbolSize } : undefined;
    const base = { label, source: "human" as const, ...(meta ? { meta } : {}) };
    if (draw.phase === "bbox-pending") {
      dispatchAndNotify({ type: "ADD", payload: { id: newId(), type: "bbox", points: draw.points, ...base } });
    } else if (draw.phase === "polygon-pending") {
      dispatchAndNotify({ type: "ADD", payload: { id: newId(), type: "polygon", points: draw.pts, ...base } });
    } else if (draw.phase === "polyline-pending") {
      dispatchAndNotify({ type: "ADD", payload: withCurves({ id: newId(), type: "polyline", points: draw.pts, ...base }, draw.curves) });
    } else if (draw.phase === "line-pending") {
      dispatchAndNotify({ type: "ADD", payload: withCurves({ id: newId(), type: "line", points: draw.points, ...base }, [draw.curve]) });
    } else if (draw.phase === "point-pending") {
      dispatchAndNotify({ type: "ADD", payload: { id: newId(), type: "point", points: [draw.pt], ...base } });
    } else if (draw.phase === "circle-pending") {
      dispatchAndNotify({ type: "ADD", payload: { id: newId(), type: "circle", points: draw.points, ...base } });
    } else if (draw.phase === "count-pending") {
      const pts = draw.pts;
      snapshot();
      dispatch({ type: "ADD_MANY", payload: pts.map((pt) => ({ id: newId(), type: "point" as const, points: [pt] as [number, number][], ...base })) });
    }
    setDraw({ phase: "idle" });
  }, [draw, dispatchAndNotify, snapshot]);

  /** Resolved pinned label, or null when the popover still has to be shown. */
  const stickyLabelMap = stickyLabel
    ? labels.find((l) => l.canonicalClassId === stickyLabel.id)
    : undefined;
  const stickySymbolSize = stickyLabel?.symbolSize;
  const stickyCommit = useMemo<{ label: string; symbolSize?: SymbolSize } | null>(() => {
    if (!enableActiveLabel || !stickyLabelMap || readonly) return null;
    // A label that demands a symbol size can only skip the popover once one was
    // captured at pin time — otherwise it would commit incomplete data
    if (stickyLabelMap.symbolSize === "required" && !stickySymbolSize) return null;
    return {
      label: stickyLabelMap.canonicalClassId,
      ...(stickySymbolSize ? { symbolSize: stickySymbolSize } : {}),
    };
  }, [enableActiveLabel, stickyLabelMap, stickySymbolSize, readonly]);

  const stickyCommitSessionRef = useRef<string | null>(null);

  // Pinned class: commit the finished shape immediately, no popover
  useEffect(() => {
    if (!stickyCommit || !isPendingShapePhase(draw.phase)) {
      if (!isPendingShapePhase(draw.phase)) stickyCommitSessionRef.current = null;
      return;
    }
    const pos = (draw as { pos: [number, number] }).pos;
    const sessionId = `${draw.phase}:${pos[0]},${pos[1]}`;
    if (stickyCommitSessionRef.current === sessionId) return;
    stickyCommitSessionRef.current = sessionId;

    commitPendingShape(draw, stickyCommit);
    setDraw({ phase: "idle" });
  }, [draw, stickyCommit, commitPendingShape]);

  const shapeCommitSessionRef = useRef<string | null>(null);

  useEffect(() => {
    if (stickyCommit || !onPendingShapeCommit || !isPendingShapePhase(draw.phase)) {
      if (!isPendingShapePhase(draw.phase)) {
        shapeCommitSessionRef.current = null;
      }
      return;
    }

    const capturedDraw = draw;
    const pos = (capturedDraw as { pos: [number, number] }).pos;
    const sessionId = `${draw.phase}:${pos[0]},${pos[1]}`;
    if (shapeCommitSessionRef.current === sessionId) return;
    shapeCommitSessionRef.current = sessionId;

    const phase = capturedDraw.phase;
    const geometryType = phase.replace(/-pending$/, "");

    void onPendingShapeCommit({
      geometryType,
      phase,
      position: { x: pos[0], y: pos[1] },
    }).then((result) => {
      shapeCommitSessionRef.current = null;
      if (!isPendingShapePhase(phase) || capturedDraw.phase !== phase) return;

      if (!result) {
        setDraw({ phase: "idle" });
        return;
      }

      commitPendingShape(capturedDraw, result);
      setDraw({ phase: "idle" });
    });
  }, [draw, onPendingShapeCommit, commitPendingShape]);

  const applyRelabel = useCallback((annId: string, label: string, symbolSize?: SymbolSize) => {
    const ann = annotations.find((a) => a.id === annId);
    if (!ann) return;
    const nextMeta = { ...ann.meta };
    if (symbolSize) nextMeta.symbolSize = symbolSize;
    else delete nextMeta.symbolSize;
    const hasMeta = Object.keys(nextMeta).length > 0;
    const { meta: _prevMeta, ...rest } = ann;
    dispatchAndNotify({
      type: "UPDATE",
      payload: {
        ...rest,
        label,
        ...(hasMeta ? { meta: nextMeta } : {}),
      },
    });
  }, [annotations, dispatchAndNotify]);

  /**
   * Move a whole set of annotations onto one class, as a single undo step and a
   * single `onChange`.
   *
   * This is the bulk path, and it differs from `applyRelabel` in what it does
   * with symbol size on purpose. Relabelling one shape through the popover
   * means "this shape's size is now what the popover says", empty included, so
   * an empty field clears it. Doing that to a hundred shapes at once would wipe
   * a hundred hand-entered takeoff dimensions to make one class change, so here
   * a size is written only when the popover actually collected one, and every
   * annotation otherwise keeps the size it already had.
   */
  const applyRelabelMany = useCallback((ids: string[], label: string, symbolSize?: SymbolSize) => {
    if (ids.length === 0) return;
    dispatchAndNotify({
      type: "RELABEL_MANY",
      ids,
      label,
      ...(symbolSize ? { symbolSize } : {}),
    });
  }, [dispatchAndNotify]);

  /** Route the shared popover to the single- or many-shape path by count. */
  const commitRelabel = useCallback((ids: string[], label: string, symbolSize?: SymbolSize) => {
    if (ids.length === 1) applyRelabel(ids[0]!, label, symbolSize);
    else applyRelabelMany(ids, label, symbolSize);
  }, [applyRelabel, applyRelabelMany]);

  const handlePopoverCancel = useCallback(() => setDraw({ phase: "idle" }), []);

  const handleCreateLabel = useCallback((displayName: string): string => {
    const base = slugify(displayName);
    let id = base;
    let n = 2;
    while (labels.some((l) => l.canonicalClassId === id)) { id = `${base}-${n++}`; }
    const usedColors = new Set(labels.map((l) => l.color));
    const color = AUTO_COLORS.find((c) => !usedColors.has(c)) ?? AUTO_COLORS[labels.length % AUTO_COLORS.length]!;
    const newLabel: LabelMap = { canonicalClassId: id, displayName, color };
    setLabels((prev) => {
      const next = [...prev, newLabel];
      onLabelsChange?.(next);
      return next;
    });
    return id;
  }, [labels, onLabelsChange]);

  const createLabel = readonly ? undefined : handleCreateLabel;

  // ── Groups ──

  const groupColorById = useMemo(
    () => new Map(enableGroups ? annotationGroups.map((g) => [g.id, g.color]) : []),
    [enableGroups, annotationGroups],
  );
  /** A member's group colour, or undefined to fall back to its label's. */
  const groupColorOf = (ann: CanonicalAnnotation): string | undefined =>
    ann.group === undefined ? undefined : groupColorById.get(ann.group);

  const groupMemberCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ann of annotations) {
      if (ann.group !== undefined) counts.set(ann.group, (counts.get(ann.group) ?? 0) + 1);
    }
    return counts;
  }, [annotations]);

  /** Move annotations into a group, or out of every group with `null`. One undo step. */
  const assignGroup = useCallback((ids: string[], groupId: string | null) => {
    if (ids.length === 0) return;
    dispatchAndNotify({ type: "SET_GROUP_MANY", ids, group: groupId });
  }, [dispatchAndNotify]);

  /**
   * A new group, with these annotations in it, as one undo step. Its colour is
   * the first of the palette no group on this image uses yet.
   */
  const createGroup = useCallback((name: string, ids: string[]) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    snapshot();
    const used = new Set(annotationGroupsRef.current.map((g) => g.color.toLowerCase()));
    const color =
      AUTO_COLORS.find((c) => !used.has(c.toLowerCase())) ??
      AUTO_COLORS[annotationGroupsRef.current.length % AUTO_COLORS.length]!;
    const group: AnnotationGroup = { id: newId(), name: trimmed, color };
    setAnnotationGroups((prev) => [...prev, group]);
    if (ids.length > 0) dispatch({ type: "SET_GROUP_MANY", ids, group: group.id });
  }, [snapshot]);

  const renameGroup = useCallback((id: string, name: string) => {
    const trimmed = name.trim();
    const current = annotationGroupsRef.current.find((g) => g.id === id);
    if (!trimmed || !current || current.name === trimmed) return;
    snapshot();
    setAnnotationGroups((prev) => prev.map((g) => (g.id === id ? { ...g, name: trimmed } : g)));
  }, [snapshot]);

  /*
   * A colour picker reports every position the pointer passes through. One drag
   * across the picker is one decision, so it is one undo step: a change to the
   * same group within a moment of the last one joins the step already taken.
   */
  const lastRecolor = useRef<{ id: string; at: number } | null>(null);
  const recolorGroup = useCallback((id: string, color: string) => {
    const now = Date.now();
    const last = lastRecolor.current;
    if (!last || last.id !== id || now - last.at > RECOLOR_STEP_MS) snapshot();
    lastRecolor.current = { id, at: now };
    setAnnotationGroups((prev) => prev.map((g) => (g.id === id ? { ...g, color } : g)));
  }, [snapshot]);

  /** Delete a group and ungroup its members. No annotation is deleted. One undo step. */
  const deleteGroup = useCallback((id: string) => {
    snapshot();
    setAnnotationGroups((prev) => prev.filter((g) => g.id !== id));
    dispatch({ type: "CLEAR_GROUP", group: id });
  }, [snapshot]);

  const selectGroupMembers = useCallback((id: string) => {
    const ids = annotationsRef.current.filter((a) => a.group === id).map((a) => a.id);
    setSelectedIds(ids);
    revealRef.current(ids);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** The Optional section's name: select every optional mark the canvas shows. */
  const selectOptionalMarks = useCallback(() => {
    const ids = optionalMarks(annotationsRef.current)
      .filter((a) => isShownOnCanvas(a, hiddenClasses, optionalHidden))
      .map((a) => a.id);
    setSelectedIds(ids);
    revealRef.current(ids);
  }, [hiddenClasses, optionalHidden]); // eslint-disable-line react-hooks/exhaustive-deps

  const groupingEnabled = enableGroups && !readonly;

  /*
   * The annotations panel's handlers, held stable so the panel can be memoised.
   *
   * The panel is a row per annotation, and every one of them is DOM. Given a
   * fresh closure on each render it re-rendered all of those rows on every
   * hover and every selection change, because those are state on this
   * component and each is a render of it. The rows read neither.
   */
  const handlePanelSelect = useCallback((id: string, additive: boolean) => {
    if (additive) {
      setSelectedIds((prev) =>
        prev.includes(id) ? prev.filter((sid) => sid !== id) : [...prev, id],
      );
    } else {
      setSelectedIds([id]);
    }
    // Raising the clicked annotation reorders the array, and array order
    // is part of the onSave/onChange payload — so it is a mutation, and
    // readonly means no mutations.
    if (!readonly) dispatch({ type: "BRING_TO_TOP", id });
    // The same centre-if-off-screen the `revealSelection` prop uses, so
    // the built-in list and a consumer's own list behave identically. Through
    // the ref, because `revealAnnotations` itself is rebuilt on every viewport
    // change and depending on it here would hand the panel a new handler on
    // every one of them, which is the churn this handler exists to stop.
    revealRef.current([id]);
  }, [readonly, setSelectedIds, dispatch]);

  /**
   * Select a set of rows outright — a shift-click range, or a whole class from
   * its group header. No `BRING_TO_TOP` here, unlike the single-row path:
   * raising a hundred shapes at once would reorder the payload wholesale to no
   * visible end.
   */
  const handlePanelSelectMany = useCallback((ids: string[]) => {
    setSelectedIds(ids);
    revealRef.current(ids);
  }, [setSelectedIds]);

  const handlePanelDelete = useCallback((id: string) => {
    dispatchAndNotify({ type: "DELETE", id });
    setSelectedIds((prev) => prev.filter((sid) => sid !== id));
  }, [dispatchAndNotify, setSelectedIds]);

  const handlePanelDeleteSelected = useCallback(() => {
    if (selectedIds.length === 0 || readonly) return;
    if (selectedIds.length === 1) {
      dispatchAndNotify({ type: "DELETE", id: selectedIds[0]! });
    } else {
      dispatchAndNotify({ type: "DELETE_MANY", ids: selectedIds });
    }
    setSelectedIds([]);
  }, [selectedIds, readonly, dispatchAndNotify, setSelectedIds]);

  const popoverPos = (): { x: number; y: number } | null => {
    if (!["bbox-pending", "polygon-pending", "polyline-pending", "line-pending", "point-pending", "circle-pending", "count-pending"].includes(draw.phase)) return null;
    const pos = (draw as { pos: [number, number] }).pos;
    return { x: pos[0] * scale + stagePos.x, y: pos[1] * scale + stagePos.y };
  };

  const pPos = popoverPos();

  const dimensionContext = useMemo(
    () => (dpi !== undefined && drawingScale ? { dpi, drawingScale } : undefined),
    [dpi, drawingScale],
  );

  // Screen position for the relabel popover — top-left corner of the annotation,
  // or of the first of them when the popover is relabelling a whole selection.
  const relabelPos = (() => {
    if (relabelIds.length === 0) return null;
    const ann = annotations.find((a) => a.id === relabelIds[0]);
    if (!ann) return null;
    let imgX: number, imgY: number;
    if (ann.type === "bbox" || ann.type === "circle") {
      imgX = Math.min(ann.points[0]![0], ann.points[1]![0]);
      imgY = Math.min(ann.points[0]![1], ann.points[1]![1]);
    } else if (ann.type === "point") {
      imgX = ann.points[0]![0];
      imgY = ann.points[0]![1];
    } else {
      const c = centroid(ann.points);
      imgX = c[0]; imgY = c[1];
    }
    return { x: imgX * scale + stagePos.x, y: imgY * scale + stagePos.y };
  })();

  // Detect when the image is scrolled/panned entirely out of view
  const imageOutOfView = img != null && (
    stagePos.x + img.width * scale < 0 ||
    stagePos.x > containerSize.w ||
    stagePos.y + img.height * scale < 0 ||
    stagePos.y > containerSize.h
  );

  // Covers every route out of comment mode — toolbar, hotkey, Escape.
  useEffect(() => { setDraftComment(null); }, [tool]);

  const visibleAnnotations = useMemo(
    () => annotations.filter((a) => isShownOnCanvas(a, hiddenClasses, optionalHidden)),
    [annotations, hiddenClasses, optionalHidden],
  );

  const labelsById = useMemo(
    () => new Map(labels.map((l) => [l.canonicalClassId, l])),
    [labels],
  );

  const imageBounds = useMemo(
    () => (img ? { width: img.width, height: img.height } : undefined),
    [img],
  );

  const stageCursor = isPanning ? "grabbing"
    : panMode ? "grab"
      : spaceDown ? "grab"
        : tool === "select" && !readonly ? "crosshair"
          : tool === "select" ? "default"
            : "crosshair";

  // ---------------------------------------------------------------------------
  // Render annotations
  // ---------------------------------------------------------------------------

  const handleAnnotationDblClick = useCallback((id: string, e: KonvaEventObject<MouseEvent>) => {
    if (tool !== "select" || readonly) return;
    e.cancelBubble = true;
    setSelectedIds([id]);
    setRelabelIds([id]);
  }, [tool, readonly, setSelectedIds]);

  /*
   * One handler set per annotation, held for the life of the shape.
   *
   * react-konva rebinds an event whenever the prop's identity changes, and a
   * closure written inline in the render is new every time. With five events
   * on every shape, a render of this component was five unbinds and five binds
   * per mark, thousands of calls on a busy sheet, before a pixel moved. The
   * handlers here close over the annotation id and dispatch through a ref to
   * whatever the current callbacks are, so their identity never changes and
   * a shape whose props are otherwise unchanged costs nothing to reconcile.
   */
  const annotationEvents = useRef({ click: handleAnnotationClick, mouseDown: handleAnnotationMouseDown, dblClick: handleAnnotationDblClick });
  useLayoutEffect(() => {
    annotationEvents.current = { click: handleAnnotationClick, mouseDown: handleAnnotationMouseDown, dblClick: handleAnnotationDblClick };
  });

  /*
   * Everything a shape does to the canvas, as one object built once.
   *
   * Each method reads the current implementation through a ref, so the object
   * a shape holds never changes identity and the memo below it holds across a
   * render that changed none of that shape's own inputs.
   */
  const shapeCallbacks = useRef({ snapshot, getImagePos, splitEdgeAt, deleteVertex, deleteBboxCorner, straightenSegment, readonly });
  useLayoutEffect(() => {
    shapeCallbacks.current = { snapshot, getImagePos, splitEdgeAt, deleteVertex, deleteBboxCorner, straightenSegment, readonly };
  });

  const [shapeOps] = useState<ShapeOps>(() => ({
    snapshot: () => shapeCallbacks.current.snapshot(),
    imagePosOf: (e) => shapeCallbacks.current.getImagePos(e),
    beginHandleDrag: (annId, handleIdx, startImg) => setDraggingHandle({ annId, handleIdx, startImg }),
    beginVertexDrag: (annId, vertIdx, startImg) => setDraggingVertex({ annId, vertIdx, startImg }),
    splitEdgeAt: (ann, segIdx, pos) => shapeCallbacks.current.splitEdgeAt(ann, segIdx, pos),
    deleteVertex: (ann, vertIdx) => shapeCallbacks.current.deleteVertex(ann, vertIdx),
    deleteBboxCorner: (ann, cornerIdx) => shapeCallbacks.current.deleteBboxCorner(ann, cornerIdx),
    hoverEdge: (hover) => setEdgeHover(hover),
    beginCurveDrag: (annId, segIdx) => {
      if (!shapeCallbacks.current.readonly) setDraggingCurve({ annId, segIdx, moved: false });
    },
    straightenSegment: (ann, segIdx) => shapeCallbacks.current.straightenSegment(ann, segIdx),
  }));

  const handlersFor = useCallback((id: string): AnnotationHandlers => {
    const cached = annotationHandlers.current.get(id);
    if (cached) return cached;
    const created: AnnotationHandlers = {
      onClick: (e) => annotationEvents.current.click(id, e),
      onMouseDown: (e) => annotationEvents.current.mouseDown(id, e),
      onDblClick: (e) => annotationEvents.current.dblClick(id, e),
      // A pan drags the pointer across marks by definition, and a hover
      // nobody asked for is a render nobody needed.
      onMouseEnter: () => { if (!panStart.current) setHoveredId(id); },
      onMouseLeave: () => setHoveredId(null),
    };
    annotationHandlers.current.set(id, created);
    return created;
  }, []);

  const renderAnnotation = (ann: CanonicalAnnotation) => {
    const lm = labelsById.get(ann.label);
    const isSelected = selectedIds.includes(ann.id);
    const edgeHovered = edgeHover?.annId === ann.id ? edgeHover : null;
    return (
      <AnnotationShape
        key={ann.id}
        ann={ann}
        color={groupColorOf(ann) ?? lm?.color ?? DEFAULT_SHAPE_COLOR}
        displayName={lm?.displayName ?? ann.label}
        isSelected={isSelected}
        isHovered={hoveredId === ann.id}
        isOptional={enableOptional && ann.optional === true}
        curvesEnabled={enableCurves}
        bold={boldAnnotations}
        showHandles={isSelected && selectedIds.length === 1}
        scale={scale}
        theme={resolved}
        labelVisibility={labelVisibility}
        labelDisplayMode={labelDisplayMode}
        dpi={dpi}
        drawingScale={drawingScale}
        imageBounds={imageBounds}
        edgeSplitMode={edgeSplitMode}
        edgeHoverSegIdx={edgeHovered ? edgeHovered.segIdx : null}
        edgeHoverPos={edgeHovered ? edgeHovered.pos : null}
        handlers={handlersFor(ann.id)}
        ops={shapeOps}
      />
    );
  };

  // ---------------------------------------------------------------------------
  // In-progress drawing overlays
  // ---------------------------------------------------------------------------

  const renderDrawVertex = (x: number, y: number, key: number) => (
    <ScreenSpace key={key} x={x} y={y} scale={scale} listening={false}>
      <Circle radius={DRAW_VERTEX_RADIUS} fill={resolved.handleFill} stroke={resolved.accent} strokeWidth={1} />
    </ScreenSpace>
  );

  /** The instruction that follows the pointer while a multi-point shape is drawn. */
  const renderDrawHint = (at: [number, number], text: string) => (
    <ScreenSpace x={at[0]} y={at[1]} scale={scale} listening={false}>
      <Group x={HINT_OFFSET} y={HINT_OFFSET}>
        <Rect
          width={text.length * HINT_CHAR_WIDTH + HINT_PADDING}
          height={HINT_HEIGHT}
          fill={hexToRgba(resolved.bgElevated, 0.9)}
          stroke={hexToRgba(resolved.accent, 0.45)}
          strokeWidth={1}
          cornerRadius={4}
        />
        <Text x={6} y={3} text={text} fontSize={11} fill={resolved.textPrimary} fontFamily="system-ui" />
      </Group>
    </ScreenSpace>
  );

  /** A drawn path, straight segments and arcs, in the drawing overlay's stroke. */
  const renderDrawPath = (pts: [number, number][], curves: ([number, number] | null)[], dashed: boolean) => (
    <Shape
      stroke={resolved.accent}
      strokeWidth={1.5}
      strokeScaleEnabled={false}
      listening={false}
      {...(dashed ? { dash: DRAW_DASH } : {})}
      sceneFunc={(ctx, shape) => {
        const [first, ...rest] = pts;
        if (!first) return;
        ctx.beginPath();
        ctx.moveTo(first[0], first[1]);
        rest.forEach(([x, y], i) => {
          const c = curves[i];
          if (c) ctx.quadraticCurveTo(c[0], c[1], x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeShape(shape);
      }}
    />
  );

  /** From the last point to the pointer: straight, or bent through an arc's middle point. */
  const renderRubberBand = (draft: PathDraft, cur: [number, number]) => {
    const last = draft.pts[draft.pts.length - 1];
    if (!last) return null;
    return renderDrawPath([last, cur], [previewControl(draft, cur)], true);
  };

  /** Live segment lengths for a path being drawn, the pointer's segment included. */
  const renderDrawLengths = (draft: PathDraft, cur: [number, number]) => {
    if (!showLineLengths || draft.pts.length === 0) return null;
    return (
      <LineLengthLabels
        points={[...draft.pts, cur]}
        curves={[...draft.curves, previewControl(draft, cur)]}
        dpi={dpi}
        drawingScale={drawingScale}
        scale={scale}
        theme={resolved}
      />
    );
  };

  /** The middle point an arc will pass through, once it is placed. */
  const renderArcMid = (arc: { mid: [number, number] | null } | null) => arc?.mid ? (
    <ScreenSpace x={arc.mid[0]} y={arc.mid[1]} scale={scale} listening={false}>
      <Circle radius={DRAW_VERTEX_RADIUS} fill={resolved.handleFill} stroke={resolved.accent} strokeWidth={1.5} />
    </ScreenSpace>
  ) : null;

  const arcHint = (arc: { mid: [number, number] | null } | null): string | null =>
    !arc ? null
      : arc.mid ? "Arc: click its end point · A or Esc for straight"
        : "Arc: click its middle point · A or Esc for straight";

  const renderDraw = () => {
    if (marquee) {
      const { x, y, w, h } = bboxToKonva([marquee.start, marquee.cur]);
      return (
        <Rect
          x={x} y={y} width={w} height={h}
          stroke={resolved.accent}
          strokeWidth={1.5}
          strokeScaleEnabled={false}
          fill={resolved.selection}
          dash={DRAW_DASH}
          listening={false}
        />
      );
    }

    if (draw.phase === "bbox-drawing") {
      const { x, y, w, h } = bboxToKonva([draw.start, draw.cur]);
      return <Rect x={x} y={y} width={w} height={h} stroke={resolved.accent} strokeWidth={1.5} strokeScaleEnabled={false} fill={hexToRgba(resolved.accent, 0.1)} dash={DRAW_DASH} />;
    }

    if (draw.phase === "polygon-drawing" && draw.pts.length > 0) {
      const flat = draw.pts.flatMap(([x, y]) => [x, y]);
      const lastPt = draw.pts[draw.pts.length - 1]!;
      const firstPt = draw.pts[0]!;
      const dx = firstPt[0] - draw.cur[0], dy = firstPt[1] - draw.cur[1];
      const nearFirst = draw.pts.length >= 3 && (dx * dx + dy * dy) * scale * scale < CLOSE_DIST * CLOSE_DIST;
      return (
        <Group>
          {draw.pts.length > 1 && <Line points={flat} stroke={resolved.accent} strokeWidth={1.5} strokeScaleEnabled={false} />}
          <Line points={[lastPt[0], lastPt[1], draw.cur[0], draw.cur[1]]} stroke={resolved.accent} strokeWidth={1.5} strokeScaleEnabled={false} dash={DRAW_DASH} />
          {draw.pts.map(([x, y], i) => renderDrawVertex(x, y, i))}
          {nearFirst && (
            <ScreenSpace x={firstPt[0]} y={firstPt[1]} scale={scale} listening={false}>
              <Circle radius={DRAW_CLOSE_RADIUS} fill={resolved.success} opacity={0.7} />
            </ScreenSpace>
          )}
        </Group>
      );
    }

    if (draw.phase === "polyline-drawing" && draw.pts.length > 0) {
      const finishLabel =
        polylineFinishAction === "right-click" ? "Right-click" :
          polylineFinishAction === "double-click" ? "Double-click" :
            "Enter";
      const arcKey = enableCurves ? " · A for arc" : "";
      const hint = arcHint(draw.arc)
        ?? (draw.pts.length >= 2 ? `${finishLabel} to finish${arcKey} · Esc to cancel` : `Click to add points${arcKey} · Esc to cancel`);
      return (
        <Group>
          {draw.pts.length > 1 && renderDrawPath(draw.pts, draw.curves, false)}
          {renderRubberBand(drawDraft(draw), draw.cur)}
          {renderDrawLengths(drawDraft(draw), draw.cur)}
          {draw.pts.map(([x, y], i) => renderDrawVertex(x, y, i))}
          {renderArcMid(draw.arc)}
          {renderDrawHint(draw.cur, hint)}
        </Group>
      );
    }

    if (draw.phase === "line-drawing") {
      const hint = arcHint(draw.arc);
      return (
        <Group>
          {renderRubberBand(drawDraft(draw), draw.cur)}
          {renderDrawLengths(drawDraft(draw), draw.cur)}
          {renderArcMid(draw.arc)}
          {hint && renderDrawHint(draw.cur, hint)}
        </Group>
      );
    }

    if (draw.phase === "circle-drawing") {
      const r = Math.hypot(draw.cur[0] - draw.center[0], draw.cur[1] - draw.center[1]);
      return (
        <Group>
          <Ellipse x={draw.center[0]} y={draw.center[1]} radiusX={r} radiusY={r}
            stroke={resolved.accent} strokeWidth={1.5} strokeScaleEnabled={false} fill={hexToRgba(resolved.accent, 0.1)} dash={DRAW_DASH} />
          <ScreenSpace x={draw.center[0]} y={draw.center[1]} scale={scale} listening={false}>
            <Circle radius={DRAW_CENTRE_RADIUS} fill={resolved.accent} />
          </ScreenSpace>
        </Group>
      );
    }

    if (draw.phase === "count-drawing" && draw.pts.length > 0) {
      const finishLabel =
        countFinishAction === "right-click" ? "Right-click" :
          countFinishAction === "double-click" ? "Double-click" :
            "Enter";
      const countText = `${draw.pts.length} pt${draw.pts.length !== 1 ? "s" : ""} · ${finishLabel} to finish · Esc to cancel`;
      return (
        <Group>
          {draw.pts.map(([x, y], i) => (
            <ScreenSpace key={i} x={x} y={y} scale={scale} listening={false}>
              <Circle radius={DRAW_POINT_RADIUS} fill={resolved.accent} stroke={resolved.handleFill} strokeWidth={2} opacity={0.85} />
            </ScreenSpace>
          ))}
          {renderDrawHint(draw.cur, countText)}
        </Group>
      );
    }

    return null;
  };

  // ---------------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------------

  const baseTools = tools ?? (["select", "bbox", "polygon", "polyline", "line", "point", "circle", "count"] as ToolType[]);
  // The comment tool follows `enableComments`, never the default tool list, so
  // a consumer who omits `tools` does not silently grow a new button.
  const availableTools = enableComments
    ? (baseTools.includes("comment") ? baseTools : [...baseTools, "comment" as ToolType])
    : baseTools.filter((t) => t !== "comment");
  const selectedAreaCount = selectedIds
    .map((id) => annotations.find((a) => a.id === id))
    .filter((a): a is CanonicalAnnotation => a != null && isAreaAnnotation(a)).length;
  const singleSelected = selectedIds.length === 1 ? annotations.find((a) => a.id === selectedIds[0]) : undefined;
  const singleIsHollow = (singleSelected?.meta as ShapeMeta | undefined)?.hollow === true;

  const cssVars = themeToCssVars(resolved) as React.CSSProperties;

  return (
    <div ref={rootRef} style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "var(--ae-bg-base)", fontFamily: "system-ui,-apple-system,'Segoe UI',sans-serif", fontSize: 13, color: "var(--ae-text-primary)", overflow: "hidden", ...cssVars }} className={className ?? ""}>
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        <Toolbar
          tools={availableTools}
          activeTool={tool}
          panMode={panMode}
          onToolChange={(t) => { setPanMode(false); setTool(t); setDraw({ phase: "idle" }); }}
          onPanModeChange={setPanMode}
          readonly={readonly}
          width={resolved.toolbarWidth}
          showUndoRedo={showUndoRedo}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />
        <div ref={containerRef} style={{ flex: 1, background: "var(--ae-bg-canvas)", position: "relative", overflow: "hidden", cursor: stageCursor }}>
          {!readonly && enableActiveLabel && showActiveLabelBar && (
            <ActiveLabelBar
              active={stickyLabelMap}
              open={labelPickerOpen}
              onToggle={() => setLabelPickerOpen((o) => !o)}
              onClear={() => setActiveLabel(null)}
            />
          )}
          {(!readonly || (enableComments && selectedIds.length > 0)) && (
            <ShapeOpsBar
              count={selectedIds.length}
              areaCount={selectedAreaCount}
              canLayer={selectedIds.length === 1}
              readonly={readonly}
              isHollow={singleIsHollow}
              onRelabel={readonly ? undefined : () => setRelabelIds(selectedIds)}
              onGroup={groupingEnabled ? () => setGroupingIds(selectedIds) : undefined}
              {...(enableOptional && !readonly
                ? {
                  onToggleOptional: handleToggleOptional,
                  allOptional: allOptional(annotations, selectedIds),
                }
                : {})}
              onMerge={handleMerge}
              onSubtract={handleSubtract}
              onIntersect={handleIntersect}
              onHollow={handleCutHole}
              onToggleFill={handleToggleFill}
              onBringForward={handleBringForward}
              onSendBackward={handleSendBackward}
              onComment={enableComments ? () => {
                const first = annotationsRef.current.find((a) => a.id === selectedIds[0]);
                if (!first) return;
                const b = getAnnotationBounds(first);
                beginComment({ kind: "annotation", annotationId: first.id }, [b.x + b.w, b.y]);
              } : undefined}
            />
          )}
          <Stage
            ref={stageRef}
            width={containerSize.w}
            height={containerSize.h}
            x={stagePos.x}
            y={stagePos.y}
            scaleX={scale}
            scaleY={scale}
            onMouseDown={handleStageMouseDown as (e: KonvaEventObject<Event>) => void}
            onMouseMove={handleStageMouseMove as (e: KonvaEventObject<Event>) => void}
            onMouseUp={handleStageMouseUp as (e: KonvaEventObject<Event>) => void}
            onContextMenu={handleStageContextMenu as (e: KonvaEventObject<Event>) => void}
            onWheel={handleWheel}
            listening={true}
          >
            <Layer>
              {img && <KonvaImage image={img} x={0} y={0} width={img.width} height={img.height} name="bg-image" />}
              {visibleAnnotations.map(renderAnnotation)}
              {renderDraw()}
              {snapActive && snapTarget && (tool !== "select" || draggingVertex) && (
                <ScreenSpace x={snapTarget[0]} y={snapTarget[1]} scale={scale} listening={false}>
                  <Rect
                    x={-SNAP_MARKER_SIZE / 2} y={-SNAP_MARKER_SIZE / 2}
                    width={SNAP_MARKER_SIZE} height={SNAP_MARKER_SIZE}
                    stroke={resolved.danger} strokeWidth={2}
                  />
                </ScreenSpace>
              )}
            </Layer>
            {/* Cues live in their own layer so a marker over a dense stack of
                shapes is always the thing you click. */}
            {enableComments && (
              <Layer>
                <CommentMarkers
                  anchors={commentAnchors}
                  visibleAnnotations={visibleAnnotations}
                  scale={scale}
                  accent={resolved.danger}
                  resolvedColor={resolved.success}
                  selectedId={activeCommentId}
                  hoveredId={hoveredCommentId}
                  draftAt={draftComment}
                  canDelete={!!onCommentDelete}
                  onHover={setHoveredCommentId}
                  onSelect={selectComment}
                  onDelete={deleteComment}
                />
              </Layer>
            )}
          </Stage>
          {imageOutOfView && (
            <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", zIndex: 10 }}>
              <button
                onClick={fitToScreen}
                style={{ pointerEvents: "auto", display: "flex", alignItems: "center", gap: 8, padding: "8px 16px", background: "var(--ae-bg-surface)", border: "1px solid var(--ae-border)", borderRadius: 8, color: "var(--ae-text-primary)", fontSize: 13, cursor: "pointer", boxShadow: "0 4px 16px rgba(0,0,0,0.4)", fontFamily: "inherit" }}
              >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1 6V1h5M10 1h5v5M15 10v5h-5M6 15H1v-5" />
                </svg>
                Reset View
              </button>
            </div>
          )}
          {pendingComment && (() => {
            const screen = imageToScreen(pendingComment.at);
            const ann = pendingComment.target.kind === "annotation"
              ? annotations.find((a) => a.id === (pendingComment.target as { annotationId: string }).annotationId)
              : undefined;
            const lm = ann ? labels.find((l) => l.canonicalClassId === ann.label) : undefined;
            return (
              <CommentComposer
                position={screen}
                targetLabel={ann ? lm?.displayName ?? ann.label : "the drawing"}
                {...(ann && (groupColorOf(ann) ?? lm?.color) ? { targetColor: (groupColorOf(ann) ?? lm?.color)! } : {})}
                onSubmit={submitComment}
                onCancel={cancelComment}
                renderInput={renderCommentInput}
              />
            );
          })()}
          {pPos && !onPendingShapeCommit && !stickyCommit && (
            <LabelPopover
              labels={labels}
              position={pPos}
              allowPin={!readonly && enableActiveLabel}
              onSelect={(label, symbolSize, pin) => {
                if (pin) setActiveLabel({ id: label, ...(symbolSize ? { symbolSize } : {}) });
                handleLabelSelect(label, symbolSize);
              }}
              onCancel={handlePopoverCancel}
              onCreateLabel={createLabel}
            />
          )}
          {labelPickerOpen && !readonly && enableActiveLabel && (
            <LabelPopover
              labels={labels}
              position={{ x: 8, y: 44 }}
              {...(stickyLabel?.symbolSize ? { initialSymbolSize: stickyLabel.symbolSize } : {})}
              onSelect={(label, symbolSize) =>
                setActiveLabel({ id: label, ...(symbolSize ? { symbolSize } : {}) })
              }
              onCancel={() => setLabelPickerOpen(false)}
              onCreateLabel={createLabel}
            />
          )}
          {groupingEnabled && groupingIds.length > 0 && (
            <GroupPopover
              groups={annotationGroups}
              memberCounts={groupMemberCounts}
              count={groupingIds.length}
              canRemove={annotations.some(
                (a) => groupingIds.includes(a.id) && a.group !== undefined,
              )}
              position={{ x: containerSize.w / 2, y: GROUP_POPOVER_TOP }}
              onPick={(groupId) => {
                assignGroup(groupingIds, groupId);
                setGroupingIds([]);
              }}
              onCreate={(name) => {
                createGroup(name, groupingIds);
                setGroupingIds([]);
              }}
              onRemove={() => {
                assignGroup(groupingIds, null);
                setGroupingIds([]);
              }}
              onCancel={() => setGroupingIds([])}
            />
          )}
          {relabelPos && !pPos && (() => {
            // Only a single-shape relabel pre-fills the size fields — with many
            // selected there is no one size to show, and pre-filling the first
            // shape's would quietly stamp it onto all the rest.
            const relabelAnn = relabelIds.length === 1
              ? annotations.find((a) => a.id === relabelIds[0])
              : undefined;
            const initialSize = parseSymbolSize(relabelAnn?.meta);
            return (
              <LabelPopover
                labels={labels}
                position={relabelPos}
                {...(initialSize ? { initialSymbolSize: initialSize } : {})}
                {...(relabelIds.length > 1 ? { headline: `Change class · ${relabelIds.length} selected` } : {})}
                onSelect={(label, symbolSize) => {
                  commitRelabel(relabelIds, label, symbolSize);
                  setRelabelIds([]);
                }}
                onCancel={() => setRelabelIds([])}
                onCreateLabel={createLabel}
              />
            );
          })()}
        </div>
        {showAnnotationsPanel && (
        <LabelPanel
          annotations={annotations}
          labels={labels}
          selectedIds={selectedIds}
          hiddenClasses={hiddenClasses}
          onVisibilityChange={handleVisibilityChange}
          readonly={readonly}
          {...(dimensionContext ? { dimensionContext } : {})}
          onCreateLabel={createLabel}
          width={resolved.panelWidth}
          height={containerSize.h}
          onSelect={handlePanelSelect}
          onDelete={handlePanelDelete}
          onDeleteSelected={handlePanelDeleteSelected}
          onSelectMany={handlePanelSelectMany}
          onRelabel={applyRelabel}
          onRelabelMany={applyRelabelMany}
          groupsCollapsed={annotationGroupsCollapsed}
          annotationGroups={enableGroups ? annotationGroups : undefined}
          onGroupSelect={enableGroups ? selectGroupMembers : undefined}
          onGroupRename={groupingEnabled ? renameGroup : undefined}
          onGroupRecolor={groupingEnabled ? recolorGroup : undefined}
          onGroupDelete={groupingEnabled ? deleteGroup : undefined}
          showOptional={enableOptional}
          optionalHidden={optionalHidden}
          onOptionalVisibilityChange={handleOptionalVisibilityChange}
          onOptionalSelect={selectOptionalMarks}
        />
        )}
      </div>

      {/* Status bar */}
      <div style={{ height: resolved.statusBarHeight, background: "var(--ae-bg-surface)", borderTop: "1px solid var(--ae-border)", display: "flex", alignItems: "center", padding: "0 12px", justifyContent: "space-between", fontSize: 11, color: "var(--ae-text-secondary)", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span>Zoom: <span style={{ fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>{Math.round(scale * 100)}%</span></span>
          {showZoomControls && (
            <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
              <button title="Fit to screen (Ctrl+0)" onClick={fitToScreen} style={zoomBtnStyle}
                onMouseOver={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "var(--ae-bg-elevated)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--ae-text-primary)"; }}
                onMouseOut={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "transparent"; (e.currentTarget as HTMLButtonElement).style.color = "var(--ae-text-secondary)"; }}>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M1 6V1h5M10 1h5v5M15 10v5h-5M6 15H1v-5" /></svg>
              </button>
              <button title="Zoom out (Ctrl+-)" onClick={() => zoomBy(1 / KEY_ZOOM_STEP)} style={zoomBtnStyle}
                onMouseOver={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "var(--ae-bg-elevated)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--ae-text-primary)"; }}
                onMouseOut={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "transparent"; (e.currentTarget as HTMLButtonElement).style.color = "var(--ae-text-secondary)"; }}>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="7" cy="7" r="5" /><line x1="10.5" y1="10.5" x2="14" y2="14" /><line x1="4.5" y1="7" x2="9.5" y2="7" /></svg>
              </button>
              <button title="Zoom in (Ctrl+=)" onClick={() => zoomBy(KEY_ZOOM_STEP)} style={zoomBtnStyle}
                onMouseOver={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "var(--ae-bg-elevated)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--ae-text-primary)"; }}
                onMouseOut={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "transparent"; (e.currentTarget as HTMLButtonElement).style.color = "var(--ae-text-secondary)"; }}>
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="7" cy="7" r="5" /><line x1="10.5" y1="10.5" x2="14" y2="14" /><line x1="7" y1="4.5" x2="7" y2="9.5" /><line x1="4.5" y1="7" x2="9.5" y2="7" /></svg>
              </button>
            </div>
          )}

          {/* Drawing scale display / editor */}
          {!scaleEditing && (dpi || drawingScale) && (
            <div style={{ display: "flex", alignItems: "center", gap: 4, borderLeft: "1px solid var(--ae-border)", paddingLeft: 8 }}>
              <span style={{ color: "var(--ae-text-muted)" }}>Scale:</span>
              <span style={{ fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>
                {drawingScale ? drawingScale.label : "—"}
                {dpi ? ` · ${dpi} DPI` : ""}
              </span>
              {!readonly && (
                <button title="Edit drawing scale" onClick={() => setScaleEditing(true)} style={{ ...zoomBtnStyle, width: 16, height: 16 }}
                  onMouseOver={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "var(--ae-bg-elevated)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--ae-text-primary)"; }}
                  onMouseOut={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "transparent"; (e.currentTarget as HTMLButtonElement).style.color = "var(--ae-text-secondary)"; }}>
                  <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 2a2.12 2.12 0 0 1 3 3L5 14l-4 1 1-4Z" /></svg>
                </button>
              )}
            </div>
          )}
          {scaleEditing && (
            <DrawingScaleEditor
              initialScale={drawingScale}
              onConfirm={(next) => {
                setDrawingScale(next);
                onDrawingScaleChange?.(next);
                setScaleEditing(false);
              }}
              onCancel={() => setScaleEditing(false)}
            />
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {/* Real-world size of the single selected annotation — visible at any zoom */}
          {selectedIds.length === 1 && (() => {
            const ann = annotations.find((a) => a.id === selectedIds[0]);
            const dim = ann ? formatAnnotationCalculatedSize(enableCurves ? ann : withoutCurves(ann), dpi, drawingScale) : "";
            return dim ? (
              <span style={{ fontFamily: "'JetBrains Mono','Fira Code',monospace", color: "var(--ae-text-primary)" }}>{dim}</span>
            ) : null;
          })()}
          {selectedIds.length > 0 && (
            <span>
              {selectedIds.length} selected
              {!readonly && selectedIds.length > 1 && (
                <span style={{ color: "var(--ae-text-muted)" }}> · Del to delete</span>
              )}
            </span>
          )}
          {enableSnap && (
            <button
              title={snapOn ? "Snap to line ends: on (F3)" : "Snap to line ends: off (F3)"}
              aria-pressed={snapOn}
              onClick={() => { setSnapOn((on) => !on); setSnapTarget(null); }}
              style={{
                ...zoomBtnStyle,
                width: "auto",
                padding: "0 6px",
                gap: 4,
                background: snapOn ? "var(--ae-accent)" : "transparent",
                color: snapOn ? "#ffffff" : "var(--ae-text-secondary)",
              }}
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 2v6a5 5 0 0 0 10 0V2" /><path d="M3 5h3M10 5h3" /></svg>
              Snap
            </button>
          )}
          <CursorReadout cursor={cursor} />
          {showFullscreen && (
            <button
              title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              onClick={toggleFullscreen}
              style={zoomBtnStyle}
              onMouseOver={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "var(--ae-bg-elevated)"; (e.currentTarget as HTMLButtonElement).style.color = "var(--ae-text-primary)"; }}
              onMouseOut={(e) => { (e.currentTarget as HTMLButtonElement).style.background = "transparent"; (e.currentTarget as HTMLButtonElement).style.color = "var(--ae-text-secondary)"; }}
            >
              {isFullscreen
                ? <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 1v4H1M11 1v4h4M1 11h4v4M11 11h4v4" /></svg>
                : <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M1 6V1h5M10 1h5v5M15 10v5h-5M6 15H1v-5" /></svg>
              }
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

