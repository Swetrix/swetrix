import {
  IsBoolean,
  IsOptional,
  IsInt,
  Min,
  Max,
  IsIn,
  ValidateIf,
} from 'class-validator'
import { IntersectionType, PartialType } from '@nestjs/mapped-types'
import { ApiProperty } from '@nestjs/swagger'
import type { TrackingSettings } from '../tracking-settings'
import { ProjectDTO } from './project.dto'
import { ProjectPasswordDto } from './project-password.dto'
import { MAX_ANALYTICS_RETENTION_DAYS } from '../entity/project.entity'

export class UpdateProjectDto extends IntersectionType(
  PartialType(ProjectDTO),
  ProjectPasswordDto,
) {
  @ApiProperty({
    required: false,
    description:
      "The project's state. If enabled - all the incoming analytics data will be saved.",
  })
  active?: boolean

  @ApiProperty({
    required: false,
    description:
      "When true, anyone on the internet (including Google) would be able to see the project's Dashboard.",
  })
  public?: boolean

  @ApiProperty({
    required: false,
    description:
      'When true, the incoming data will not be gathered for this project',
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  isArchived?: boolean

  @ApiProperty({
    required: false,
    description:
      'CAPTCHA PoW difficulty (number of leading zeros required). Higher = harder. Range: 2-6.',
    default: 4,
    minimum: 2,
    maximum: 6,
  })
  @IsInt()
  @Min(2)
  @Max(6)
  @IsOptional()
  captchaDifficulty?: number

  @ApiProperty({
    required: false,
    description:
      'CAPTCHA difficulty mode. Manual uses captchaDifficulty directly; auto selects difficulty dynamically from risk signals.',
    enum: ['manual', 'auto'],
    default: 'manual',
  })
  @IsIn(['manual', 'auto'])
  @IsOptional()
  captchaDifficultyMode?: 'manual' | 'auto'

  @ApiProperty({
    required: false,
    description: 'Session replay retention in days.',
    enum: [30, 90, 365, 1825],
    default: 30,
  })
  @IsInt()
  @IsIn([30, 90, 365, 1825])
  @IsOptional()
  sessionReplayRetentionDays?: number

  @ApiProperty({
    required: false,
    description:
      'Analytics retention in days. Set to 0 to disable automatic deletion. Requires the project owner’s session.',
    minimum: 0,
    maximum: MAX_ANALYTICS_RETENTION_DAYS,
    default: 0,
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(MAX_ANALYTICS_RETENTION_DAYS)
  analyticsRetentionDays?: number

  @ApiProperty({ required: false, type: Object })
  trackingSettings?: Partial<TrackingSettings>
}
