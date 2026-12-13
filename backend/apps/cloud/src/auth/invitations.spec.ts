jest.mock('../common/constants', () => ({}))
jest.mock('../common/analytics', () => ({ trackCustom: jest.fn() }))
jest.mock('../common/utils', () => ({
  getIPFromHeaders: jest.fn(),
  checkRateLimit: jest.fn(),
}))
jest.mock('../user/user.service', () => ({ UserService: class {} }))
jest.mock('../project/project.service', () => ({
  ProjectService: class {},
  deleteProjectRedis: jest.fn(),
}))
jest.mock('../organisation/organisation.service', () => ({
  OrganisationService: class {},
}))
jest.mock('../integrations/telegram/telegram.service', () => ({}))
jest.mock('../twoFactorAuth/twoFactorAuth.service', () => ({}))
jest.mock('../mailer/mailer.service', () => ({}))

import { BadRequestException, NotFoundException } from '@nestjs/common'
import { AuthController } from './auth.controller'
import { AuthService } from './auth.service'

const user = { id: 'user', email: 'invited@example.org' }
const signup = {
  email: user.email,
  password: 'a-long-pass',
  checkIfLeaked: false,
}
const project = { id: 'project', share: [] }
const organisation = { id: 'organisation', members: [] }
const invitations = [
  {
    id: 'project-invite',
    email: user.email,
    type: 'project_share',
    projectId: project.id,
    role: 'viewer',
  },
  {
    id: 'org-invite',
    email: user.email,
    type: 'organisation_member',
    organisationId: organisation.id,
    role: 'admin',
  },
]

function setup() {
  const users = {
    findUser: jest.fn(),
    findOne: jest.fn().mockResolvedValue(user),
    create: jest.fn().mockResolvedValue(user),
    updateUser: jest.fn(),
    findUserById: jest.fn().mockResolvedValue({ ...user }),
    getOrganisationsForUser: jest.fn().mockResolvedValue([]),
    omitSensitiveData: jest.fn((value) => value),
  }
  const projects = {
    findOne: jest.fn().mockResolvedValue(project),
    createShare: jest.fn(),
  }
  const organisations = {
    findOne: jest.fn().mockResolvedValue(organisation),
    createMembership: jest.fn(),
    deleteOrganisationProjectsFromRedis: jest.fn(),
  }
  const pending = {
    findById: jest.fn((id) => invitations.find((inv) => inv.id === id)),
    delete: jest.fn(),
  }
  const auth: AuthService = Object.assign(
    Object.create(AuthService.prototype),
    {
      userService: users,
      projectService: projects,
      organisationService: organisations,
      pendingInvitationService: pending,
      createUnverifiedUser: jest.fn().mockResolvedValue(user),
      sendCustomerSignupEmail: jest.fn(),
      generateJwtTokens: jest.fn(),
      getSharedProjectsForUser: jest.fn().mockResolvedValue([]),
    },
  )
  const controller = new AuthController(
    users as any,
    auth,
    projects as any,
    pending as any,
    organisations as any,
  )
  return { controller, auth, users, pending, projects, organisations }
}

it('keeps invitations pending after email and social signups without an invitation link', async () => {
  const { controller, auth, users, pending, projects, organisations } = setup()
  await controller.register(signup, null, {}, '')
  users.findOne.mockResolvedValue(null)
  await auth.registerUserGoogle('google', user.email)
  await auth.registerUserGithub(3, user.email)
  expect(users.updateUser).not.toHaveBeenCalled()
  expect(projects.createShare).not.toHaveBeenCalled()
  expect(organisations.createMembership).not.toHaveBeenCalled()
  expect(pending.delete).not.toHaveBeenCalled()
})

it('registers with only the project invitation presented by the recipient', async () => {
  const { controller, pending, projects, organisations } = setup()
  await controller.registerViaInvitation(
    { ...signup, pendingInvitationId: 'project-invite' },
    null,
    {},
    '',
  )
  expect(projects.createShare).toHaveBeenCalledWith(
    expect.objectContaining({ user, project, role: 'viewer', confirmed: true }),
  )
  expect(organisations.createMembership).not.toHaveBeenCalled()
  expect(pending.delete.mock.calls).toEqual([['project-invite']])
})

it('allows existing users to claim a matching organisation link only', async () => {
  const { controller, pending, projects, organisations } = setup()
  await controller.claimInvitation('org-invite', user.id)
  expect(organisations.createMembership).toHaveBeenCalledWith({
    user,
    organisation,
    role: 'admin',
    confirmed: true,
  })
  expect(projects.createShare).not.toHaveBeenCalled()
  expect(pending.delete.mock.calls).toEqual([['org-invite']])
})

it('rejects missing or mismatched links before registration or claim', async () => {
  const { controller, auth, users, pending } = setup()
  await expect(controller.claimInvitation('unknown', user.id)).rejects.toThrow(
    NotFoundException,
  )
  users.findOne.mockResolvedValue({ ...user, email: 'other@example.org' })
  await expect(
    controller.claimInvitation('project-invite', user.id),
  ).rejects.toThrow(BadRequestException)
  await expect(
    controller.registerViaInvitation(
      {
        ...signup,
        email: 'other@example.org',
        pendingInvitationId: 'org-invite',
      },
      null,
      {},
      '',
    ),
  ).rejects.toThrow(BadRequestException)
  expect(auth.createUnverifiedUser).not.toHaveBeenCalled()
  expect(pending.delete).not.toHaveBeenCalled()
})
