import { QueryMetric } from '../alert/dto/alert.dto'
import {
  DEFAULT_EMAIL_SUBJECT_TEMPLATE,
  TemplateRendererService,
} from './template-renderer.service'

jest.mock('../common/constants', () => ({ PID_REGEX: /^[a-zA-Z0-9]{12}$/ }))

describe('TemplateRendererService', () => {
  const renderer = new TemplateRendererService()

  it('renders the default message and subject without HTML escaping or reinterpreting values', () => {
    const context = {
      alert_name: 'Traffic & {{value}}',
      project_name: 'My site',
      dashboard_url: 'https://example.org/?a=1&b=2',
      value: 0,
      threshold: 1,
      condition: 'less than',
      time_window: '15 minutes',
    }
    const template = renderer.getDefaultTemplate(QueryMetric.PAGE_VIEWS)
    expect(renderer.render(template, context)).toBe(
      '🔔 Alert *Traffic & {{value}}* triggered!\n\n' +
        'Project: [My site](https://example.org/?a=1&b=2)\n' +
        'Value: *0* less than *1* in the last 15 minutes.',
    )
    expect(renderer.render(DEFAULT_EMAIL_SUBJECT_TEMPLATE, context)).toBe(
      '[Swetrix] Traffic & {{value}} triggered',
    )
  })

  it('renders only own scalar values and preserves Telegram escapes', () => {
    const callback = jest.fn()
    const context = {
      error_name: 'My\\_error',
      is_new_only: false,
      threshold: null,
      callback,
      nested: { name: 'ignored' },
    }
    expect(
      renderer.render(
        '{{ error_name }} {{is_new_only}} {{threshold}}{{missing}}{{constructor}}{{nested}}{{callback}}',
        context,
      ),
    ).toBe('My\\_error false ')
    expect(callback).not.toHaveBeenCalled()
  })

  it.each([
    '{{#each @root}}{{#each @root}}{{@key}}{{/each}}{{/each}}',
    '{{#if value}}yes{{/if}}',
    '{{lookup this "value"}}',
    '{{this.value}}',
    '{{> partial}}',
  ])('treats stored Handlebars syntax as text: %s', (template) => {
    expect(renderer.render(template, { value: 1, threshold: 2 })).toBe(template)
  })

  it('bounds the total output when a large value is repeated', () => {
    const template = 'Error: {{error_message}}{{error_message}}'
    expect(renderer.render(template, { error_message: 'x'.repeat(8000) })).toBe(
      'Error: ' + 'x'.repeat(9993),
    )
  })
})
