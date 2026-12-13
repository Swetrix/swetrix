import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  OneToMany,
  BeforeUpdate,
  VirtualColumn,
} from 'typeorm'

import { Project } from '../../project/entity/project.entity'
import { OrganisationMember } from './organisation-member.entity'

@Entity()
export class Organisation {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column('varchar', { length: 50 })
  name: string

  @Column({ default: false })
  requireTwoFactorAuthentication: boolean

  @OneToMany(() => OrganisationMember, (member) => member.organisation)
  members: OrganisationMember[]

  @OneToMany(() => Project, (project) => project.organisation)
  projects: Project[]

  @VirtualColumn({
    select: false,
    query: (alias) =>
      `SELECT COUNT(*) FROM organisation_member WHERE organisationId = ${alias}.id`,
  })
  memberCount?: number

  @VirtualColumn({
    select: false,
    query: (alias) =>
      `SELECT COUNT(*) FROM project WHERE organisationId = ${alias}.id`,
  })
  projectCount?: number

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  created: Date

  @Column({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  updated: Date

  @BeforeUpdate()
  updateTimestamp() {
    this.updated = new Date()
  }
}
