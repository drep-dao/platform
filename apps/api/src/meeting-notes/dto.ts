import { IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

// Meeting notes & documents DTOs. Mutations are board-only (guarded in the controller); reads are
// public. Attachments reuse the same shape as Rule Documents / §30 document proposals.

export const MEETING_DOC_TYPES = ['MEETING_NOTES', 'REPORT', 'POLICY', 'OTHER'] as const;
export const MEETING_LABEL_COLORS = ['neutral', 'emerald', 'sky', 'violet', 'amber', 'rose'] as const;

export class MeetingAttachmentDto {
  @IsString()
  source!: string; // 'UPLOAD' | 'LINK'

  @IsOptional()
  @IsString()
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsString()
  dataUrl?: string; // UPLOAD

  @IsOptional()
  @IsString()
  @MaxLength(300)
  fileName?: string; // UPLOAD

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  url?: string; // LINK
}

export class CreateMeetingDocDto {
  // '' = Library (board); a group key = that group's Documents (members).
  @IsOptional()
  @IsString()
  @MaxLength(120)
  groupKey?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(300)
  title!: string;

  @IsIn(MEETING_DOC_TYPES as unknown as string[])
  docType!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100_000)
  bodyMd?: string;

  @IsOptional()
  @IsBoolean()
  displayFilesInline?: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MeetingAttachmentDto)
  attachments?: MeetingAttachmentDto[];

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  labelIds?: string[];
}

export class UpdateMeetingDocDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(300)
  title?: string;

  @IsOptional()
  @IsIn(MEETING_DOC_TYPES as unknown as string[])
  docType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100_000)
  bodyMd?: string;

  @IsOptional()
  @IsBoolean()
  displayFilesInline?: boolean;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  labelIds?: string[];
}

export class MeetingRenameAttachmentDto {
  @IsString()
  @MaxLength(300)
  title!: string;
}

export class MeetingProbeLinkDto {
  @IsString()
  @MaxLength(2000)
  url!: string;
}

export class SaveMeetingLabelDto {
  // '' = Library (board); a group key = that group's labels (members). Only used on create.
  @IsOptional()
  @IsString()
  @MaxLength(120)
  groupKey?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name!: string;

  @IsOptional()
  @IsIn(MEETING_LABEL_COLORS as unknown as string[])
  color?: string;
}
