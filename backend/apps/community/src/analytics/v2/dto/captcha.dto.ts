import { ApiProperty } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsBoolean, IsOptional } from 'class-validator'

import { V2SummaryDto } from './v2-base.dto'

export class V2CaptchaSummaryDto extends V2SummaryDto {
  @ApiProperty({
    required: false,
    default: true,
    description: 'Include the difficulty and solve-time distributions',
  })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === 'true') return true
    if (value === 'false') return false
    return value
  })
  @IsBoolean()
  includeBreakdowns?: boolean
}
