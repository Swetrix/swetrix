import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useBeforeUnload, useBlocker, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useAuth } from '~/providers/AuthProvider'
import { useCurrentProject } from '~/providers/CurrentProjectProvider'

import { deleteDashboard, getDashboards, saveDashboard } from './api'
import { placeWidget } from './layout'
import { maxWidgets, type Dashboard, type Widget } from './types'
import { newWidget, templateWidgets, type Template } from './widgets'

interface Draft {
  value: Dashboard
  original?: Dashboard
  past: Widget[][]
  future: Widget[][]
}

export function useDashboardEditor(tnMapping: Record<string, string>) {
  const { t } = useTranslation('common')
  const { id, allowedToManage } = useCurrentProject()
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const [draft, setDraft] = useState<Draft>()
  const [editor, setEditor] = useState<Widget>()
  const [dialog, setDialog] = useState<'new' | 'delete' | 'discard'>()
  const client = useQueryClient()
  const queryKey = ['project-dashboards', id, user?.id]
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => getDashboards(id, signal),
    refetchOnWindowFocus: !draft,
  })
  const dashboards = query.data || []
  const selectedId = params.get('dashboardId')
  const selected =
    dashboards.find((item) => item.id === selectedId) || dashboards[0]
  const dashboard = draft?.value || selected
  const editing = !!draft && allowedToManage
  const dirty =
    !!draft &&
    (draft.original?.name !== draft.value.name ||
      draft.original?.widgets !== draft.value.widgets)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const next = new URLSearchParams(nextLocation.search)
    return (
      (dirty || !!editor) &&
      (currentLocation.pathname !== nextLocation.pathname ||
        next.get('tab') !== 'dashboards' ||
        next.get('embedded') === 'true')
    )
  })
  useBeforeUnload((event) => {
    if (dirty || editor) {
      event.preventDefault()
      event.returnValue = true
    }
  })

  function select(dashboardId?: string, replace = false) {
    const next = new URLSearchParams(params)
    if (dashboardId) next.set('dashboardId', dashboardId)
    else next.delete('dashboardId')
    setParams(next, { replace, preventScrollReset: true })
  }

  function close() {
    setDialog(undefined)
    setEditor(undefined)
    setDraft(undefined)
  }

  const mutation = useMutation({
    mutationFn: async (action: 'save' | 'delete') => {
      if (action === 'delete') {
        await deleteDashboard(id, dashboard.id)
        return null
      }
      return saveDashboard(id, dashboard)
    },
    onSuccess: async (saved) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData<Dashboard[]>(queryKey, (current = dashboards) => {
        if (!saved) return current.filter((item) => item.id !== dashboard.id)
        return current.some((item) => item.id === saved.id)
          ? current.map((item) => (item.id === saved.id ? saved : item))
          : [...current, saved]
      })
      close()
      select(saved?.id, true)
      toast.success(
        t(saved ? 'project.dashboards.saved' : 'project.dashboards.deleted'),
      )
    },
    onError: () => toast.error(t('project.dashboards.saveFailed')),
  })

  function start(template?: Template, copy = false) {
    const value = template
      ? {
          id: '',
          name:
            template === 'blank'
              ? ''
              : t(`project.dashboards.templates.${template}.name`),
          widgets: templateWidgets(template, tnMapping, t),
        }
      : copy
        ? {
            ...selected,
            id: '',
            name: t('project.dashboards.copyName', {
              name: selected.name,
            }).slice(0, 100),
          }
        : selected
    setDialog(undefined)
    setDraft({
      value,
      original: value.id ? selected : undefined,
      past: [],
      future: [],
    })
  }

  function change(widgets: Widget[]) {
    if (!draft || mutation.isPending || widgets === draft.value.widgets) return
    setDraft({
      ...draft,
      value: { ...draft.value, widgets },
      past: [...draft.past.slice(-19), draft.value.widgets],
      future: [],
    })
  }

  function travel(direction: 'past' | 'future') {
    const widgets = draft?.[direction].at(-1)
    if (!draft || !widgets || mutation.isPending) return
    const other = direction === 'past' ? 'future' : 'past'
    setDraft({
      ...draft,
      value: { ...draft.value, widgets },
      [direction]: draft[direction].slice(0, -1),
      [other]: [...draft[other], draft.value.widgets],
    })
  }

  const atLimit = dashboard?.widgets.length >= maxWidgets
  const saveWidget = (widget: Widget) => {
    const exists = dashboard.widgets.some((item) => item.id === widget.id)
    if (exists) {
      change(
        dashboard.widgets.map((item) =>
          item.id === widget.id ? widget : item,
        ),
      )
    } else if (!atLimit) {
      change(placeWidget(dashboard.widgets, widget))
    }
    setEditor(undefined)
  }

  return {
    query,
    dashboards,
    selected,
    dashboard,
    draft,
    editing,
    editor,
    setEditor,
    setDialog,
    dialog,
    blocker,
    atLimit,
    select,
    start,
    close,
    change,
    travel,
    saveWidget,
    pending: mutation.isPending,
    canSave: dirty && !!dashboard.name.trim() && !mutation.isPending,
    setName: (name: string) =>
      draft && setDraft({ ...draft, value: { ...draft.value, name } }),
    cancel: () => (dirty ? setDialog('discard') : close()),
    save: () => mutation.mutate('save'),
    remove: () => mutation.mutate('delete'),
    addWidget: () => setEditor(newWidget()),
  }
}
