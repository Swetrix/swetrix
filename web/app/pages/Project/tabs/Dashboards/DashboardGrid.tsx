import {
  ArrowDownRightIcon,
  DotsSixVerticalIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  ArrowsVerticalIcon,
} from '@phosphor-icons/react'
import cx from 'clsx'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import Button from '~/ui/Button'

import {
  byPosition,
  changeLayout,
  columns,
  swapSlots,
  type GridAction,
} from './layout'
import type { Widget } from './types'

interface Props {
  widgets: Widget[]
  editing: boolean
  onChange: (widgets: Widget[]) => void
  renderWidget: (widget: Widget) => ReactNode
  renderActions: (widget: Widget) => ReactNode
}

interface Drag {
  widget: Widget
  action: GridAction
  pointerId: number
  startX: number
  startY: number
  stepX: number
  stepY: number
  dx: number
  dy: number
}

const movement = (drag: Drag, pageX: number, pageY: number) => ({
  dx: Math.round((pageX - drag.startX) / drag.stepX),
  dy: Math.round((pageY - drag.startY) / drag.stepY),
})

const handleClasses =
  'touch-none items-center rounded-md transition-colors duration-150 ease-out select-none hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:outline-hidden dark:hover:bg-slate-800 dark:focus-visible:ring-slate-300'

