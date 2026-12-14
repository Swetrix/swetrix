import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react'
import {
  ArrowUUpLeftIcon,
  ArrowUUpRightIcon,
  CheckIcon,
  CopyIcon,
  DotsThreeIcon,
  FunnelIcon,
  InfoIcon,
  PencilSimpleIcon,
  PlusIcon,
  SquaresFourIcon,
  TrashIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useCurrentProject } from '~/providers/CurrentProjectProvider'
import Button, { buttonClasses } from '~/ui/Button'
import Dropdown from '~/ui/Dropdown'
import Input from '~/ui/Input'
import Modal from '~/ui/Modal'
import DashboardHeader from '../../View/components/DashboardHeader'
import Filters from '../../View/components/Filters'
import ProjectViewHeaderActions from '../../View/components/ProjectViewHeaderActions'
import TabErrorBoundary from '../../View/components/TabErrorBoundary'
import { useViewProjectContext } from '../../View/ViewProject'
import { ChartErrorState } from '../../View/v2/loading'
import DashboardGrid from './DashboardGrid'
import TemplatePicker from './TemplatePicker'
import WidgetContent from './WidgetContent'
import WidgetEditor from './WidgetEditor'
import { widgetFilters } from './reports'
import { maxWidgets, type Widget } from './types'
import { useDashboardEditor } from './useDashboardEditor'
import { randomUUID } from '~/utils/randomUUID'
import { defaultTitle, metricLabel } from './widgets'

type Labels = Record<string, string>
type State = ReturnType<typeof useDashboardEditor>

const menuButton =
  'items-center rounded-md px-1 py-1 md:px-1 hover:bg-gray-100 dark:hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-300'

function WidgetDetails({
  widget,
  tnMapping,
}: {
  widget: Widget
  tnMapping: Labels
}) {
  const { t } = useTranslation('common')
  const { filters } = useViewProjectContext()
  const applied = widgetFilters(widget, filters)
  const skipped = filters.filter((f) => !applied.includes(f))
  const Icon = skipped.length
    ? WarningCircleIcon
    : widget.filters?.length
      ? FunnelIcon
      : InfoIcon
  if (widget.chart === 'text') return null
  return (
    <Popover>
      <PopoverButton
        className={buttonClasses({ variant: 'icon', className: 'p-1' })}
        aria-label={t('project.dashboards.details', { title: widget.title })}
      >
        <Icon
          className={
            skipped.length
              ? 'size-4 text-amber-600 dark:text-amber-400'
              : 'size-4 text-gray-400'
          }
        />
      </PopoverButton>
      <PopoverPanel
        anchor='bottom end'
        className='z-50 mt-1 w-64 space-y-2 rounded-lg bg-white p-3 text-xs wrap-anywhere text-gray-600 shadow-lg ring-1 ring-gray-200 dark:bg-slate-900 dark:text-gray-300 dark:ring-slate-700'
      >
        <p className='font-medium text-gray-900 dark:text-white'>
          {defaultTitle(widget, tnMapping, t)}
        </p>
        {widget.measure ? (
          <p>{t(`project.dashboards.measures.${widget.measure}`)}</p>
        ) : null}
        {widget.event && widget.metric === 'event_count' ? (
          <p>{metricLabel(widget.metric, t)}</p>
        ) : null}
        {applied.map((f, i) => (
          <p key={i}>
            {tnMapping[f.dimension]}{' '}
            {t(
              {
                is: 'common.is',
                is_not: 'common.isNot',
                contains: 'project.contains.is',
                contains_not: 'project.contains.not',
              }[f.operator],
            )}{' '}
            {f.value ?? t('common.notSet')}
          </p>
        ))}
        {skipped.length ? (
          <p className='text-amber-700 dark:text-amber-400'>
            {t('project.dashboards.skipped', {
              filters: skipped
                .map((f) => tnMapping[f.dimension] || f.dimension)
                .join(', '),
            })}
          </p>
        ) : null}
      </PopoverPanel>
    </Popover>
  )
}

