import type { FindOptionsRelations } from 'typeorm'
import type { Project } from './entity/project.entity'

export const projectAccessRelations = {
  admin: true,
  share: { user: true },
  organisation: { members: { user: true } },
} satisfies FindOptionsRelations<Project>
