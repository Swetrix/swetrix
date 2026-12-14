import {
  ChartBarHorizontalIcon,
  ChartBarIcon,
  ChartDonutIcon,
  ChartLineIcon,
  ChartLineUpIcon,
  NumberCircleOneIcon,
  TableIcon,
} from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'
import cx from 'clsx'
import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getCustomEventsMetadata, getDimensionValues } from '~/api/v2/endpoints'
import type { V2Filter } from '~/api/v2/types'
import useDebounce from '~/hooks/useDebounce'
import { useV2CommonParams } from '~/hooks/v2/useV2Queries'
import Checkbox from '~/ui/Checkbox'
import Input from '~/ui/Input'
import Modal from '~/ui/Modal'
import Select from '~/ui/Select'
import Textarea from '~/ui/Textarea'
import FilterRowsEditor from '../../View/components/FilterRowsEditor'
import {
  customMetrics,
  errorMetrics,
  measures,
  operands,
  performanceMetrics,
  trafficMetrics,
  type Metric,
  type Widget,
} from './types'
import {
  chartChoices,
  configureWidget,
  defaultTitle,
  filterDimensions,
  groupsFor,
  hasRequiredData,
  isPropertyMetric,
  metricLabel,
  needsEvent,
  sourceFor,
} from './widgets'
import WidgetContent from './WidgetContent'

const icons = {
  line: ChartLineIcon,
  area: ChartLineUpIcon,
  bar: ChartBarIcon,
  list: ChartBarHorizontalIcon,
  donut: ChartDonutIcon,
  table: TableIcon,
  stat: NumberCircleOneIcon,
}

const metricGroups = [
  ['dashboard.traffic', trafficMetrics],
  ['project.dashboards.customMetrics', customMetrics],
  ['dashboard.performance', performanceMetrics],
  ['dashboard.errors', errorMetrics],
  ['project.dashboards.content', ['text']],
] as const

interface Props {
  initial: Widget
  adding: boolean
  tnMapping: Record<string, string>
  onSave: (widget: Widget) => void
  onClose: () => void
}

