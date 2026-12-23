const GAP = 12;
const EDGE = 8;

/**
 * Where the comment box sits: beside its point, moved back inside the canvas
 * where it would cross the right or bottom edge. A canvas smaller than the box
 * keeps the box's top left corner, which is where its text starts.
 */
export function placeCommentBox(
  point: { x: number; y: number },
  box: { width: number; height: number },
  area: { width: number; height: number },
): { left: number; top: number } {
  return {
    left: Math.max(EDGE, Math.min(point.x + GAP, area.width - box.width - EDGE)),
    top: Math.max(EDGE, Math.min(point.y - GAP, area.height - box.height - EDGE)),
  };
}
