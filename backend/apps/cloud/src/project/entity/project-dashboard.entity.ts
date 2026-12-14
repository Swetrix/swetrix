import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm'

import type { DashboardInput } from '../dto/project-dashboard.dto'
import { Project } from './project.entity'

@Entity('project_dashboard')
export class ProjectDashboard {
  @PrimaryColumn('varchar', { length: 36 })
  id: string

  @Column('varchar', { length: 12 })
  projectId: string

  @ManyToOne(() => Project, { nullable: false, onDelete: 'CASCADE' })
  project: Project

  @Column('varchar', { length: 100 })
  name: string

  @Column('json')
  widgets: DashboardInput['widgets']

  @CreateDateColumn()
  createdAt: Date
}
