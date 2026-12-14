import cx from 'clsx'
import { extent, line, scaleLinear } from 'd3'
import { useMemo, useRef, useState, type PointerEvent } from 'react'

import useSize from '~/hooks/useSize'

import type { Point, WidgetChartProps } from './WidgetChart'

const SeriesChart = ({
  points,
  chart,
  format,
  title,
  metricLabel,
  color,
}: WidgetChartProps & { color: string }) => {
  const [ref, { width, height }] = useSize()
  const slider = useRef<HTMLInputElement>(null)
  const [active, setActive] = useState<number | null>(null)
  const last = points.length - 1
  const bar = chart === 'bar'

  const { x, y, step, left, right, ticks, labels, path } = useMemo(() => {
    const [min = 0, max = 0] = extent(points, (point) => point.value)
    const wholeNumbers = points.every((point) => Number.isInteger(point.value))
    const count = Math.min(6, Math.max(1, Math.floor((height - 32) / 32)))
    const y = scaleLinear()
      .domain([Math.min(0, min), min === 0 && max === 0 ? 1 : Math.max(0, max)])
      .range([height - 24, 9])
      .nice(count)
    const values = y
      .ticks(count)
      .filter((v) => !wholeNumbers || Number.isInteger(v))
    const distinct = new Set(values.map(format)).size === values.length
    const ticks = (distinct ? values : y.domain()).map((value) => ({
      y: y(value),
      label: format(value),
    }))
    const gutter = Math.max(...ticks.map(({ label }) => label.length * 7)) + 8
    const left = gutter < width * 0.45 ? gutter : 5
    const right = width - 5
    const span = right - left
    const step = span / Math.max(1, bar ? points.length : last)
    const x = (i: number) => left + step * (i + (bar || !last ? 0.5 : 0))
    const labelWidth = Math.min(
      120,
      points.reduce((w, p) => Math.max(w, p.label.length * 7 + 12), 56),
    )
    const labelCount = Math.min(
      points.length,
      Math.max(2, Math.floor(span / labelWidth)),
    )
    const indices = Array.from({ length: labelCount }, (_, i) =>
      Math.round((i * last) / Math.max(1, labelCount - 1)),
    )
    const labels = indices.map((index, i) => {
      const start = i ? (x(indices[i - 1]) + x(index)) / 2 : 0
      const end =
        i === indices.length - 1 ? width : (x(index) + x(indices[i + 1])) / 2
      const label = points[index].label
      const size = Math.min(end - start, label.length * 8 + 12)
      return {
        left: Math.min(end - size, Math.max(start, x(index) - size / 2)),
        size,
        label,
        index,
      }
    })
    const barWidth = Math.min(56, step * 0.72)
    const path = bar
      ? points
          .map(({ value }, i) =>
            value
              ? `M${x(i) - barWidth / 2},${y(0)}V${y(value)}h${barWidth}V${y(0)}Z`
              : '',
          )
          .join('')
      : (line<Point>()
          .x((_, i) => x(i))
          .y((p) => y(p.value))(points) ?? '')
    return { x, y, step, left, right, ticks, labels, path }
  }, [bar, points, format, width, height, last])

  const index = Math.min(last, active ?? 0)
  const point = points[index]
  const inspect = (e: PointerEvent<HTMLDivElement>) => {
    const offset = e.clientX - e.currentTarget.getBoundingClientRect().left
    if (step > 0)
      setActive(Math.max(0, Math.min(last, Math.round((offset - x(0)) / step))))
  }

  return (
    <div
      ref={ref}
      className='relative size-full cursor-crosshair touch-pan-y rounded-md text-[11px] font-medium tracking-wide text-gray-500 tabular-nums has-focus-visible:ring-2 has-focus-visible:ring-slate-900 dark:text-gray-400 dark:has-focus-visible:ring-slate-300'
      onPointerMove={inspect}
      onPointerDown={(e) => {
        e.preventDefault()
        slider.current?.focus({ preventScroll: true })
        inspect(e)
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'touch') setActive(null)
      }}
      onPointerCancel={() => setActive(null)}
    >
      <input
        ref={slider}
        className='sr-only'
        type='range'
        min={0}
        max={last}
        value={index}
        aria-label={title}
        aria-valuetext={`${point.label} · ${metricLabel} ${format(point.value)}`}
        onFocus={() => setActive((current) => current ?? 0)}
        onChange={(e) => setActive(e.target.valueAsNumber)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setActive(null)
        }}
      />
      {width > 0 && height > 32 && (
        <>
          <svg className='size-full' aria-hidden>
            {ticks.map((tick) => (
              <g key={tick.y}>
                <line
                  x1={left}
                  x2={right}
                  y1={tick.y}
                  y2={tick.y}
                  className='stroke-gray-200 dark:stroke-slate-800'
                />
                {left > 5 && (
                  <text
                    x={left - 7}
                    y={tick.y}
                    dy='0.33em'
                    textAnchor='end'
                    fill='currentColor'
                  >
                    {tick.label}
                  </text>
                )}
              </g>
            ))}
            {chart === 'area' && last > 0 && (
              <path
                d={`${path}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`}
                fill={color}
                fillOpacity='0.15'
              />
            )}
            <path
              d={path}
              stroke={color}
              strokeWidth={bar ? Math.min(1.5, step * 0.22) : 1.5}
              fill={bar ? color : 'none'}
              fillOpacity='0.3'
              strokeLinejoin='round'
            />
            {active !== null && (
              <line
                x1={x(index)}
                x2={x(index)}
                y1={9}
                y2={height - 24}
                strokeDasharray='4 3'
                className='stroke-slate-500'
              />
            )}
            {(active !== null || !last) && (
              <circle
                cx={x(index)}
                cy={y(point.value)}
                r='4'
                fill={color}
                strokeWidth='1.5'
                className='stroke-white dark:stroke-slate-900'
              />
            )}
          </svg>
          {labels.map((item) => (
            <span
              key={item.index}
              aria-hidden
              className='absolute bottom-0 truncate px-0.5 text-center'
              style={{ left: item.left, width: item.size }}
            >
              {item.label}
            </span>
          ))}
          {active !== null && (
            <div
              className={cx(
                'pointer-events-none absolute top-1 max-w-[min(85%,17rem)] rounded-md bg-slate-900 px-2.5 py-1.5 text-xs tracking-normal text-slate-50 ring-1 ring-white/10 dark:bg-slate-800',
                x(index) < width / 2 ? 'right-1' : 'left-1',
              )}
              aria-hidden
            >
              <p className='truncate text-slate-300'>{point.label}</p>
              <p className='flex items-baseline gap-2'>
                <span className='truncate'>{metricLabel}</span>
                <span className='font-semibold'>{format(point.value)}</span>
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default SeriesChart