function Selection({ state }: { state: State }) {
  const { t } = useTranslation('common')
  const { allowedToManage } = useCurrentProject()
  const { selected, dashboards, select, start, setDialog } = state
  return (
    <>
      <Dropdown
        items={dashboards}
        keyExtractor={(item) => item.id}
        onSelect={(item) => select(item.id)}
        labelExtractor={(item) => (
          <span className='flex max-w-64 items-center gap-2'>
            <span className='flex-1 truncate'>{item.name}</span>
            {item.id === selected.id ? <CheckIcon className='size-4' /> : null}
          </span>
        )}
        className='max-w-full min-w-0'
        buttonClassName='max-w-60 items-center px-1.5 py-1.5 text-base md:px-1.5 font-semibold rounded-md hover:bg-gray-100 dark:hover:bg-slate-900 focus-visible:ring-2'
        menuItemsClassName='max-h-80 overflow-y-auto'
        headless
        title={selected.name}
      />
      {allowedToManage ? (
        <>
          <Button
            size='sm'
            variant='secondary'
            className='gap-1.5'
            onClick={() => start()}
          >
            <PencilSimpleIcon className='size-4' />
            {t('common.edit')}
          </Button>
          <Button
            size='sm'
            variant='ghost'
            className='gap-1.5'
            onClick={() => setDialog('new')}
          >
            <PlusIcon className='size-4' />
            {t('project.dashboards.new')}
          </Button>
          <Dropdown
            items={['duplicate', 'delete']}
            title={
              <>
                <DotsThreeIcon weight='bold' className='size-5' />
                <span className='sr-only'>{t('common.toggleOptions')}</span>
              </>
            }
            chevron={null}
            headless
            buttonClassName={menuButton}
            onSelect={(item) =>
              item === 'duplicate'
                ? start(undefined, true)
                : setDialog('delete')
            }
            labelExtractor={(item) =>
              item === 'duplicate' ? (
                <span className='flex items-center gap-2'>
                  <CopyIcon />
                  {t('project.dashboards.duplicate')}
                </span>
              ) : (
                <span className='flex items-center gap-2 text-red-600 dark:text-red-400'>
                  <TrashIcon />
                  {t('common.delete')}
                </span>
              )
            }
          />
        </>
      ) : null}
    </>
  )
}

function EditToolbar({ state }: { state: State }) {
  const { t } = useTranslation('common')
  const {
    draft,
    dashboard,
    pending,
    setName,
    travel,
    atLimit,
    addWidget,
    cancel,
    save,
    canSave,
  } = state
  return (
    <div className='mb-4 flex flex-wrap items-center gap-2'>
      <Input
        className='min-w-40 flex-1'
        aria-label={t('project.dashboards.name')}
        placeholder={t('project.dashboards.name')}
        maxLength={100}
        value={dashboard.name}
        disabled={pending}
        onChange={(e) => setName(e.target.value)}
      />
      <Button
        variant='icon'
        disabled={pending || !draft?.past.length}
        onClick={() => travel('past')}
        title={t('project.dashboards.undo')}
        aria-label={t('project.dashboards.undo')}
      >
        <ArrowUUpLeftIcon className='size-4' />
      </Button>
      <Button
        variant='icon'
        disabled={pending || !draft?.future.length}
        onClick={() => travel('future')}
        title={t('project.dashboards.redo')}
        aria-label={t('project.dashboards.redo')}
      >
        <ArrowUUpRightIcon className='size-4' />
      </Button>
      <Button
        className='gap-1.5'
        variant='secondary'
        disabled={pending || atLimit}
        onClick={addWidget}
      >
        <PlusIcon className='size-4' />
        {t('project.dashboards.addWidget')}
      </Button>
      <Button variant='ghost' disabled={pending} onClick={cancel}>
        {t('common.cancel')}
      </Button>
      <Button disabled={!canSave} loading={pending} onClick={save}>
        {t('common.save')}
      </Button>
    </div>
  )
}

