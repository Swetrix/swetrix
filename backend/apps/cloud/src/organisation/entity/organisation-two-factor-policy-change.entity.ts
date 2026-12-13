import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm'
import { User } from '../../user/entities/user.entity'
import { Organisation } from './organisation.entity'

@Entity()
@Index('IDX_organisation_two_factor_history', ['organisation', 'id'])
export class OrganisationTwoFactorPolicyChange {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true })
  id: string

  @ManyToOne(() => Organisation, { nullable: false, onDelete: 'CASCADE' })
  organisation: Organisation

  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  actor: User | null

  @Column()
  required: boolean

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  created: Date
}
