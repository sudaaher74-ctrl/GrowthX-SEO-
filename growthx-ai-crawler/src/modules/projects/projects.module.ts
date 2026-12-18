import { Module } from '@nestjs/common';
import { ProjectsService } from './projects.service';
import { ProjectsController } from './projects.controller';
import { DatabaseModule } from '../../database/database.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import { MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';

@Module({
  imports: [DatabaseModule, OrganizationsModule],
  providers: [ProjectsService, MultiAiRouterService],
  controllers: [ProjectsController],
  exports: [ProjectsService],
})
export class ProjectsModule {}
