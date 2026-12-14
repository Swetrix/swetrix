import { Module, forwardRef } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'

import { ProjectService } from './project.service'
import { ProjectController } from './project.controller'
import { ProjectDashboardController } from './project-dashboard.controller'
import { ProjectDashboardRepository } from './project-dashboard.repository'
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
import { ProjectDashboard } from './entity/project-dashboard.entity'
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
      ProjectDashboard,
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
    ProjectService,
    IdempotentCreateService,
    ProjectDashboardRepository,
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
    ProjectDashboardController,
    GSCController,
    ProxyDomainController,
    ProxyDomainEdgeController,
  ],
})
export class ProjectModule {}
