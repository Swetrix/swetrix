import { ForbiddenException, HttpStatus } from '@nestjs/common'

import type { Organisation } from './entity/organisation.entity'

export function organisationTwoFactorAccessCondition(
  projectOrganisationId: string,
  userIdExpression: string,
): string {
  return `NOT EXISTS (
    SELECT 1 FROM organisation_member policyMember
    JOIN organisation policyOrg ON policyOrg.id = policyMember.organisationId
    JOIN user policyUser ON policyUser.id = policyMember.userId
    WHERE policyOrg.id = ${projectOrganisationId} AND policyMember.userId = ${userIdExpression}
      AND policyMember.confirmed = true AND policyOrg.requireTwoFactorAuthentication = true
      AND policyUser.isTwoFactorAuthenticationEnabled = false
  )`
}

export function isOrganisationTwoFactorRequired(
  organisation: Organisation | null | undefined,
  userId: string | null,
): boolean {
  return !!(
    userId &&
    organisation?.requireTwoFactorAuthentication &&
    organisation.members?.some(
      (member) =>
        member.confirmed &&
        member.user?.id === userId &&
        !member.user.isTwoFactorAuthenticationEnabled,
    )
  )
}

export class OrganisationTwoFactorRequiredException extends ForbiddenException {
  constructor(
    organisationName: string,
    message = `${organisationName} requires two-factor authentication.`,
  ) {
    super({
      statusCode: HttpStatus.FORBIDDEN,
      code: 'ORGANISATION_2FA_REQUIRED',
      organisationName,
      message,
    })
  }
}

export function assertOrganisationTwoFactorAccess(
  organisation: Organisation | null | undefined,
  userId: string | null,
): void {
  if (isOrganisationTwoFactorRequired(organisation, userId)) {
    throw new OrganisationTwoFactorRequiredException(organisation.name)
  }
}