export default function DashboardGrid({
  widgets,
  editing,
  onChange,
  renderWidget,
  renderActions,
}: Props) {
  const { t } = useTranslation('common')
  const grid = useRef<HTMLDivElement>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const ordered = [...widgets].sort(byPosition)
  if (drag && (!editing || !widgets.includes(drag.widget))) setDrag(null)

  const preview = drag
    ? changeLayout(widgets, drag.widget, drag.action, drag.dx, drag.dy)
    : widgets

  useEffect(() => {
    if (!drag) return
    let frame: number
    const track = () => {
      if (pointer.current) {
        const { x, y } = pointer.current
        if (y < 40) window.scrollBy(0, -10)
        else if (y > window.innerHeight - 40) window.scrollBy(0, 10)
        const { dx, dy } = movement(
          drag,
          x + window.scrollX,
          y + window.scrollY,
        )
        if (drag.dx !== dx || drag.dy !== dy)
          setDrag((active) => (active === drag ? { ...drag, dx, dy } : active))
      }
      frame = requestAnimationFrame(track)
    }
    frame = requestAnimationFrame(track)
    return () => cancelAnimationFrame(frame)
  }, [drag])

  const handle = (
    widget: Widget,
    action: GridAction,
    verticalOnly = false,
  ) => ({
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (!grid.current || drag || event.button !== 0 || !event.isPrimary)
        return
      const { columnGap, rowGap, gridAutoRows } = getComputedStyle(grid.current)
      event.currentTarget.focus({ preventScroll: true })
      event.currentTarget.setPointerCapture(event.pointerId)
      pointer.current = null
      setDrag({
        widget,
        action,
        pointerId: event.pointerId,
        startX: event.pageX,
        startY: event.pageY,
        stepX: verticalOnly
          ? Infinity
          : (grid.current.clientWidth + parseFloat(columnGap)) / columns,
        stepY: parseFloat(gridAutoRows) + parseFloat(rowGap),
        dx: 0,
        dy: 0,
      })
    },
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if (drag && event.key === 'Escape') {
        event.stopPropagation()
        setDrag(null)
        return
      }
      const dx = verticalOnly
        ? 0
        : Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
      const dy =
        Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
      if (drag || (!dx && !dy)) return
      event.preventDefault()
      event.stopPropagation()
      const next = changeLayout(widgets, widget, action, dx, dy)
      if (next === widgets) return
      const button = event.currentTarget
      const { x, y, w, h } = next[0]
      setAnnouncement(
        t('project.dashboards.widgetPosition', {
          column: x + 1,
          row: y + 1,
          width: w,
          height: h,
        }),
      )
      onChange(next)
      requestAnimationFrame(() => button.focus())
    },
  })

  return (
    <div className='@container'>
      <output className='sr-only'>{announcement}</output>
      <div
        ref={grid}
        className='grid auto-rows-[68px] grid-cols-1 gap-4 @3xl:grid-cols-12'
        onPointerMove={(event) => {
          if (drag?.pointerId === event.pointerId)
            pointer.current = { x: event.clientX, y: event.clientY }
        }}
        onPointerUp={(event) => {
          if (drag?.pointerId !== event.pointerId) return
          const { dx, dy } = movement(drag, event.pageX, event.pageY)
          const next = changeLayout(widgets, drag.widget, drag.action, dx, dy)
          if (next !== widgets) onChange(next)
          setDrag(null)
        }}
        onLostPointerCapture={(event) => {
          if (drag?.pointerId === event.pointerId) setDrag(null)
        }}
      >
        {ordered.map((original, index) => {
          const widget =
            preview.find((item) => item.id === original.id) ?? original
          const { id, title, x, y, w, h } = widget
          const move = t('project.dashboards.moveWidget', { title })
          const resize = t('project.dashboards.resizeWidget', { title })
          return (
            <article
              key={id}
              className={cx(
                'relative flex min-h-0 min-w-0 flex-col rounded-xl bg-white @3xl:[grid-column:var(--column)] @3xl:[grid-row-start:var(--row)] dark:bg-slate-900',
                drag?.widget.id === id
                  ? 'ring-2 ring-slate-900 dark:ring-slate-100'
                  : 'ring-1 ring-gray-200/80 dark:ring-slate-700/60',
              )}
              style={
                {
                  '--column': `${x + 1} / span ${w}`,
                  '--row': y + 1,
                  gridRowEnd: `span ${h}`,
                } as CSSProperties
              }
            >
              <header className='flex h-12 shrink-0 items-center gap-2 px-4'>
                <h3 className='min-w-0 flex-1 text-sm font-semibold text-gray-900 dark:text-gray-50'>
                  <span
                    title={title}
                    className={cx('block truncate', editing && '@3xl:hidden')}
                  >
                    {title}
                  </span>
                  {editing ? (
                    <button
                      type='button'
                      title={move}
                      aria-label={move}
                      className={cx(
                        handleClasses,
                        '-ml-2 hidden h-8 w-full cursor-grab gap-1 px-1 active:cursor-grabbing @3xl:flex',
                      )}
                      {...handle(original, 'move')}
                    >
                      <DotsSixVerticalIcon
                        aria-hidden
                        className='size-4 shrink-0 text-gray-500 dark:text-gray-400'
                      />
                      <span className='truncate'>{title}</span>
                    </button>
                  ) : null}
                </h3>
                {editing && ordered.length > 1 ? (
                  <div className='flex @3xl:hidden'>
                    {([-1, 1] as const).map((offset) => {
                      const other = ordered[index + offset]
                      const Icon = offset < 0 ? ArrowUpIcon : ArrowDownIcon
                      const label = t(
                        offset < 0
                          ? 'project.dashboards.swapUp'
                          : 'project.dashboards.swapDown',
                        { title },
                      )
                      return (
                        <Button
                          key={offset}
                          variant='icon'
                          aria-label={label}
                          title={label}
                          disabled={!other}
                          onClick={(event: MouseEvent<HTMLButtonElement>) => {
                            const article =
                              event.currentTarget.closest('article')
                            onChange(swapSlots(widgets, original, other))
                            requestAnimationFrame(() =>
                              article?.scrollIntoView({ block: 'nearest' }),
                            )
                          }}
                        >
                          <Icon aria-hidden className='size-4' />
                        </Button>
                      )
                    })}
                  </div>
                ) : null}
                {renderActions(original)}
              </header>
              <div className='min-h-0 flex-1 overflow-hidden px-4 pb-4'>
                {renderWidget(original)}
              </div>
              {editing ? (
                <>
                  <button
                    type='button'
                    title={resize}
                    aria-label={resize}
                    className={cx(
                      handleClasses,
                      'absolute right-0 bottom-0 hidden size-6 cursor-nwse-resize justify-center text-gray-500 @3xl:flex dark:text-gray-400',
                    )}
                    {...handle(original, 'resize')}
                  >
                    <ArrowDownRightIcon aria-hidden className='size-4' />
                  </button>
                  <button
                    type='button'
                    aria-label={resize}
                    title={resize}
                    className={cx(
                      handleClasses,
                      'absolute right-0 bottom-0 flex size-7 cursor-ns-resize justify-center text-gray-500 @3xl:hidden dark:text-gray-400',
                    )}
                    {...handle(original, 'resize', true)}
                  >
                    <ArrowsVerticalIcon aria-hidden className='size-4' />
                  </button>
                </>
              ) : null}
            </article>
          )
        })}
      </div>
    </div>
  )
}
