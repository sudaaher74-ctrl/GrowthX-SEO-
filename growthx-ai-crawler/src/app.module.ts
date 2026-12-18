import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ObservabilityModule } from './modules/observability/observability.module';
import { DatabaseModule } from './database/database.module';
import { AgentsModule } from './modules/agents/agents.module';
import { StorageModule } from './storage/storage.module';
import { SecurityModule } from './modules/security/security.module';
import { ValidatorModule } from './modules/validator/validator.module';
import { RobotsModule } from './modules/robots/robots.module';
import { SitemapModule } from './modules/sitemap/sitemap.module';
import { QueueModule } from './modules/queue/queue.module';
import { CrawlerModule } from './modules/crawler/crawler.module';
import { ExtractorModule } from './modules/extractor/extractor.module';
import { AnalyzerModule } from './modules/analyzer/analyzer.module';
import { PerformanceModule } from './modules/performance/performance.module';
import { IssuesModule } from './modules/issues/issues.module';
import { GraphModule } from './modules/graph/graph.module';
import { AiModule } from './modules/ai/ai.module';
import { HistoryModule } from './modules/history/history.module';
import { CrawlerSchedulerModule } from './modules/scheduler/scheduler.module';
import { SocketModule } from './modules/socket/socket.module';
import { HealthController } from './health.controller';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { DiagnosisModule } from './modules/diagnosis/diagnosis.module';
import { AutonomousEngineerModule } from './modules/autonomous-engineer/autonomous-engineer.module';
import { AiSearchModule } from './modules/ai-search/ai-search.module';
import { RepositoryGraphModule } from './modules/repository-graph/repository-graph.module';
import { AiVisibilityModule } from './modules/ai-visibility/ai-visibility.module';
import { StrategyModule } from './modules/strategy/strategy.module';
import { PortfolioModule } from './modules/portfolio/portfolio.module';
import { AutomationModule } from './modules/automation/automation.module';
import { GroqModule } from './modules/groq/groq.module';
import { AdminModule } from './modules/admin/admin.module';
import { PlatformAdminModule } from './modules/admin/platform-admin.module';
import { LocalSeoModule } from './modules/local-seo/local-seo.module';
import { ImpactModule } from './modules/impact/impact.module';
import { MarketIntelligenceModule } from './modules/market-intelligence/market-intelligence.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { OpportunitiesModule } from './modules/opportunities/opportunities.module';
import { MarketResearchModule } from './modules/market-research/market-research.module';
import { ContentIntelligenceModule } from './modules/content-intelligence/content-intelligence.module';
import { SeoToolsModule } from './modules/seo-tools/seo-tools.module';
import { AiEngineModule } from './modules/ai-engine/ai-engine.module';
import { VoiceAgentModule } from './modules/voice-agent/voice-agent.module';
import { RivalSnapshotsModule } from './modules/rival-snapshots/rival-snapshots.module';
import { AutopilotModule } from './modules/autopilot/autopilot.module';
import { AuditReportModule } from './modules/audit-report/audit-report.module';
import { AuditV2Module } from './modules/audit-v2/audit-v2.module';
import { MonthlyReportsModule } from './modules/monthly-reports/monthly-reports.module';
import { WebhooksModule } from './modules/webhooks/webhooks.module';
import { CompetitorActionEngineModule } from './modules/competitor-action-engine/competitor-action-engine.module';
import { SavedPlansModule } from './modules/saved-plans/saved-plans.module';
import { SearchIntelligenceModule } from './modules/search-intelligence/search-intelligence.module';
import { TokensModule } from './modules/tokens/tokens.module';
import { GrowthIntelligenceModule } from './modules/growth-intelligence/growth-intelligence.module';
import { BacklinksModule } from './modules/backlinks/backlinks.module';
import { ReportContextModule } from './modules/report-context/report-context.module';


import { CsrfGuard } from './modules/auth/csrf.guard';

@Module({
  imports: [
    CompetitorActionEngineModule,
    GrowthIntelligenceModule,
    BacklinksModule,
    ConfigModule.forRoot({ isGlobal: true }),
    // `@nestjs/throttler` was a dependency but was never registered, so no
    // route had any rate limit at all. Two buckets: a burst ceiling and a
    // sustained per-minute ceiling, both keyed on caller IP by default.
    //
    // `skipIf` restricts this to HTTP. The guard is registered via APP_GUARD,
    // which Nest also applies to WebSocket handlers, and the throttler resolves
    // its request through `switchToHttp()` — left unguarded it would misbehave
    // on the crawl-progress gateway.
    //
    // The ceilings are per IP address, and one page load of the dashboard
    // fires 13 requests in its first second, so the old 10-a-second burst
    // turned ordinary navigation into "Too Many Requests" — worse for a team
    // sharing an office connection, who share one address. These defaults
    // leave room for that; the routes worth attacking (login, sign-up) carry
    // their own far tighter limits.
    ThrottlerModule.forRoot({
      throttlers: [
        { name: 'burst', ttl: 1_000, limit: Number(process.env.THROTTLE_BURST_LIMIT ?? 60) },
        { name: 'sustained', ttl: 60_000, limit: Number(process.env.THROTTLE_LIMIT ?? 900) },
      ],
      skipIf: (context) => context.getType() !== 'http',
    }),
    ObservabilityModule,
    DatabaseModule,
    ReportContextModule,
    PlatformAdminModule,
    AgentsModule,
    StorageModule,
    SecurityModule,
    ValidatorModule,
    RobotsModule,
    SitemapModule,
    QueueModule,
    ExtractorModule,
    AnalyzerModule,
    PerformanceModule,
    IssuesModule,
    GraphModule,
    AiModule,
    AiEngineModule,
    HistoryModule,
    CrawlerSchedulerModule,
    SocketModule,
    CrawlerModule,
    AuthModule,
    UsersModule,
    OrganizationsModule,
    ProjectsModule,
    DiagnosisModule,
    AutonomousEngineerModule,
    AiSearchModule,
    RepositoryGraphModule,
    AiVisibilityModule,
    StrategyModule,
    PortfolioModule,
    AutomationModule,
    GroqModule,
    AdminModule,
    LocalSeoModule,
    ImpactModule,
    MarketIntelligenceModule,
    IntegrationsModule,
    OpportunitiesModule,
    MarketResearchModule,
    ContentIntelligenceModule,
    SeoToolsModule,
    VoiceAgentModule,
    RivalSnapshotsModule,
    AutopilotModule,
    AuditReportModule,
    AuditV2Module,
    MonthlyReportsModule,
    WebhooksModule,
    SavedPlansModule,
    SearchIntelligenceModule,
    TokensModule,
  ],

  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
  ],
})
export class AppModule {}
