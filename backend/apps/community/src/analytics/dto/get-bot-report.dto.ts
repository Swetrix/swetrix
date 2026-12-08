import { ApiProperty, PickType } from '@nestjs/swagger'
import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator'
import { GetDataDto } from './getData.dto'

const BOT_SCOPES = ['all', 'ai', 'blocked'] as const

export class GetBotReportDto extends PickType(GetDataDto, [
  'pid',
  'period',
  'timeBucket',
] as const) {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string

  @ApiProperty({ required: false })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  timezone?: string

  @ApiProperty({ required: false, enum: BOT_SCOPES, default: 'all' })
  @IsOptional()
  @IsIn(BOT_SCOPES)
  scope?: (typeof BOT_SCOPES)[number]

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  provider?: string

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  purpose?: string
}