function DashboardBody({ tnMapping }: { tnMapping: Labels }) {
  const { t } = useTranslation('common')
  const state = useDashboardEditor(tnMapping)
  const { allowedToManage } = useCurrentProject()
  const {
    query,
    dashboard,
    editing,
    editor,
    setEditor,
    dialog,
    setDialog,
    blocker,
    change,
    saveWidget,
    atLimit,
    pending,
  } = state
  useEffect(() => {
    if (!editing || editor || dialog || pending || blocker.state === 'blocked')
      return
    const handle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('[role="dialog"]'))
        return
      if (event.ctrlKey || event.metaKey) {
        if (event.key.toLowerCase() === 's') {
          event.preventDefault()
          if (state.canSave) state.save()
        } else if (
          event.key.toLowerCase() === 'z' &&
          !(event.target instanceof HTMLInputElement)
        ) {
          event.preventDefault()
          state.travel(event.shiftKey ? 'future' : 'past')
        }
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [state, editing, editor, dialog, pending, blocker.state])

  if (query.isPending)
    return (
      <output
        aria-label={t('common.loading')}
        className='mt-4 block h-80 animate-pulse rounded-xl bg-gray-100 dark:bg-slate-900'
      />
    )
  if (query.isError && !editing)
    return <ChartErrorState onRetry={() => void query.refetch()} />
  if (!dashboard)
    return (
      <section className='mx-auto max-w-2xl py-12 sm:py-20'>
        <SquaresFourIcon
          className='mb-4 size-9 text-slate-700 dark:text-slate-300'
          weight='duotone'
        />
        <h1 className='text-2xl font-semibold tracking-tight text-gray-900 dark:text-white'>
          {t(
            allowedToManage
              ? 'project.dashboards.getStarted'
              : 'project.dashboards.none',
          )}
        </h1>
        <p className='mt-2 mb-6 max-w-prose text-sm text-pretty text-gray-600 dark:text-gray-400'>
          {t(
            allowedToManage
              ? 'project.dashboards.intro'
              : 'project.dashboards.viewerIntro',
          )}
        </p>
        {allowedToManage ? <TemplatePicker onSelect={state.start} /> : null}
      </section>
    )

  function actions(widget: Widget) {
    if (!editing) return <WidgetDetails widget={widget} tnMapping={tnMapping} />
    return (
      <Dropdown
        items={atLimit ? ['edit', 'remove'] : ['edit', 'duplicate', 'remove']}
        disabled={pending}
        headless
        chevron={null}
        buttonClassName={menuButton}
        title={
          <>
            <DotsThreeIcon weight='bold' className='size-5' />
            <span className='sr-only'>
              {t('project.dashboards.options', { title: widget.title })}
            </span>
          </>
        }
        labelExtractor={(item) =>
          item === 'duplicate' ? (
            t('project.dashboards.duplicate')
          ) : (
            <span
              className={
                item === 'remove' ? 'text-red-600 dark:text-red-400' : ''
              }
            >
              {t(`common.${item}`)}
            </span>
          )
        }
        onSelect={(item) => {
          if (item === 'edit') setEditor(widget)
          if (item === 'duplicate') saveWidget({ ...widget, id: randomUUID() })
          if (item === 'remove')
            change(dashboard.widgets.filter((w) => w.id !== widget.id))
        }}
      />
    )
  }

  const blocked = blocker.state === 'blocked'
  return (
    <>
      <DashboardHeader
        showCompare={false}
        showLiveVisitors={false}
        leftContent={
          editing ? (
            <span className='text-sm font-medium text-gray-600 dark:text-gray-300'>
              {t('project.dashboards.editing', {
                count: dashboard.widgets.length,
                max: maxWidgets,
              })}
            </span>
          ) : (
            <Selection state={state} />
          )
        }
        rightContent={<ProjectViewHeaderActions tnMapping={tnMapping} />}
      />
      <Filters className='mb-3' tnMapping={tnMapping} />
      {editing ? <EditToolbar state={state} /> : null}
      {dashboard.widgets.length ? (
        <DashboardGrid
          widgets={dashboard.widgets}
          editing={editing && !pending}
          onChange={change}
          renderActions={actions}
          renderWidget={(widget) => (
            <WidgetContent widget={widget} tnMapping={tnMapping} />
          )}
        />
      ) : (
        <div className='flex min-h-72 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-gray-300 px-4 text-center dark:border-slate-700'>
          <SquaresFourIcon weight='duotone' className='size-8 text-gray-400' />
          <p className='text-sm text-gray-600 dark:text-gray-300'>
            {t('project.dashboards.empty')}
          </p>
          {allowedToManage ? (
            <Button
              disabled={pending}
              className='gap-1.5'
              onClick={() => {
                if (!editing) state.start()
                state.addWidget()
              }}
            >
              <PlusIcon className='size-4' />
              {t('project.dashboards.addWidget')}
            </Button>
          ) : null}
        </div>
      )}
      {editor ? (
        <WidgetEditor
          initial={editor}
          adding={!dashboard.widgets.some((w) => w.id === editor.id)}
          tnMapping={tnMapping}
          onSave={saveWidget}
          onClose={() => setEditor(undefined)}
        />
      ) : null}
      {dialog === 'new' ? (
        <Modal
          isOpened
          size='medium'
          title={t('project.dashboards.new')}
          onClose={() => setDialog(undefined)}
          message={<TemplatePicker onSelect={state.start} />}
        />
      ) : null}
      {dialog === 'delete' ? (
        <Modal
          isOpened
          type='warning'
          title={t('project.dashboards.deleteTitle')}
          onClose={() => {
            if (!pending) setDialog(undefined)
          }}
          onSubmit={state.remove}
          isLoading={pending}
          closeText={t('common.cancel')}
          submitText={t('common.delete')}
          submitType='danger'
          message={t('project.dashboards.deleteMessage', {
            name: dashboard.name,
          })}
        />
      ) : null}
      {dialog === 'discard' || blocked ? (
        <Modal
          isOpened
          type='warning'
          title={t('project.dashboards.discardTitle')}
          onClose={() => {
            if (blocked) blocker.reset()
            setDialog(undefined)
          }}
          onSubmit={() => {
            state.close()
            if (blocked) blocker.proceed()
          }}
          closeText={t('project.dashboards.keepEditing')}
          submitText={t('project.dashboards.discard')}
          submitType='danger'
          message={t('project.dashboards.discardMessage')}
        />
      ) : null}
    </>
  )
}

export default function DashboardsView({ tnMapping }: { tnMapping: Labels }) {
  const { id } = useCurrentProject()
  return (
    <TabErrorBoundary resetKey={id}>
      <DashboardBody tnMapping={tnMapping} />
    </TabErrorBoundary>
  )
}
