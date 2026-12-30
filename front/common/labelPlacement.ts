export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LabelAnchor {
  /** Marker centre, in map pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LabelOffset {
  /** Top-left corner of the label, relative to the marker centre. */
  dx: number;
  dy: number;
}

const DOT_RADIUS = 7;
/** Distances from the marker to try, nearest first. */
const RINGS = [7, 22, 40];
/** Side of the marker to try, preferred first: -1 left/above, 0 centred, 1 right/below. */
const SIDES: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function distanceToBox({ x, y }: { x: number; y: number }, box: Box): number {
  return Math.hypot(
    Math.max(box.x - x, 0, x - box.x - box.width),
    Math.max(box.y - y, 0, y - box.y - box.height),
  );
}

function offsetAlongAxis(side: number, size: number, gap: number): number {
  if (side === 0) return -size / 2;
  return side > 0 ? gap : -gap - size;
}

/**
 * Greedy label placement: each label, most important first, takes the spot
 * around its marker that covers the least of the markers, `obstacles`, and
 * labels already placed. Spots nearer to another marker than to their own cost
 * more, so a label is not read as someone else's.
 */
export function placeLabels(
  labels: ReadonlyArray<LabelAnchor>,
  obstacles: ReadonlyArray<Box>,
  viewport: { width: number; height: number },
): LabelOffset[] {
  const placed: Box[] = [];
  const blocked: Box[] = [
    ...obstacles,
    ...labels.map(({ x, y }) => ({
      x: x - DOT_RADIUS,
      y: y - DOT_RADIUS,
      width: DOT_RADIUS * 2,
      height: DOT_RADIUS * 2,
    })),
  ];
  const screen: Box = { x: 0, y: 0, ...viewport };
  const hidden = (box: Box, others: Box[]) =>
    others.reduce((sum, other) => sum + overlapArea(box, other), 0);

  return labels.map((label, index) => {
    const { x, y, width, height } = label;
    let best: LabelOffset = { dx: 0, dy: 0 };
    let bestCost = Infinity;
    for (const gap of RINGS) {
      for (const [sideX, sideY] of SIDES) {
        const dx = offsetAlongAxis(sideX, width, gap);
        const dy = offsetAlongAxis(sideY, height, gap);
        const box: Box = { x: x + dx, y: y + dy, width, height };
        const ownDistance = distanceToBox(label, box);
        const nearestOther = Math.min(
          ...labels.map((other, i) => (i === index ? Infinity : distanceToBox(other, box))),
        );
        const ambiguity = Math.min(4, ownDistance / (nearestOther + 1));
        const cost =
          width * height -
          overlapArea(box, screen) +
          (ambiguity * width * height) / 8 +
          hidden(box, blocked) +
          hidden(box, placed) * 4;
        if (cost < bestCost) {
          best = { dx, dy };
          bestCost = cost;
        }
      }
    }
    placed.push({ x: x + best.dx, y: y + best.dy, width, height });
    return best;
  });
}
