import { Body, Controller, Delete, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, IsString, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import type { AnswerPayload } from '@recall/contracts';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/users.service';
import { ApiError } from '../common/api-error';
import { AiService } from './ai.service';
import { isAiProvider, type AiProvider } from './ai-providers';
import { EXPLAIN_PRESET_KEYS, MAX_ESSAY_CHARS, MAX_FOLLOW_UP_CHARS, MAX_HISTORY_TURNS, type ExplainPreset } from './ai-prompts';

class SaveKeyDto {
  @IsString() @MinLength(8) @MaxLength(512) apiKey!: string;
  @IsOptional() @IsString() @MaxLength(120) model?: string | null;
}
class UpdateCredentialDto {
  @IsOptional() @IsString() @MaxLength(120) model?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}
class OpenRouterExchangeDto {
  @IsString() @MinLength(1) @MaxLength(512) code!: string;
  @IsString() @MinLength(43) @MaxLength(128) codeVerifier!: string;
}
class EssayGradeDto {
  @IsString() @MaxLength(MAX_ESSAY_CHARS) text!: string;
  /** The review round the result is saved under; default = the current round. */
  @IsOptional() @IsInt() @Min(1) reviewRound?: number;
}
class ExplainTurnDto {
  @IsOptional() @IsString() @MaxLength(MAX_FOLLOW_UP_CHARS) question?: string | null;
  @IsString() @MaxLength(20_000) answer!: string;
}
class ExplainDto {
  /** Older clients sent the thread themselves; the API now reads the saved one and uses this only when none is saved. */
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_HISTORY_TURNS) @ValidateNested({ each: true }) @Type(() => ExplainTurnDto) history?: ExplainTurnDto[];
  @IsOptional() @IsObject() answerPayload?: AnswerPayload | null;
  @IsOptional() @IsString() @MaxLength(MAX_FOLLOW_UP_CHARS) followUp?: string;
  /** One of the panel's explanation styles (see EXPLAIN_PRESETS); `followUp` may add the learner's own words. */
  @IsOptional() @IsIn(EXPLAIN_PRESET_KEYS) preset?: ExplainPreset;
  /** The review round the turn was asked in (recorded only; the thread spans every round). Default = the current round. */
  @IsOptional() @IsInt() @Min(1) reviewRound?: number;
  /** The card's on-screen shuffle seed (null = unshuffled): the prompt shows the question in that order with its labels. */
  @IsOptional() @IsString() @MaxLength(191) viewSeed?: string | null;
}

function provider(p: string): AiProvider {
  if (!isAiProvider(p)) throw ApiError.badRequest(`Unknown AI provider "${p}"`);
  return p;
}

/** The caller's own AI connection and the two AI features. Every route acts on `user.id` only. */
@ApiTags('ai')
@ApiBearerAuth()
@Controller('ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('status') status(@CurrentUser() user: AuthUser) {
    return this.ai.status(user.id);
  }

  @Put('credentials/:provider') saveKey(@CurrentUser() user: AuthUser, @Param('provider') p: string, @Body() dto: SaveKeyDto) {
    const prov = provider(p);
    if (prov === 'openrouter') throw ApiError.badRequest('OpenRouter는 로그인으로 연결하세요.');
    return this.ai.saveKey(user.id, prov, dto.apiKey, dto.model);
  }

  @Patch('credentials/:provider') update(@CurrentUser() user: AuthUser, @Param('provider') p: string, @Body() dto: UpdateCredentialDto) {
    return this.ai.update(user.id, provider(p), dto);
  }

  @Get('credentials/:provider/models') models(@CurrentUser() user: AuthUser, @Param('provider') p: string) {
    return this.ai.models(user.id, provider(p));
  }

  @Delete('credentials/:provider') remove(@CurrentUser() user: AuthUser, @Param('provider') p: string) {
    return this.ai.remove(user.id, provider(p));
  }

  @Post('openrouter/exchange') openRouter(@CurrentUser() user: AuthUser, @Body() dto: OpenRouterExchangeDto) {
    return this.ai.connectOpenRouter(user.id, dto.code, dto.codeVerifier);
  }

  @Post('questions/:id/essay-grade') gradeEssay(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: EssayGradeDto) {
    return this.ai.gradeEssay(user.id, id, dto.text, dto.reviewRound);
  }

  @Get('questions/:id/essay-grades') essayGrades(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ai.essayGrades(user.id, id);
  }

  @Post('questions/:id/explain') explain(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ExplainDto) {
    return this.ai.explain(user.id, id, dto.answerPayload ?? null, dto.followUp, dto.history ?? [], dto.reviewRound, dto.viewSeed ?? null, dto.preset ?? null);
  }

  @Get('questions/:id/chat') chat(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ai.chat(user.id, id);
  }

  @Delete('questions/:id/chat') clearChat(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ai.clearChat(user.id, id);
  }
}
