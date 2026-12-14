import type { Widget } from './types'

export type GridAction = 'move' | 'resize'
export const columns = 12
const maxRow = 200

export const byPosition = (a: Widget, b: Widget) => a.y - b.y || a.x - b.x

export function swapSlots(widgets: Widget[], a: Widget, b: Widget) {
  const inSlot = (widget: Widget, { x, y, w, h }: Widget) => ({
    ...widget,
    x,
    y,
    w,
    h,
  })
  return widgets.map((widget) => {
    if (widget.id === a.id) return inSlot(widget, b)
    if (widget.id === b.id) return inSlot(widget, a)
    return widget
  })
}

const overlaps = (a: Widget, b: Widget) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

function findSpace(widgets: Widget[], widget: Widget) {
  for (let y = 0; y <= maxRow; y++) {
    for (let x = 0; x <= columns - widget.w; x++) {
      const candidate = { ...widget, x, y }
      if (!widgets.some((other) => overlaps(other, candidate))) return candidate
    }
  }
}

export function placeWidget(widgets: Widget[], widget: Widget): Widget[] {
  const next = findSpace(widgets, widget)
  if (next) return [...widgets, next]

  const packed: Widget[] = []
  for (const item of [...widgets].sort(byPosition).concat(widget)) {
    const position = findSpace(packed, item)
    if (!position) return widgets
    packed.push(position)
  }
  return packed
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max)

export function changeLayout(
  widgets: Widget[],
  widget: Widget,
  action: GridAction,
  dx: number,
  dy: number,
): Widget[] {
  const { x, y, w, h } = widget
  const target =
    action === 'move'
      ? {
          ...widget,
          x: clamp(x + dx, 0, columns - w),
          y: clamp(y + dy, 0, maxRow),
        }
      : { ...widget, w: clamp(w + dx, 3, columns - x), h: clamp(h + dy, 2, 10) }

  if (target.x === x && target.y === y && target.w === w && target.h === h) {
    return widgets
  }

  const rest = widgets.filter((item) => item.id !== widget.id).sort(byPosition)
  const placed = [target]
  for (const item of rest) {
    let next = item
    if (
      action === 'move' &&
      overlaps(item, target) &&
      item.w <= w &&
      item.h <= h
    ) {
      const swap = { ...item, x, y }
      if (!placed.some((other) => overlaps(swap, other))) next = swap
    }

    let blocker = placed.find((other) => overlaps(next, other))
    while (blocker) {
      next = { ...next, y: blocker.y + blocker.h }
      if (next.y > maxRow) return widgets
      blocker = placed.find((other) => overlaps(next, other))
    }
    placed.push(next)
  }

  return placed
}
