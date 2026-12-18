# Reigel / GrowthX Platform Feature Guide

This guide describes the customer-facing product and the supporting features present in the repository. Reigel is the product name customers see; the code and internal documentation still use GrowthX in places. A feature may require a connected Google account, configured AI/search provider, completed crawl, or enabled plan. Where those inputs are missing, the platform should show unavailable or unmeasured data rather than inventing results.

## What the platform does

The platform brings website SEO audits, search and traffic measurements, competitor research, AI answer visibility, local SEO, backlink monitoring, task execution, and client reporting into one workspace. The basic loop is: choose a website, collect measured evidence, review prioritized opportunities, make or assign changes, verify the result, and report the work.

## Main workspace features

### Dashboard

The workspace landing page summarizes the selected website and links into the main work areas. It brings key audit health, open opportunities, search/traffic indicators, AI visibility, and recent activity into one place. It is a summary; detailed evidence and actions live in the relevant modules.

### Clients

Agency portfolio view for managing client websites. It shows client-level health and alerts, supports opening the client's workspace, and provides portfolio-level reporting and white-label report sharing. Share links are designed for clients who do not have a Reigel login. The portfolio view aggregates measurements across websites; it does not replace the source details inside each website's modules.

### Website Audit

Runs a crawl of the selected website and records page inventory, technical/on-page SEO findings, and crawl history. Depending on the crawl and configured providers, the audit can cover:

- Page titles, meta descriptions, canonicals, robots directives, headings, Open Graph and other metadata.
- Broken links, redirects, internal/external link structure, crawl depth and orphan pages.
- Images, including missing alt text and basic loading/size checks.
- Structured data, indexability, content checks, and performance/Core Web Vitals data when available.
- Issue severity, page-level evidence, recurring/new/resolved comparisons, and recommendations.

An audit is evidence captured at a particular crawl time. Counts can refer to different units: affected page checks, grouped problem types, or follow-up action items. Use the labels and timestamps shown on the specific screen when comparing numbers.

### Organic Search

Search Console-oriented view of how the website appears in Google Search. After connecting and selecting a Search Console property, it can show measured queries/keywords, clicks, impressions, click-through rate, average position, landing pages, indexing information, changes over time, and search opportunities. Search Console data is Google's own reporting and has reporting delays; it is not a live rank tracker for every location.

### Traffic

Analytics-oriented view of website visits and engagement. Connecting a GA4 property enables measured sessions/users and related engagement or conversion views, depending on the available property data. Search Console measures Google Search performance; GA4 measures activity on the website. Those figures have different definitions and date windows, so they should not be treated as interchangeable.

### Competitor Intelligence

Tracks selected competitor websites and compares their observed pages and search/SEO signals with the selected website. The current workspace has four views:

- **Battleground:** competitor overview and comparison.
- **Gaps:** observed content/search opportunities where competitors have coverage.
- **Rival Radar:** technical/site signals and changes worth reviewing.
- **Full Report:** consolidated competitor findings.

Competitors can be added manually or suggested using configured live-search/model providers. Competitor findings depend on actual search/crawl evidence; suggestions are not proof that a company is a direct business competitor.

### Backlink Intelligence

Imports referring-page candidates, fetches public source pages, and verifies observed links to the customer or saved competitors. It records anchors, link attributes, observations, freshness, and destination readiness. It can identify broken destinations, confirmed lost links, competitor source gaps, and possible outreach/recovery tasks. Users choose destinations and perform outreach themselves; the platform does not publish links or send outreach automatically.

Backlink source discovery can use user imports, Search Console Links CSV, project crawl evidence, and supported public/archive sources. An imported URL is only a candidate until a link is actually observed. Some discovery sources can return partial or zero results; that does not mean a backlink exists or that the site has no links on the wider web. The current design does not rely on a paid backlink index.

### Local & Maps SEO

Local SEO workspace for a connected Google Business Profile (GBP): listing setup, profile signals, review monitoring and reply drafts, local search visibility, and geo-grid rank scans where Google Places configuration is available. A geo-grid is a location-based sample of searches, not a guarantee of rank at every nearby address. Review replies are drafts for a person to review and post.

### AI Visibility

Checks whether selected buyer questions or prompts surface the business in supported AI search assistants, and records answer/citation evidence. It can compare brand mentions, cited URLs, competitors, and the site's pages that may answer a prompt. The visualizer helps inspect captured answers and sources. Results depend on configured AI providers and prompt sampling; they are observations from those checks, not a universal ranking or promise of citation.

