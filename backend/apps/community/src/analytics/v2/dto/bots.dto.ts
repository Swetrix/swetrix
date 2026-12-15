import { ApiProperty, OmitType } from '@nestjs/swagger'
import { IsEnum, IsIn, IsOptional } from 'class-validator'

import { BotDimension, botDimensions } from '../../bot-report'
import { GetBotReportDto } from '../../dto/get-bot-report.dto'
import { TimeBucketType } from '../../dto/getData.dto'

export class V2BotsQueryDto extends OmitType(GetBotReportDto, [
  'pid',
  'timeBucket',
] as const) {
  @ApiProperty({ required: false, enum: TimeBucketType })
  @IsOptional()
  @IsEnum(TimeBucketType)
  timeBucket?: TimeBucketType
}

export class V2BotsBreakdownDto extends V2BotsQueryDto {
  @ApiProperty({ enum: botDimensions })
  @IsIn(botDimensions)
  dimension: BotDimension
}