function EventFields({
  widget,
  update,
}: {
  widget: Widget
  update: (patch: Partial<Widget>) => void
}) {
  const { t } = useTranslation('common')
  const eventsId = useId()
  const propertiesId = useId()
  const { pid, common } = useV2CommonParams('traffic')
  const needsName = needsEvent(widget)
  const needsDenominator = widget.denominator === 'event_count'
  const events = useQuery({
    queryKey: ['v2', pid, 'dimensions', 'event'],
    queryFn: ({ signal }) =>
      getDimensionValues(pid, 'event', { type: 'traffic' }, signal),
    enabled: needsName || needsDenominator,
  })
  const event = useDebounce(widget.event, 350)
  const properties = useQuery({
    queryKey: ['v2', pid, 'traffic', 'event-metadata', event, common],
    queryFn: ({ signal }) =>
      getCustomEventsMetadata(pid, { ...common, event: event! }, signal),
    enabled: isPropertyMetric(widget.metric) && !!event?.trim(),
  })
  return (
    <>
      {widget.metric === 'ratio' ? (
        <>
          <div className='grid grid-cols-2 gap-3'>
            {(['numerator', 'denominator'] as const).map((field) => (
              <Select
                key={field}
                label={t(`project.dashboards.${field}`)}
                selectedItem={widget[field]}
                title={metricLabel(widget[field]!, t)}
                items={operands}
                labelExtractor={(metric) => metricLabel(metric, t)}
                onSelect={(metric) => update({ [field]: metric })}
              />
            ))}
          </div>
          <Checkbox
            checked={widget.percent}
            onChange={(percent) => update({ percent })}
            label={t('project.dashboards.asPercent')}
          />
        </>
      ) : null}
      <datalist id={eventsId}>
        {events.data?.data.map((name) =>
          typeof name === 'string' ? (
            <option key={name} value={name}>
              {name}
            </option>
          ) : null,
        )}
      </datalist>
      {needsName ? (
        <Input
          label={t(
            widget.metric === 'ratio'
              ? 'project.dashboards.topEvent'
              : 'project.customEvent',
          )}
          list={eventsId}
          value={widget.event || ''}
          onChange={(e) => update({ event: e.target.value })}
          maxLength={255}
          placeholder={t('project.dashboards.eventExample')}
          autoComplete='off'
        />
      ) : null}
      {needsDenominator ? (
        <Input
          label={t('project.dashboards.bottomEvent')}
          list={eventsId}
          value={widget.denominatorEvent || ''}
          onChange={(e) => update({ denominatorEvent: e.target.value })}
          maxLength={255}
          placeholder={t('project.dashboards.eventExample')}
          autoComplete='off'
        />
      ) : null}
      {isPropertyMetric(widget.metric) ? (
        <>
          <Input
            label={t('project.dashboards.property')}
            list={propertiesId}
            maxLength={255}
            value={widget.property || ''}
            onChange={(e) => update({ property: e.target.value })}
            placeholder={t('project.dashboards.propertyExample')}
            autoComplete='off'
          />
          <datalist id={propertiesId}>
            {Array.from(
              new Set(properties.data?.data.map((row) => row.key)),
            ).map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </datalist>
        </>
      ) : null}
    </>
  )
}

export default function WidgetEditor({
  initial,
  adding,
  tnMapping,
  onSave,
  onClose,
}: Props) {
  const { t } = useTranslation('common')
  const [input, setInput] = useState(() =>
    initial.title === defaultTitle(initial, tnMapping, t)
      ? { ...initial, title: '' }
      : initial,
  )
  const [initialFilters, setInitialFilters] = useState(initial.filters)
  const [filters, setFilters] = useState<V2Filter[]>(initial.filters || [])
  const widget = useMemo(
    () => configureWidget({ ...input, filters }),
    [input, filters],
  )
  const { metric, chart, dimension, measure } = widget
  const source = sourceFor(metric)
  const choices = chartChoices(metric)
  const groups = groupsFor(metric, chart)
  const groupLabel = (group: string) =>
    group ? tnMapping[group] : t('project.dashboards.overTime')
  const autoTitle = defaultTitle(widget, tnMapping, t).slice(0, 100)
  const title = input.title.trim() || autoTitle
  const preview = useDebounce(
    useMemo(() => ({ ...widget, title }), [widget, title]),
    300,
  )
  const invalidFilters =
    filters.length > 10 ||
    filters.some((f) => typeof f.value === 'string' && f.value.length > 512)
  const update = (patch: Partial<Widget>) => {
    const next = configureWidget({ ...widget, ...patch })
    if (sourceFor(next.metric) !== source || next.metric === 'text') {
      setInitialFilters(next.filters)
      setFilters(next.filters || [])
    }
    setInput(next)
  }
  const save = () => {
    const size =
      chart === 'stat'
        ? { w: 3, h: 2 }
        : chart === 'text'
          ? { w: 6, h: 2 }
          : { w: 6, h: 4 }
    onSave({ ...widget, title, ...(adding ? size : {}) })
  }
  return (
    <Modal
      isOpened
      size='large'
      overflowVisible
      title={t(
        adding
          ? 'project.dashboards.addWidget'
          : 'project.dashboards.editWidget',
      )}
      onClose={onClose}
      onSubmit={save}
      closeText={t('common.cancel')}
      submitText={t(adding ? 'project.dashboards.addWidget' : 'common.save')}
      submitDisabled={!hasRequiredData(widget) || invalidFilters}
      message={
        <div className='mt-4 space-y-5 text-left'>
          <div className='grid gap-5 lg:grid-cols-2'>
            <div className='min-w-0 space-y-4'>
              <label className='block text-sm font-medium text-gray-900 dark:text-gray-50'>
                {t('project.dashboards.metric')}
                <select
                  className='mt-1 block w-full rounded-md border-0 bg-white py-2 text-sm ring-1 ring-gray-300 ring-inset focus:ring-2 focus:ring-slate-900 dark:bg-slate-950 dark:ring-slate-700 dark:focus:ring-slate-300'
                  value={metric}
                  onChange={(e) => update({ metric: e.target.value as Metric })}
                >
                  {metricGroups.map(([label, items]) => (
                    <optgroup key={label} label={t(label)}>
                      {items.map((item) => (
                        <option key={item} value={item}>
                          {metricLabel(item, t)}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              {chart === 'text' ? (
                <Textarea
                  value={widget.text || ''}
                  onChange={(e) => update({ text: e.target.value })}
                  rows={5}
                  maxLength={2000}
                  label={t('project.dashboards.charts.text')}
                />
              ) : (
                <>
                  {choices.length > 1 ? (
                    <fieldset>
                      <legend className='mb-1.5 font-medium text-gray-900 dark:text-gray-50'>
                        {t('project.dashboards.display')}
                      </legend>
                      <div className='flex flex-wrap gap-1.5'>
                        {choices.map((type) => {
                          if (type === 'text') return null
                          const Icon = icons[type]
                          return (
                            <button
                              key={type}
                              type='button'
                              aria-pressed={chart === type}
                              onClick={() => update({ chart: type })}
                              className={cx(
                                'flex min-w-14 flex-1 flex-col items-center justify-center gap-1.5 rounded-md border px-1 py-2 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-hidden',
                                chart === type
                                  ? 'border-slate-900 bg-slate-100 text-gray-900 dark:border-slate-200 dark:bg-slate-800 dark:text-white'
                                  : 'border-gray-200 hover:bg-gray-50 dark:border-slate-700 dark:hover:bg-slate-900',
                              )}
                            >
                              <Icon
                                className='size-5'
                                aria-hidden
                                weight={chart === type ? 'bold' : 'regular'}
                              />
                              {t(`project.dashboards.charts.${type}`)}
                            </button>
                          )
                        })}
                      </div>
                    </fieldset>
                  ) : null}
                  {groups.length > 1 ? (
                    <div className='grid grid-cols-[minmax(0,1fr)_auto] gap-3'>
                      <Select
                        label={t('project.dashboards.group')}
                        title={groupLabel(dimension || '')}
                        selectedItem={dimension || ''}
                        items={groups}
                        labelExtractor={groupLabel}
                        onSelect={(value) =>
                          update({ dimension: value || undefined })
                        }
                      />
                      {dimension ? (
                        <Select
                          label={t('project.dashboards.rows')}
                          title={widget.limit}
                          selectedItem={widget.limit}
                          items={[5, 10, 15, 20, 25, 50]}
                          onSelect={(limit) => update({ limit })}
                          buttonClassName='min-w-24'
                        />
                      ) : null}
                    </div>
                  ) : null}
                  {measure ? (
                    <Select
                      label={t('project.dashboards.measure')}
                      title={t(`project.dashboards.measures.${measure}`)}
                      items={measures}
                      selectedItem={measure}
                      labelExtractor={(key) =>
                        t(`project.dashboards.measures.${key}`)
                      }
                      onSelect={(value) => update({ measure: value })}
                    />
                  ) : null}
                  {customMetrics.some((m) => m === metric) ? (
                    <EventFields widget={widget} update={update} />
                  ) : null}
                </>
              )}
              <Input
                label={t('project.dashboards.widgetTitle')}
                value={input.title}
                maxLength={100}
                placeholder={autoTitle}
                onChange={(e) => update({ title: e.target.value })}
              />
            </div>
            <div className='flex min-w-0 flex-col rounded-xl bg-gray-50 p-4 ring-1 ring-gray-200/80 ring-inset dark:bg-slate-900 dark:ring-slate-800'>
              <p className='mb-3 text-xs font-medium text-gray-500 dark:text-gray-400'>
                {t('project.dashboards.preview')}
              </p>
              <div className='rounded-lg bg-white p-4 text-left ring-1 ring-gray-200 dark:bg-slate-950 dark:ring-slate-800'>
                <div className='mb-3 truncate font-semibold text-gray-900 dark:text-gray-50'>
                  {title}
                </div>
                <div className={preview.chart === 'stat' ? 'h-24' : 'h-60'}>
                  <WidgetContent widget={preview} tnMapping={tnMapping} />
                </div>
              </div>
            </div>
          </div>
          {chart !== 'text' ? (
            <details
              open={!!initial.filters?.length}
              className='border-t border-gray-200 pt-4 dark:border-slate-800'
            >
              <summary className='cursor-pointer text-sm font-medium text-gray-900 dark:text-gray-100'>
                {t('project.dashboards.widgetFilters')}
                {filters.length ? ` (${filters.length})` : ''}
              </summary>
              <p className='my-3 text-xs'>
                {t('project.dashboards.filterHelp')}
              </p>
              <FilterRowsEditor
                key={source}
                active
                type={source === 'errors' ? 'errors' : 'traffic'}
                initialFilters={initialFilters}
                tnMapping={tnMapping}
                filterOptions={filterDimensions(metric)}
                onChange={setFilters}
              />
              {invalidFilters ? (
                <p role='alert' className='mt-2 text-red-600 dark:text-red-400'>
                  {t('project.dashboards.invalidFilters')}
                </p>
              ) : null}
            </details>
          ) : null}
        </div>
      }
    />
  )
}