### Fix Engine / Action Plan

Turns findings from website, search, analytics, competitor, and local modules into an ordered work queue. Each action can include evidence, priority, an explanation, recommended steps, lifecycle/status, and a way to verify the result. Depending on plan and connected integrations, the platform may prepare code-fix guidance, developer handoff, or repository/CMS workflows. Changes should be reviewed and approved before publishing. A recommendation is not itself a completed or verified fix.

### Monthly Report

Builds a period-based report from measured website, search, traffic, AI visibility, backlink, and fix data. A report can be locked as a historical snapshot, then shared or exported (including PDF/CSV options where available). Once locked, it represents the data captured for that period and should be read with its snapshot date; it will not necessarily match current live dashboards.

## Supporting features

### Reports

Provides focused exports and implementation/handoff guides for website audit, competitor intelligence, AI visibility, backlinks, Google/search, and plans. Reports use available measured data and can be downloaded in supported formats. Implementation guidance is advice for a developer or site owner; it does not mean changes were deployed.

### Integrations

Connects data and action sources such as Google Search Console, Google Analytics 4, Google Business Profile, GitHub, and supported CMS/provider integrations. Users authorize accounts and select the relevant property/repository/site. Availability depends on server-side OAuth credentials and provider configuration. A connected account can still require a property selection or a successful sync before a feature has data.

### Agents and automation

Settings include website configuration, agent behavior, integrations, scheduled automation, and webhook controls. Schedules can trigger crawls or configured workflows; manual runs are separate. Automation depends on worker availability, the website's cadence, plan limits, and required credentials. Review the displayed schedule and last-run information before assuming a task ran automatically.

### Credits (Tokens)

Shows workspace usage, monthly allowance, and any operator-granted bonus balance for metered AI/provider work and geo-grid scans. Failed work should not be billed. Credits are usage controls, not a payment checkout or subscription purchase. Some deployments can run in reporting-only (shadow) mode, where usage is counted without blocking work.

### Settings: websites, account, security, subscription, agency branding

Settings manage website properties, account/security details, plan/entitlement information, connected providers, agent settings, automation/webhooks, and white-label report branding. The product tour and help pages explain the workflows. Subscription controls shown in the UI may describe feature access; token credits are managed separately.

### Admin console

Role-restricted operator area for platform operations such as tenant/workspace support, token adjustments, usage/health telemetry, and automation controls. It is not part of the normal customer workflow and should only be available to authorized platform admins.

## Data and measurement guide

- **A crawl finding** is an observation about a page at a specific crawl. Multiple pages can share one problem type.
- **An action item/opportunity** is work derived from one or more observations. One action can cover many page occurrences; its count will not equal the raw finding count.
- **A verified fix** requires a follow-up check or other recorded evidence. A drafted recommendation, generated patch, or PR alone does not establish that a live page is fixed.
- **A snapshot report** is historical and can differ from live screens after new crawls or provider syncs.
- **Google Search Console, GA4, Google Business Profile, and AI checks** have different sources, definitions, date windows, sampling, and update delays.
- Empty or unavailable states mean the source may be disconnected, not selected, unsynced, not yet measured, or genuinely empty. Check the connection and last-sync/crawl details before drawing a conclusion.
- AI and third-party data features require their provider credentials. Missing credentials should result in an unavailable feature, not sample output.

## Typical end-to-end workflow

1. Create/select a client website and run its first Website Audit.
2. Connect Search Console and GA4, then select the correct Google properties.
3. Add relevant competitors and review the comparison and gaps.
4. Connect the correct Business Profile if local search matters.
5. Add buyer prompts and run AI Visibility checks.
6. Import/verify backlink sources where useful.
7. Prioritize work in Fix Engine/Action Plan; assign or implement changes.
8. Re-crawl or re-check to verify outcomes.
9. Review the monthly report, lock the period when ready, and share/export it.

## Current deployment note

As of December 4, 2026, PR #188's commit `5cd8d80747654b7b09acd738703765dad751edd2` is live on both Vercel (`reigel.in`) and the PC-hosted API (`api.reigel.in`). The API health endpoint reports that commit, and the API and worker containers use its image. The server's startup release pointer also targets this commit.

This guide describes product capabilities in the repository, not the live connection state of every customer account. Provider setup, plan limits, and deployment versions can change what a particular workspace can use.
