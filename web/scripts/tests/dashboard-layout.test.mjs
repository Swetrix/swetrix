import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  changeLayout,
  placeWidget,
  swapSlots,
} from '../../app/pages/Project/tabs/Dashboards/layout.ts'

const tile = (id, x, y, w = 6, h = 4) => ({ id, x, y, w, h })

test('stacked widgets can trade places without changing the desktop grid', () => {
  const a = tile('a', 0, 0, 3, 2)
  const b = tile('b', 3, 0, 9, 4)
  const c = tile('c', 0, 4, 12, 3)
  assert.deepEqual(swapSlots([a, b, c], a, b), [
    tile('a', 3, 0, 9, 4),
    tile('b', 0, 0, 3, 2),
    c,
  ])
})

test('new widgets fill the first available rectangle without moving existing widgets', () => {
  const widgets = [tile('a', 0, 0), tile('b', 6, 0, 3), tile('c', 0, 4)]
  assert.deepEqual(placeWidget(widgets, tile('d', 0, 4, 3)), [
    ...widgets,
    tile('d', 9, 0, 3),
  ])
  assert.deepEqual(
    placeWidget(widgets, tile('d', 0, 0, 12)).at(-1),
    tile('d', 0, 8, 12),
  )
})

test('a fragmented grid can fit a final full-width widget without exceeding the row limit', () => {
  const widgets = Array.from({ length: 19 }, (_, index) =>
    tile(String(index), 0, 1 + 11 * index, 12, 2),
  )
  const packed = placeWidget(widgets, tile('last', 0, 0, 12, 10))
  assert.equal(packed.length, 20)
  assert.deepEqual(packed.at(-1), tile('last', 0, 38, 12, 10))
})

test('dropping a widget onto another swaps their positions and preserves unrelated gaps', () => {
  const widgets = [tile('a', 0, 0), tile('b', 6, 0), tile('c', 2, 8)]
  const moved = changeLayout(widgets, widgets[1], 'move', -6, 0)
  assert.deepEqual(moved, [tile('b', 0, 0), tile('a', 6, 0), tile('c', 2, 8)])
  assert.deepEqual(widgets[1], tile('b', 6, 0))
})

test('expanding a widget pushes a chain of conflicting widgets down without overlaps', () => {
  const widgets = [tile('a', 0, 0), tile('b', 6, 0), tile('c', 0, 4, 12)]
  assert.deepEqual(changeLayout(widgets, widgets[0], 'resize', 1, 1), [
    tile('a', 0, 0, 7, 5),
    tile('b', 6, 5),
    tile('c', 0, 9, 12),
  ])
})

test('movement and resizing respect grid edges and widget size bounds', () => {
  const item = tile('a', 2, 3)
  assert.deepEqual(changeLayout([item], item, 'move', -500, -500), [
    tile('a', 0, 0),
  ])
  assert.deepEqual(changeLayout([item], item, 'move', 500, 500), [
    tile('a', 6, 200),
  ])
  assert.deepEqual(changeLayout([item], item, 'resize', -500, -500), [
    tile('a', 2, 3, 3, 2),
  ])
  assert.deepEqual(changeLayout([item], item, 'resize', 500, 500), [
    tile('a', 2, 3, 10, 10),
  ])
  const bottom = [tile('b', 0, 196), tile('c', 0, 200)]
  assert.equal(changeLayout(bottom, bottom[0], 'resize', 0, 1), bottom)
})
