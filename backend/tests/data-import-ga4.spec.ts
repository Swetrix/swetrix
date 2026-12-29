import * as crypto from 'crypto'

const runReport = jest.fn()
jest.mock('@google-analytics/data', () => ({
  BetaAnalyticsDataClient: jest.fn(() => ({ runReport })),
}))
jest.mock('google-auth-library', () => ({
  OAuth2Client: jest.fn(() => ({ setCredentials: jest.fn() })),
}))

for (const edition of ['cloud', 'community']) {
  describe(`${edition} GA4 import`, () => {
    jest.doMock(`../apps/${edition}/src/common/utils`, () => ({
      deriveKey: () => '00'.repeat(32),
    }))
    const { Ga4Mapper } = require(
      `../apps/${edition}/src/data-import/mappers/ga4.mapper`,
    )
    it.each([
      ['UTC', '2024010100', '2024-01-01 00:00:00'],
      ['Asia/Tokyo', '2024010100', '2023-12-31 15:00:00'],
      ['America/New_York', '2024010100', '2024-01-01 05:00:00'],
      ['America/New_York', '2024070100', '2024-07-01 04:00:00'],
      ['Asia/Kathmandu', '2024010100', '2023-12-31 18:15:00'],
      [undefined, '2024010100', '2024-01-01 00:00:00'],
    ])(
      'converts property hours in %s to UTC (%s)',
      async (timeZone, dateHour, expected) => {
        runReport.mockReset()
        runReport.mockImplementation(async ({ dimensions }) => [
          {
            metadata: { timeZone },
            rows: [
              {
                dimensionValues: dimensions.map(({ name }) => ({
                  value:
                    { dateHour, eventName: 'Signup' }[name as string] ||
                    '(not set)',
                })),
                metricValues: [{ value: '1' }],
              },
            ],
          },
        ])
        const mapper = new Ga4Mapper()
        const args = [
          { runReport },
          'properties/123',
          { start: '2024-01-01', end: '2024-12-31' },
          'testproject1',
          1,
        ]
        const rows = []
        for await (const row of mapper['fetchPageviews'](...args, new Map()))
          rows.push(row)
        for await (const row of mapper['fetchCustomEvents'](...args))
          rows.push(row)
        expect(rows.map((row) => [row.type, row.data.created])).toEqual([
          ['pageview', expected],
          ['custom_event', expected],
        ])
      },
    )
    it('maps paged API reports and preserves pageview and custom-event counts', async () => {
      runReport.mockReset()
      runReport.mockImplementation(async ({ dimensions, metrics }) => {
        const values: Record<string, string> = {
          dateHour: '2024010112',
          hostName: 'example.com',
          pagePath: '/',
          deviceCategory: 'desktop',
          browser: 'Chrome',
          operatingSystem: 'Linux',
          countryId: 'GB',
          eventName: 'Signup',
          sessionSource: 'google',
          sessionMedium: 'organic',
        }
        return [
          {
            rows: [
              {
                dimensionValues: dimensions.map(({ name }) => ({
                  value: values[name] || '(not set)',
                })),
                metricValues: [
                  { value: metrics[0].name === 'eventCount' ? '2' : '3' },
                ],
              },
            ],
          },
        ]
      })
      const iv = Buffer.alloc(12)
      const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.alloc(32), iv)
      const encrypted = Buffer.concat([
        cipher.update('refresh-token'),
        cipher.final(),
      ])
      const token = `${iv.toString('hex')}:${encrypted.toString('hex')}:${cipher.getAuthTag().toString('hex')}`
      const rows = []
      for await (const row of new Ga4Mapper().createRowStream(
        null,
        'testproject1',
        1,
        {
          encryptedRefreshToken: token,
          ga4PropertyId: '123',
          ga4ClientId: 'client',
          ga4ClientSecret: 'secret',
          startDate: '2024-01-01',
          endDate: '2024-01-31',
        },
      ))
        rows.push(row)
      expect(rows.filter((row) => row.type === 'pageview')).toHaveLength(3)
      expect(rows.filter((row) => row.type === 'custom_event')).toHaveLength(2)
      expect(
        rows.every((row) => row.data.created === '2024-01-01 12:00:00'),
      ).toBe(true)
      expect(runReport).toHaveBeenCalledTimes(3)
    })
  })
}
