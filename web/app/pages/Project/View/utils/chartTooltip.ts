import type { ChartOptions } from 'billboard.js'
import { timeFormat as formatTime } from 'd3'

import {
  TimeFormat,
  tbsFormatMapperTooltip,
  tbsFormatMapperTooltip24h,
} from '~/lib/constants'
import { escapeHtml } from '~/utils/generic'

export function getTimeseriesTooltip(
  timeBucket: string,
  timeFormat: string,
  formatValue: (value: number) => string,
): NonNullable<ChartOptions['tooltip']> {
  const formats =
    timeFormat === TimeFormat['24-hour']
      ? tbsFormatMapperTooltip24h
      : tbsFormatMapperTooltip
  const formatTitle = formatTime(formats[timeBucket])

  return {
    contents: (items, _defaultTitle, _defaultValue, color) => {
      if (!items.length) return ''

      const rows = items.map(
        ({ id, name, value }) => `
        <li class="flex items-center justify-between py-px leading-snug">
          <div class="mr-4 flex min-w-0 items-center">
            <span class="mr-1.5 size-2.5 shrink-0 rounded-xs" style="background-color:${escapeHtml(color(id))}"></span>
            <span class="truncate">${escapeHtml(name ?? id)}</span>
          </div>
          <span class="font-mono whitespace-nowrap">${escapeHtml(formatValue(Number(value)))}</span>
        </li>`,
      )

      return `<ul class="z-50 max-h-[250px] overflow-y-auto rounded-md bg-gray-50 px-2 py-1 text-xs shadow-md ring-1 ring-black/10 md:max-h-[350px] md:text-sm dark:bg-slate-900 dark:text-gray-50">
        <li class="sticky top-0 mb-1 border-b border-gray-200 bg-gray-50 pb-1 font-semibold dark:border-slate-800 dark:bg-slate-900">${escapeHtml(formatTitle(items[0].x))}</li>
        ${rows.join('')}
      </ul>`
    },
  }
}
