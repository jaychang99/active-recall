import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';

@Module({
  controllers: [AiController],
  // Factory so the test-only constructor parameters (fetch, master key) are not treated as injection tokens.
  providers: [{ provide: AiService, useFactory: (prisma: PrismaService) => new AiService(prisma), inject: [PrismaService] }],
})
export class AiModule {}
