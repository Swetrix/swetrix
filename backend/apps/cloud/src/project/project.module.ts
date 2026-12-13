import { Module, forwardRef } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { ProjectService } from './project.service'
import { SessionReplayS3Service } from '../analytics/session-replay-s3.service'
import { ProjectController } from './project.controller'
import { IdempotentCreateService } from './idempotent-create.service'
import { GSCController } from './gsc.controller'
import { GSCService } from './gsc.service'
import { UserModule } from '../user/user.module'
import { ActionTokensModule } from '../action-tokens/action-tokens.module'
import { MailerModule } from '../mailer/mailer.module'
import { AppLoggerModule } from '../logger/logger.module'
import {
  Project,
  ProjectSubscriber,
  Funnel,
  ProjectShare,
  Annotation,
  PinnedProject,
  ProxyDomain,
} from './entity'
import { ProxyDomainService } from './proxy-domain.service'
import { ProxyDomainConnectService } from './proxy-domain-connect.service'
import {
  ProxyDomainController,
  ProxyDomainEdgeController,
} from './proxy-domain.controller'
import { ProjectsViewsRepository } from './repositories/projects-views.repository'
import { ProjectViewEntity } from './entity/project-view.entity'
import { ProjectViewCustomEventEntity } from './entity/project-view-custom-event.entity'
import { OrganisationModule } from '../organisation/organisation.module'
import { PendingInvitationModule } from '../pending-invitation/pending-invitation.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Project,
      ProjectShare,
      ProjectSubscriber,
      Funnel,
      Annotation,
      ProjectViewEntity,
      ProjectViewCustomEventEntity,
      PinnedProject,
      ProxyDomain,
    ]),
    forwardRef(() => UserModule),
    forwardRef(() => OrganisationModule),
    AppLoggerModule,
    ActionTokensModule,
    MailerModule,
    PendingInvitationModule,
  ],
  providers: [
    SessionReplayS3Service,
    ProjectService,
    IdempotentCreateService,
    ProjectsViewsRepository,
    GSCService,
    ProxyDomainService,
    ProxyDomainConnectService,
  ],
  exports: [
    ProjectService,
    ProjectsViewsRepository,
    GSCService,
    ProxyDomainService,
  ],
  controllers: [
    ProjectController,
    GSCController,
    ProxyDomainController,
    ProxyDomainEdgeController,
  ],
})
export class ProjectModule {}
