import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { ProjectsModule } from '../projects/projects.module';
import { MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { DiagnosisService } from './diagnosis.service';
import { DiagnosisController } from './diagnosis.controller';

@Module({
  imports: [DatabaseModule, OrganizationsModule, ProjectsModule],
  controllers: [DiagnosisController],
  providers: [DiagnosisService, MultiAiRouterService],
  exports: [DiagnosisService],
})
export class DiagnosisModule {}
