import { ForbiddenException } from '@nestjs/common'
import { plainToInstance } from 'class-transformer'
import { validate } from 'class-validator'
import { API_KEY_ACCESS } from '../../../api-key/api-key.types'
import { IS_OPTIONAL_AUTH_KEY } from '../../../auth/decorators'
import { AnalyticsController } from '../../analytics.controller'
import { GetDataDto } from '../../dto/getData.dto'
import { GetFunnelsDto } from '../../dto/getFunnels.dto'
import { PatchStatusDto } from '../../dto/patch-status.dto'
import { ProjectV2Controller } from '../controllers/project-v2.controller'

jest.mock('../../../common/integrations/clickhouse', () => ({}))
jest.mock('../../../common/utils', () => ({
  deriveKey: () => 'test-secret',
  getIPFromHeaders: jest.fn(),
  checkRateLimit: jest.fn(),
}))

const pid = 'testproject1'

it('requires analytics and event access for v1 and v2 funnel reports', () => {
  for (const handler of [
    AnalyticsController.prototype.getFunnel,
    ProjectV2Controller.prototype.getFunnel,
  ]) {
    expect(Reflect.getMetadata(API_KEY_ACCESS, handler)).toMatchObject({
      scope: 'funnels:read',
      requires: ['analytics:read', 'events:read'],
    })
  }
})

it('checks project access before looking up a saved funnel', async () => {
  const analyticsService = {
    checkProjectAccess: jest.fn().mockRejectedValue(new ForbiddenException()),
    getPagesArray: jest.fn(),
  }
  const controller: AnalyticsController = Object.assign(
    Object.create(AnalyticsController.prototype),
    { analyticsService },
  )
  const data = plainToInstance(GetFunnelsDto, { pid, funnelId: 'saved' })
  await expect(controller.getFunnel(data, null, {})).rejects.toThrow(
    ForbiddenException,
  )
  expect(analyticsService.getPagesArray).not.toHaveBeenCalled()
})

it('requires authentication and project management rights for error status changes', async () => {
  const analyticsService = {
    checkManageAccess: jest
      .fn()
      .mockRejectedValueOnce(new ForbiddenException()),
    checkBillingAccess: jest.fn(),
    validateEIDs: jest.fn(),
    updateEIDStatus: jest.fn(),
  }
  const controller: AnalyticsController = Object.assign(
    Object.create(AnalyticsController.prototype),
    { analyticsService },
  )
  expect(
    Reflect.getMetadata(IS_OPTIONAL_AUTH_KEY, controller.patchStatus),
  ).toBe(false)
  expect(
    Reflect.getMetadata(API_KEY_ACCESS, controller.patchStatus),
  ).toMatchObject({
    scope: 'errors:write',
  })
  const data = plainToInstance(PatchStatusDto, {
    pid,
    eid: 'error',
    status: 'resolved',
  })
  await expect(
    controller.patchStatus(data, 'viewer', { 'x-password': 'dashboard' }, ''),
  ).rejects.toThrow(ForbiddenException)
  expect(analyticsService.checkManageAccess).toHaveBeenCalledWith(pid, 'viewer')
  expect(analyticsService.validateEIDs).not.toHaveBeenCalled()
  expect(analyticsService.updateEIDStatus).not.toHaveBeenCalled()

  await controller.patchStatus(data, 'admin', {}, '')
  expect(analyticsService.updateEIDStatus).toHaveBeenCalledWith(
    ['error'],
    'resolved',
    pid,
  )
})

it('rejects repeated filters in v1 analytics queries', async () => {
  const dto = plainToInstance(GetDataDto, {
    pid,
    timeBucket: 'day',
    filters: ['[]', '[]'],
  })
  expect((await validate(dto)).map((error) => error.property)).toEqual([
    'filters',
  ])
})
