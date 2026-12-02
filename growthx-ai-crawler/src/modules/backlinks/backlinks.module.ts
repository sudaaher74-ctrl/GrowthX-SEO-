import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../database/database.module";
import { QueueModule } from "../queue/queue.module";
import { BacklinkFetcher } from "./backlink-fetcher.service";
import { BacklinkQueue } from "./backlink-queue.service";
import { BacklinksController } from "./backlinks.controller";
import { BacklinksService } from "./backlinks.service";
import { BacklinkAnalyticsService } from "./backlink-analytics.service";
import { PublicBacklinkIndex } from "./public-backlink-index.service";
import { BacklinkDiscovery } from "./backlink-discovery.service";
import { RecommendationService } from "./recommendation.service";
import { BacklinksAdapter } from "./backlinks.adapter";
import { DataForSeoBacklinksService } from "./dataforseo-backlinks.service";
import { BacklinkIntelligenceService } from "./backlink-intelligence.service";
import { BacklinkOutreachService } from "./backlink-outreach.service";
import { BacklinkBudgetService } from "./backlink-budget.service";
import { BacklinkIntelligenceV2Service } from "./backlink-intelligence-v2.service";
import { BacklinkExecutionService } from "./backlink-execution.service";
import { BacklinkAdvancedService } from "./backlink-advanced.service";

@Module({
  imports: [DatabaseModule, QueueModule],
  controllers: [BacklinksController],
  providers: [
    BacklinksService,
    BacklinkFetcher,
    BacklinkQueue,
    BacklinkAnalyticsService,
    PublicBacklinkIndex,
    BacklinkDiscovery,
    RecommendationService,
    BacklinksAdapter,
    DataForSeoBacklinksService,
    BacklinkIntelligenceService,
    BacklinkOutreachService,
    BacklinkBudgetService,
    BacklinkIntelligenceV2Service,
    BacklinkExecutionService,
    BacklinkAdvancedService,
  ],
  exports: [
    BacklinksService,
    BacklinksAdapter,
    BacklinkDiscovery,
    DataForSeoBacklinksService,
    BacklinkIntelligenceService,
    BacklinkOutreachService,
    BacklinkBudgetService,
    BacklinkIntelligenceV2Service,
    BacklinkExecutionService,
    BacklinkAdvancedService,
  ],
})
export class BacklinksModule {}
