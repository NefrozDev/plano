import type { AddEntryCommentRequest, FollowEntryRequest } from '@plano/common';
import { Transform } from 'class-transformer';
import { IsBoolean, IsString, Length } from 'class-validator';
import { trimString } from '../../auth/dto/trim-string.transform';

export class AddEntryCommentDto implements AddEntryCommentRequest {
  @IsString()
  @Transform(trimString)
  @Length(1, 1000)
  body!: string;
}

export class FollowEntryDto implements FollowEntryRequest {
  @IsBoolean()
  following!: boolean;
}
