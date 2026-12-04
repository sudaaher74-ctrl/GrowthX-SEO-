import { IssueCountService } from '../issues/issue-count.service';
import { BadRequestException, ForbiddenException, Injectable, Logger, Optional } from '@nestjs/common';
import {
  AutomationRunKind,
  AutomationRunStatus,
  ContentPieceStatus,
  } from '@prisma/client';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { readTitleEvidence, readTitleVariants } from './pr-title-evidence';
import { isSafeFixType, unsafeFixReason } from './fix-safety';
import { resolveReactRoute } from './react-route';
import {
  assertRepositoryAuthorized,
  GITHUB_CREDENTIAL_PROVENANCE_EXPLICIT,
  GITHUB_REUSE_SENTINELS,
  isExplicitlyAuthorizedRepository,
} from './repository-auth';
import {
  resolveSafeCheckoutWriteTarget,
  validateContentDirectory,
  writeConfinedCheckoutFile,
} from './checkout-path';
import { isPublishableSeoText } from '../ai/fix-generator';
import { OWN_SCOPE } from '../crawler/website-scope';
import { PrismaService } from '../../database/prisma.service';
import { ImpactService } from '../impact/impact.service';
import { changeClassForFixType } from '../impact/change-class';
import { GitService } from '../autonomous-engineer/agents/git/git.service';
import { PatchGenerationService } from '../autonomous-engineer/agents/patch-generation/patch-generation.service';
import { RepositoryUnderstandingService } from '../autonomous-engineer/agents/repository-understanding/repository-understanding.service';
import { ValidationService } from '../autonomous-engineer/agents/validation/validation.service';
import { AutoFixService } from '../ai/auto-fix.service';
import { SecurityService } from '../security/security.service';
import { ContentGenerationService } from './content-generation.service';

interface RunStep {
  at: string;
  step: string;
  detail?: string;
  ok: boolean;
  change?: { issueId: string; url: string; field: string; before: string | null; after: string; why: string; file: string; measuredAt: string | null; source?: string; dynamic?: boolean; expression?: string | null; beforeSource?: string; sourceModule?: string; findingTitle?: string };
}

/** How many fixes one run will attempt, so a PR stays reviewable. */
const MAX_FIXES_PER_RUN = 25;

/** Fix types whose proposedValue is a display label, not the value to apply. */
const JSON_LD_FIX_TYPES = new Set(['FAQ_SCHEMA', 'PRODUCT_SCHEMA', 'ORGANIZATION_SCHEMA', 'BREADCRUMB_SCHEMA']);

/** Page file extensions the resolver will match, most specific first. */
const PAGE_EXTENSIONS = ['tsx', 'jsx', 'ts', 'js', 'mdx'] as const;

/** `page.tsx` and friends, the App Router's route entry point. */
const PAGE_FILE = new RegExp(`^page\\.(${PAGE_EXTENSIONS.join('|')})$`);

/** Never treated as an application workspace. */
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'public', 'static']);

/** Bounds the App Router walk on a pathological tree. */
const MAX_ROUTE_DEPTH = 12;

@Injectable()
export class AutomationService {
  private readonly logger = new Logger(AutomationService.name);
  private readonly reviewCache = new Map<string, { at: number; value: Awaited<ReturnType<GitService['readPullRequestEvidence']>>; recovered: RunStep[] }>();
  private readonly reviewRequests = new Map<string, Promise<{ at: number; value: Awaited<ReturnType<GitService['readPullRequestEvidence']>>; recovered: RunStep[] }>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly git: GitService,
    private readonly patcher: PatchGenerationService,
    private readonly repoUnderstanding: RepositoryUnderstandingService,
    private readonly validation: ValidationService,
    private readonly autoFix: AutoFixService,
    private readonly content: ContentGenerationService,
    private readonly security: SecurityService,
    private readonly issueCounts: IssueCountService,
    /**
     * Optional so the fix engine still runs where the impact module is not
     * wired in. A run that cannot record its interventions is worse off, not
     * broken — but it is worth knowing about, so it warns.
     */
    @Optional() private readonly impact?: ImpactService,
  ) {}

  // ───────────────────────────────────────────────── repository connection

  /**
   * Stores how to reach a client's site code. The token is encrypted at rest
   * and never returned — every read goes through `decryptToken`.
   */
  async connectRepository(
    projectId: string,
    input: {
      owner: string;
      name: string;
      accessToken: string;
      defaultBranch?: string;
      framework?: string;
      contentDir?: string;
      autoMerge?: boolean;
    },
    actorContext?: { organizationId?: string; userId?: string },
  ) {
    if (!input.owner || !input.name) {
      throw new BadRequestException('owner, name and accessToken are required.');
    }

    const owner = input.owner.trim();
    const name = input.name.trim().replace(/\.git$/i, '');

    let organizationId = actorContext?.organizationId;
    if (this.prisma.project?.findUnique) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        select: { organizationId: true },
      });
      if (!project) {
        throw new ForbiddenException('Project not found or not accessible.');
      }
      if (organizationId && project.organizationId !== organizationId) {
        throw new ForbiddenException('Project does not belong to the requesting workspace.');
      }
      organizationId = project.organizationId;
    }
    const actorUserId = actorContext?.userId?.trim();
    if (!organizationId || !actorUserId) {
      throw new ForbiddenException('An authenticated workspace user is required to connect a GitHub repository.');
    }

    // Tolerate what people paste: stray spaces or a line break, or the word "Bearer".
    let accessToken = (input.accessToken ?? '').replace(/^\s*(bearer|token)\s+/i, '').trim();
    const wantsReconnectReuse = !accessToken || GITHUB_REUSE_SENTINELS.has(accessToken);
    if (wantsReconnectReuse) {
      // ONLY ever allow reusing a credential already explicitly authorized on THIS exact project
      // and THIS exact organization — never look up another project or tenant by GitHub owner.
      const existingRepo = await this.prisma.siteRepository.findUnique({
        where: { projectId },
      });
      if (
        existingRepo &&
        existingRepo.owner.toLowerCase() === owner.toLowerCase() &&
        isExplicitlyAuthorizedRepository(existingRepo, projectId, organizationId)
      ) {
        const decrypted = this.security.decryptCredentials(existingRepo.accessTokenEncrypted);
        if (decrypted) accessToken = decrypted.trim();
      }
    }
    if (!accessToken || GITHUB_REUSE_SENTINELS.has(accessToken)) {
      throw new BadRequestException(
        'An explicit GitHub access token is required for this project. Saved credentials cannot be reused across projects or when connection provenance is unverified.',
      );
    }
    if (/\s/.test(accessToken)) {
      throw new BadRequestException('The token contains spaces or line breaks. Paste only the token itself.');
    }

    // Check it works now, not at the first run.
    let verified: { defaultBranch: string; canPush: boolean };
    try {
      verified = await this.git.verifyAccess(accessToken, owner, name);
    } catch (error: any) {
      throw new BadRequestException(error.message);
    }
    if (!verified.canPush) {
      throw new BadRequestException(
        'This token can read the repository but cannot write to it. Give it Contents and Pull requests: read and write.',
      );
    }

    const validatedContentDir = validateContentDirectory(input.contentDir);

    const data = {
      owner,
      name,
      accessTokenEncrypted: this.security.encryptCredentials(accessToken),
      connectedOrganizationId: organizationId,
      connectedByUserId: actorUserId,
      credentialProvenance: GITHUB_CREDENTIAL_PROVENANCE_EXPLICIT,
      credentialVerifiedAt: new Date(),
      defaultBranch: input.defaultBranch?.trim() || verified.defaultBranch,
      framework: input.framework ?? 'unknown',
      contentDir: validatedContentDir,
      // Never enabled from here: a fix is a pull request the customer reviews and merges.
      autoMerge: false,
    };

    const repo = await this.prisma.siteRepository.upsert({
      where: { projectId },
      update: data,
      create: { projectId, ...data },
    });

    return this.redact(repo);
  }

  async getRepository(projectId: string) {
    const repo = await this.prisma.siteRepository.findUnique({ where: { projectId } });
    return repo ? this.redact(repo) : null;
  }

  async disconnectRepository(projectId: string) {
    if (this.prisma.automationRun?.deleteMany) {
      await this.prisma.automationRun.deleteMany({
        where: { projectId },
      });
    }
    if (this.prisma.siteRepository?.deleteMany) {
      await this.prisma.siteRepository.deleteMany({
        where: { projectId },
      });
    }
    return { disconnected: true };
  }

  /** The token must never leave the server. */
  private redact<T extends { accessTokenEncrypted: string; credentialProvenance?: string | null }>(repo: T) {
    const { accessTokenEncrypted: _omitted, ...safe } = repo;
    const provenanceVerified = repo.credentialProvenance === GITHUB_CREDENTIAL_PROVENANCE_EXPLICIT;
    return { ...safe, tokenConfigured: provenanceVerified, reconnectRequired: !provenanceVerified };
  }

  // ───────────────────────────────────────────────────────────── the run

  /**
   * Applies approved SEO fixes to the client's repository and opens a pull
   * request.
   *
   * A PR is the default deliverable, not a deployment: the agency reviews the
   * diff, then merges. `autoMerge` on the repository is an explicit opt-in for
   * publishing straight to the live site.
   */
  async runFixes(projectId: string, organizationId: string, issueIds?: string[], queuedRunId?: string) {

    const repo = await this.requireRepository(projectId, organizationId);
    const run = queuedRunId ? await this.prisma.automationRun.findUnique({ where: { id: queuedRunId } }) : await this.startRun(repo.id, projectId, AutomationRunKind.FIXES);
    if (!run || (queuedRunId && (run.projectId !== projectId || run.repositoryId !== repo.id || run.status !== 'RUNNING'))) throw new BadRequestException('Queued fix run does not match this repository.');
    const steps: RunStep[] = [];
    let workingDir = '';

    // Hoisted so the catch can strip it out of a git error.
    let token = '';

    try {
      token = this.security.decryptCredentials(repo.accessTokenEncrypted);
      if (!token) throw new Error('The saved GitHub token could not be read. Reconnect the repository.');
      const issues = await this.selectIssues(projectId, issueIds);

      if (issues.length === 0) {
        return this.finishRun(run.id, AutomationRunStatus.FAILED, steps, {
          error: 'No open issues with a generated fix. Generate fixes first.',
        });
      }

      workingDir = await this.git.cloneRepository(
        `https://github.com/${repo.owner}/${repo.name}.git`,
        token,
        repo.name,
      );
      steps.push(this.step('clone', `${repo.owner}/${repo.name}`, true));

      const context = await this.repoUnderstanding.analyzeRepository(workingDir);
      steps.push(this.step('analyze', `package manager: ${context.packageManager}`, true));

      const branch = `growthx-ai/fixes-${Date.now()}`;
      await this.git.createFeatureBranch(workingDir, branch);
      steps.push(this.step('branch', branch, true));

      const changed: string[] = [];
      const skipped: string[] = [];
      /** What was applied to which page, for the intervention ledger. */
      const applied: { url: string; fixType: string; issueType: string }[] = [];

      for (const issue of issues) {
        // Two different writers use recommendedFixPatch. The crawl's analysis
        // stores prose there, which cannot be applied; only AutoFixService
        // writes the {fixType, proposedValue} JSON this needs. Nothing called
        // it before a run, so every issue arrived unusable and every run
        // reported "no usable patch" while doing nothing. Generate it here
        // when it is missing, rather than requiring the caller to know.
        let patch = this.parsePatch(issue.aiRecommendation?.recommendedFixPatch);
        // Whether `patch` came from the DB as-is, rather than being generated
        // fresh just now. A cached patch can predate a fix-generation or
        // patcher change (e.g. a schema issue that used to be mis-typed as
        // META_TITLE) and keep failing forever on stale data even after the
        // bug that produced it is fixed — so a failing cached patch gets one
        // regenerate-and-retry before being reported as unfixable.
        let patchIsCached = Boolean(patch);
        if (!patch) {
          try {
            await this.autoFix.generateFixPatch(issue.id, organizationId);
            const refreshed = await this.prisma.aIRecommendation.findUnique({
              where: { issueId: issue.id },
              select: { recommendedFixPatch: true },
            });
            patch = this.parsePatch(refreshed?.recommendedFixPatch);
          } catch (error: any) {
            skipped.push(
              `${issue.issueType}: could not generate a fix (${this.describeRunFailure(error)})`,
            );
            continue;
          }
        }
        if (!patch) {
          skipped.push(`${issue.issueType}: no usable patch could be generated`);
          continue;
        }

        // Only low-risk changes are prepared; the rest are reported, not applied.
        if (!isSafeFixType(patch.fixType)) {
          skipped.push(`${issue.issueType}: ${unsafeFixReason(patch.fixType)}`);
          continue;
        }

        const attemptApply = async (p: NonNullable<typeof patch>) => {
          // An orphan page is fixed by linking to it from elsewhere, not by
          // editing the page itself — so INTERNAL_LINKING patches a different
          // file (the homepage) than every other fix type.
          const isInternalLinking = p.fixType === 'INTERNAL_LINKING';
          const attemptTarget = isInternalLinking
            ? await this.resolveInternalLinkSource(workingDir, issue.affectedUrl, repo.framework)
            : await this.resolveTargetFile(workingDir, issue.affectedUrl, repo.framework);
          if (!attemptTarget) {
            return { target: null, outcome: { applied: false, reason: 'no matching file in the repo' } };
          }

          // JSON-LD fix types carry only a human label ("Product JSON-LD") in
          // proposedValue for display; the real object lives inside the
          // <script> tag in codeSnippet. The patcher needs the real object.
          const patchValue = JSON_LD_FIX_TYPES.has(p.fixType)
            ? this.extractJsonLd(p.codeSnippet) ?? p.proposedValue
            : p.proposedValue;

          const outcome = await this.patcher.applyFix(attemptTarget, p.fixType, patchValue, {
            href: isInternalLinking ? issue.affectedUrl : undefined,
          });
          return { target: attemptTarget, outcome };
        };

        let { target, outcome } = await attemptApply(patch);

        if (!outcome.applied && patchIsCached) {
          try {
            await this.autoFix.generateFixPatch(issue.id, organizationId);
            const refreshed = await this.prisma.aIRecommendation.findUnique({
              where: { issueId: issue.id },
              select: { recommendedFixPatch: true },
            });
            const retried = this.parsePatch(refreshed?.recommendedFixPatch);
            if (retried) {
              patch = retried;
              patchIsCached = false;
              ({ target, outcome } = await attemptApply(patch));
            }
          } catch {
            // Keep the original (cached-patch) outcome — it is still more
            // informative than the regeneration failure.
          }
        }

        if (!target) {
          skipped.push(`${issue.issueType} (${issue.affectedUrl}): no matching file in the repo`);
          continue;
        }

        if (outcome.applied) {
          changed.push(path.relative(workingDir, target));
          const field = patch.fixType === 'META_TITLE' ? 'title' : patch.fixType === 'META_DESCRIPTION' ? 'metaDescription' : null;
          steps.push({ ...this.step('change', issue.affectedUrl, true), change: {
            issueId: issue.id, url: issue.affectedUrl, field: patch.fixType,
            before: field ? issue.page?.[field] ?? null : null,
            after: JSON_LD_FIX_TYPES.has(patch.fixType) ? this.extractJsonLd(patch.codeSnippet) ?? patch.proposedValue : patch.proposedValue,
            why: patch.fixType === 'META_TITLE'
              ? 'Give this page a clear, specific name so visitors can tell what it is about in their browser and in search results.'
              : patch.fixType === 'META_DESCRIPTION'
                ? 'Give search engines a concise description of this page that can help visitors decide whether to open it. Search engines may choose their own description.'
                : patch.fixType === 'ALT_TEXT'
                  ? 'Describe the image for visitors who use screen readers and for search engines.'
                  : JSON_LD_FIX_TYPES.has(patch.fixType)
                    ? 'Make information already on the page easier for search engines to understand. This does not guarantee a special appearance in search results.'
                    : issue.explanation || issue.description || issue.recommendation,
            file: path.relative(workingDir, target),
            measuredAt: issue.page?.crawlJob?.createdAt?.toISOString() ?? null,
          } });
          if (issue.affectedUrl) {
            applied.push({
              url: issue.affectedUrl,
              fixType: patch.fixType,
              issueType: String(issue.issueType),
            });
          }
        } else {
          skipped.push(`${issue.issueType}: ${outcome.reason ?? 'not applied'}`);
        }
      }

      steps.push(this.step('patch', `${changed.length} file(s) changed, ${skipped.length} skipped`, true));
      skipped.forEach(reason => steps.push(this.step('skipped', reason, false)));

      if (changed.length === 0) {
        return this.finishRun(run.id, AutomationRunStatus.FAILED, steps, {
          error: `Nothing could be applied. ${skipped.slice(0, 5).join('; ')}`,
        });
      }

      // A build that fails is never pushed — a broken site is worse than an
      // unfixed one.
      const validated = await this.validation.validateRepository(workingDir, context.packageManager, changed);
      steps.push(this.step('validate', String(validated.output).slice(0, 400), validated.success));

      if (!validated.success) {
        return this.finishRun(run.id, AutomationRunStatus.FAILED, steps, {
          error: `Validation failed, nothing was pushed. ${String(validated.output).slice(0, 400)}`,
          filesChanged: changed,
        });
      }

      await this.git.commitAndPush(workingDir, branch, `fix(seo): apply ${changed.length} automated SEO fixes`, token);
      steps.push(this.step('push', branch, true));

      const prUrl = await this.git.createPullRequest(
        token,
        repo.owner,
        repo.name,
        `SEO fixes: ${changed.length} file(s)`,
        branch,
        repo.defaultBranch,
        this.fixPrBody(issues, changed, skipped, validated.output),
      );
      steps.push(this.step('pull_request', prUrl, true));

      await this.recordInterventions(projectId, run.id, prUrl, applied);

      return this.finishRun(run.id, AutomationRunStatus.AWAITING_REVIEW, steps, {
        branch,
        pullRequestUrl: prUrl,
        filesChanged: changed,
      });
    } catch (error: any) {
      const reason = this.describeRunFailure(error, token);
      this.logger.error(`Fix run failed for project ${projectId}: ${reason}`);
      steps.push(this.step('error', reason, false));
      return this.finishRun(run.id, AutomationRunStatus.FAILED, steps, { error: reason });
    } finally {
      await this.cleanup(workingDir);
    }
  }

  /**
   * Commits drafted content pages into the client's repository and opens a PR.
   * Only DRAFTED pieces are shipped — a plan without a written body is skipped.
   */
  async runContent(projectId: string, organizationId: string, pieceIds?: string[], queuedRunId?: string) {

    const repo = await this.requireRepository(projectId, organizationId);
    const run = queuedRunId ? await this.prisma.automationRun.findUnique({ where: { id: queuedRunId } }) : await this.startRun(repo.id, projectId, AutomationRunKind.CONTENT);
    if (!run || (queuedRunId && (run.projectId !== projectId || run.repositoryId !== repo.id || run.status !== 'RUNNING'))) throw new BadRequestException('Queued content run does not match this repository.');
    const steps: RunStep[] = [];
    let workingDir = '';

    // Hoisted so the catch can strip it out of a git error.
    let token = '';

    try {
      const pieces = await this.prisma.contentPiece.findMany({
        where: {
          projectId,
          status: ContentPieceStatus.DRAFTED,
          ...(pieceIds?.length ? { id: { in: pieceIds } } : {}),
        },
      });

      if (pieces.length === 0) {
        return this.finishRun(run.id, AutomationRunStatus.FAILED, steps, {
          error: 'No drafted content to publish. Draft a planned piece first.',
        });
      }

      token = this.security.decryptCredentials(repo.accessTokenEncrypted);
      if (!token) throw new Error('The saved GitHub token could not be read. Reconnect the repository.');
      workingDir = await this.git.cloneRepository(
        `https://github.com/${repo.owner}/${repo.name}.git`,
        token,
        repo.name,
      );
      steps.push(this.step('clone', `${repo.owner}/${repo.name}`, true));

      const context = await this.repoUnderstanding.analyzeRepository(workingDir);
      const rawContentDir = repo.contentDir ?? (await this.guessContentDir(workingDir));
      const plannedTargets = [];
      for (const piece of pieces) {
        const target = await resolveSafeCheckoutWriteTarget(workingDir, rawContentDir, piece.slug);
        plannedTargets.push({ piece, target });
      }
      steps.push(this.step('analyze', `content directory: ${plannedTargets[0].target.contentDir}`, true));

      const branch = `growthx-ai/content-${Date.now()}`;
      await this.git.createFeatureBranch(workingDir, branch);

      const changed: string[] = [];
      for (const { piece, target } of plannedTargets) {
        const markdown = this.content.toMarkdownFile({
          title: piece.title,
          metaDescription: piece.metaDescription,
          body: piece.body ?? '',
          targetQuery: piece.targetQuery,
        });
        await writeConfinedCheckoutFile(workingDir, target, markdown);
        changed.push(target.relativePath);

        await this.prisma.contentPiece.update({
          where: { id: piece.id },
          data: { status: ContentPieceStatus.COMMITTED, filePath: target.relativePath, runId: run.id },
        });
      }
      steps.push(this.step('write', `${changed.length} page(s)`, true));

      const validated = await this.validation.validateRepository(workingDir, context.packageManager, changed);
      steps.push(this.step('validate', String(validated.output).slice(0, 400), validated.success));

      if (!validated.success) {
        return this.finishRun(run.id, AutomationRunStatus.FAILED, steps, {
          error: `Validation failed, nothing was pushed. ${String(validated.output).slice(0, 400)}`,
          filesChanged: changed,
        });
      }

      await this.git.commitAndPush(workingDir, branch, `content: add ${changed.length} SEO page(s)`, token);
      const prUrl = await this.git.createPullRequest(
        token,
        repo.owner,
        repo.name,
        `New content: ${changed.length} page(s)`,
        branch,
        repo.defaultBranch,
        this.contentPrBody(pieces, changed),
      );
      steps.push(this.step('pull_request', prUrl, true));

      return this.finishRun(run.id, AutomationRunStatus.AWAITING_REVIEW, steps, {
        branch,
        pullRequestUrl: prUrl,
        filesChanged: changed,
      });
    } catch (error: any) {
      const reason = this.describeRunFailure(error, token);
      this.logger.error(`Content run failed for project ${projectId}: ${reason}`);
      steps.push(this.step('error', reason, false));
      return this.finishRun(run.id, AutomationRunStatus.FAILED, steps, { error: reason });
    } finally {
      await this.cleanup(workingDir);
    }
  }

  async listRuns(projectId: string) {
    return this.prisma.automationRun.findMany({
      where: { projectId },
      orderBy: { startedAt: 'desc' },
      take: 25,
    });
  }

  async dismissRun(projectId: string, runId: string) {
    await this.prisma.automationRun.deleteMany({
      where: { id: runId, projectId, status: AutomationRunStatus.FAILED },
    });
    return { dismissed: true, runId };
  }

  async dismissFailedRuns(projectId: string) {
    const res = await this.prisma.automationRun.deleteMany({
      where: { projectId, status: AutomationRunStatus.FAILED },
    });
    return { dismissedCount: res.count };
  }

  async listChanges(projectId: string, organizationId?: string) {
    const runs = await this.listRuns(projectId);
    const repo = await this.prisma.siteRepository.findUnique({ where: { projectId } });
    let resolvedOrgId = organizationId;
    if (!resolvedOrgId && this.prisma.project?.findUnique) {
      const project = await this.prisma.project.findUnique({ where: { id: projectId }, select: { organizationId: true } });
      resolvedOrgId = project?.organizationId;
    }
    const repoAuthorized = isExplicitlyAuthorizedRepository(repo, projectId, resolvedOrgId ?? repo?.connectedOrganizationId);
    const reviews = new Map<string, Awaited<ReturnType<GitService['readPullRequestEvidence']>>>();
    const evidenceErrors = new Set<string>();
    for (const run of runs) {
      if (!repo || !repoAuthorized || !run.pullRequestUrl) continue;
      const match = run.pullRequestUrl.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)\/?$/);
      if (!match || match[1].toLowerCase() !== repo.owner.toLowerCase() || match[2].toLowerCase() !== repo.name.toLowerCase()) continue;
      try {
        const key = `${projectId}:${repo.id}:${run.id}:${run.pullRequestUrl}`;
        let cached = this.reviewCache.get(key);
        if (!cached || Date.now() - cached.at > 60000) {
          let pending = this.reviewRequests.get(key);
          if (!pending) {
            pending = (async () => {
              const token = this.security.decryptCredentials(repo.accessTokenEncrypted);
              const value = await this.git.readPullRequestEvidence(token, repo.owner, repo.name, Number(match[3]));
              const recovered = await this.recoverTitleChanges(projectId, run, value);
              const entry = { at: Date.now(), value, recovered };
              if (this.reviewCache.size >= 50) this.reviewCache.delete(this.reviewCache.keys().next().value!);
              this.reviewCache.set(key, entry);
              return entry;
            })();
            this.reviewRequests.set(key, pending);
          }
          try { cached = await pending; } finally { this.reviewRequests.delete(key); }
        }
        reviews.set(run.id, cached.value);
        const recovered = cached.recovered;
        if (recovered.length) {
          const steps = run.steps as unknown as RunStep[];
          // The final PR may have been edited after preparation. Prefer its exact revision.
          run.steps = [...steps.filter(step => !step.change || step.change.field !== 'META_TITLE'), ...recovered] as any;
        }
      } catch {
        evidenceErrors.add(run.id);
        this.logger.warn(`Could not refresh pull request evidence for run ${run.id}`);
      }
    }
    const urls = [...new Set(runs.flatMap(run => (run.steps as unknown as RunStep[])
      .flatMap(step => step.change ? [step.change.url] : [])))];
    const pages = urls.length ? await this.prisma.page.findMany({
      where: { url: { in: urls }, crawlJob: { website: { projectId, scope: OWN_SCOPE }, status: 'COMPLETED' } },
      select: { url: true, title: true, metaDescription: true, statusCode: true, blockedSuspected: true, crawlJob: { select: { createdAt: true } } },
      orderBy: { crawlJob: { createdAt: 'desc' } },
    }) : [];
    const runIds = runs.map((run) => run.id);
    const verifiedSnapshots = runIds.length && this.prisma.fixSnapshot?.findMany
      ? await this.prisma.fixSnapshot.findMany({
        where: { projectId, automationRunId: { in: runIds }, snapshotType: 'VERIFIED_LIVE' },
        orderBy: { capturedAt: 'desc' },
        select: { automationRunId: true, url: true, contentSnippet: true, capturedAt: true },
      })
      : [];
    const unsupportedChecks = runIds.length && this.prisma.fixImpactLedgerEvent?.findMany
      ? await this.prisma.fixImpactLedgerEvent.findMany({
        where: { projectId, automationRunId: { in: runIds }, eventType: 'LIVE_VERIFICATION_UNSUPPORTED' },
        orderBy: { createdAt: 'desc' },
        select: { automationRunId: true, affectedUrl: true, evidenceData: true },
      })
      : [];
    return runs.map(run => ({
      id: run.id, status: run.status, reviewState: reviews.get(run.id)?.state ?? 'UNKNOWN', mergedAt: reviews.get(run.id)?.mergedAt ?? null,
      evidenceError: evidenceErrors.has(run.id) ? 'Could not refresh GitHub evidence. Saved evidence is shown; try refreshing again.' : null,
      startedAt: run.startedAt, pullRequestUrl: run.pullRequestUrl,
      filesChanged: [...new Set(run.filesChanged)], error: run.error,
      changes: (run.steps as unknown as RunStep[]).flatMap(step => {
        if (!step.change) return [];
        const change = step.change;
        const page = pages.find(page => page.url === change.url);
        const field = change.field === 'META_TITLE' ? 'title' : change.field === 'META_DESCRIPTION' ? 'metaDescription' : null;
        const review = reviews.get(run.id);
        const boundary = review?.state === 'MERGED' && review.mergedAt ? new Date(review.mergedAt) : null;
        const proofPrefix = `${String(change.field).toUpperCase()}:`;
        const verified = verifiedSnapshots.find((snapshot) =>
          snapshot.automationRunId === run.id && snapshot.url === change.url && snapshot.contentSnippet?.startsWith(proofPrefix),
        );
        const unsupported = unsupportedChecks.find((event) => {
          const evidence = event.evidenceData as any;
          return event.automationRunId === run.id && event.affectedUrl === change.url && evidence?.field === String(change.field).toUpperCase();
        });
        const legacyChecked = Boolean(!change.dynamic && field && page && boundary && page.crawlJob.createdAt > boundary && page.statusCode === 200 && !page.blockedSuspected);
        const hasMeasurement = Boolean(verified || legacyChecked);
        const liveValue = verified?.contentSnippet
          ? verified.contentSnippet.slice(proofPrefix.length).trim()
          : legacyChecked && field ? page![field] : null;
        const checked = hasMeasurement && liveValue !== null;
        return [{ ...change, liveValue,
          checkedAt: verified?.capturedAt ?? (legacyChecked ? page!.crawlJob.createdAt : null),
          verification: checked ? (liveValue === change.after ? 'MATCHED' : 'DIFFERENT') : unsupported ? 'UNSUPPORTED' : 'NOT_CHECKED' }];
      }),
      skipped: (run.steps as unknown as RunStep[]).filter(step => step.step === 'skipped').map(step => step.detail),
    }));
  }

  private async recoverTitleChanges(projectId: string, run: { id: string; startedAt: Date }, review: Awaited<ReturnType<GitService['readPullRequestEvidence']>>): Promise<RunStep[]> {
    if (!review.files.length) return [];
    const pages = await this.prisma.page.findMany({
      where: { crawlJob: { website: { projectId, scope: OWN_SCOPE }, status: 'COMPLETED' } },
      select: { url: true, title: true, statusCode: true, blockedSuspected: true, crawlJob: { select: { createdAt: true } } },
      orderBy: { crawlJob: { createdAt: 'desc' } }, take: 10000,
    });
    const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'reigel-pr-evidence-')));
    try {
      const safeFile = (file: string) => !file.includes('\\') && !path.posix.isAbsolute(file) && !file.split('/').includes('..');
      for (const entry of [...review.files.map(file => ({ file: file.file, content: file.after })), ...review.routers]) {
        if (!safeFile(entry.file) || entry.content === null) continue;
        const target = path.join(directory, entry.file);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, entry.content);
      }
      const urlsByFile = new Map<string, string[]>();
      for (const router of review.routers) {
        const root = path.join(directory, router.file.split('/src/')[0]);
        for (const url of [...new Set(pages.map(page => page.url))].slice(0, 500)) {
          let pathname: string;
          try { pathname = new URL(url).pathname.replace(/\/$/, '') || '/'; } catch { continue; }
          const target = await resolveReactRoute(root, pathname);
          if (target) {
            const file = path.relative(directory, target).split(path.sep).join('/');
            const urls = urlsByFile.get(file) ?? [];
            if (!urls.includes(url)) urls.push(url);
            urlsByFile.set(file, urls);
          }
        }
      }
      return review.files.flatMap(file => {
        const oldTitle = readTitleEvidence(file.before);
        const newTitle = readTitleEvidence(file.after);
        const variants = readTitleVariants(file.after, newTitle.expression);
        if (JSON.stringify(oldTitle) === JSON.stringify(newTitle) || (!newTitle.value && !newTitle.expression)) return [];
        const urls = urlsByFile.get(file.file) ?? [''];
        return urls.map(url => {
          const measured = pages.find(page => page.url === url && page.crawlJob.createdAt < run.startedAt && page.statusCode === 200 && !page.blockedSuspected);
          return { ...this.step('change', url || file.file, true), change: {
            issueId: `pr:${run.id}:${file.file}:${url}`, url, field: 'META_TITLE',
            before: measured ? measured.title : oldTitle.value,
            beforeSource: measured ? 'AUDIT' : 'REPOSITORY',
            after: newTitle.value ?? (variants.length ? `The title follows the selected category:\n${variants.join('\n')}` : 'The page title adapts to the selected category or page state.'),
            dynamic: !newTitle.value, expression: newTitle.expression,
            source: `Pull request revision ${review.headSha}`, file: file.file,
            measuredAt: measured?.crawlJob.createdAt.toISOString() ?? null,
            why: 'Give this page a specific name so visitors can tell what it is about. Category pages use a title that follows the selected category.',
          } };
        });
      });
    } finally { await fs.rm(directory, { recursive: true, force: true }); }
  }

  // ─────────────────────────────────────────────────────────────── helpers

  private async requireRepository(projectId: string, organizationId: string) {
    if (this.prisma.project?.findUnique) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        select: { organizationId: true },
      });
      if (!project || project.organizationId !== organizationId) {
        throw new ForbiddenException('Project does not belong to the requesting workspace.');
      }
    }
    const repo = await this.prisma.siteRepository.findUnique({ where: { projectId } });
    if (!repo) {
      throw new BadRequestException(
        'Connect this client\'s repository first — the agent needs somewhere to write the changes.',
      );
    }
    assertRepositoryAuthorized(repo, projectId, organizationId);
    return repo;
  }

  private async selectIssues(projectId: string, issueIds?: string[]) {
    if (issueIds && (!issueIds.length || issueIds.length > MAX_FIXES_PER_RUN)) throw new BadRequestException('Select between 1 and 25 current Website Audit issues.');
    const crawls = await this.issueCounts.latestCrawls(projectId);
    const issues = await this.prisma.issue.findMany({
      where: {
        crawlJobId: { in: crawls.map(crawl => crawl.id) },
        status: 'OPEN',
        aiFixAvailable: true,
        ...(issueIds?.length ? { id: { in: issueIds } } : {}),
      },
      include: { aiRecommendation: true, page: { include: { crawlJob: { select: { createdAt: true } } } } },
      orderBy: { severity: 'asc' },
      take: MAX_FIXES_PER_RUN,
    });
    if (issueIds) {
      const available = new Set(issues.map(issue => issue.id));
      const stale = issueIds.filter(id => !available.has(id));
      if (stale.length) throw new BadRequestException(`Refresh the audit preview. Issues no longer eligible: ${stale.join(', ')}`);
    }
    return issues;
  }

  /**
   * Files every applied fix in the intervention ledger.
   *
   * `shippedAt` is deliberately left null. A pull request is not production, and
   * the measurement clock has to start when the change reached users, not when
   * it was proposed — a PR that sits unreviewed for three weeks would otherwise
   * have three weeks of unrelated citation movement counted as its "after".
   * ImpactService.markShipped sets it when the PR merges.
   *
   * Recording is best-effort: a ledger write must not fail a fix run whose PR
   * is already open, because the customer's change is real either way and the
   * run's own record already holds the PR URL.
   */
  private async recordInterventions(
    projectId: string,
    runId: string,
    pullRequestUrl: string,
    applied: { url: string; fixType: string; issueType: string }[],
  ): Promise<void> {
    if (applied.length === 0) return;
    if (!this.impact) {
      this.logger.warn(
        `${applied.length} fix(es) shipped to a PR without being recorded: the impact ledger is not wired in, ` +
          'so their effect on citation cannot be measured later.',
      );
      return;
    }

    for (const fix of applied) {
      try {
        await this.impact.recordIntervention({
          projectId,
          url: fix.url,
          changeClass: changeClassForFixType(fix.fixType),
          summary: `${fix.issueType}: ${fix.fixType}`,
          automationRunId: runId,
          pullRequestUrl,
        });
      } catch (error: any) {
        this.logger.warn(
          `Could not record intervention for ${fix.url} (${fix.fixType}): ${error.message}`,
        );
      }
    }
  }

  private parsePatch(raw?: string | null): { fixType: string; proposedValue: string; codeSnippet?: string } | null {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed?.fixType && parsed?.proposedValue && isPublishableSeoText(parsed.fixType, parsed.proposedValue) ? parsed : null;
    } catch {
      return null;
    }
  }

  /** Pulls the raw JSON-LD object out of a `<script type="application/ld+json">` code snippet. */
  private extractJsonLd(codeSnippet?: string): string | null {
    if (!codeSnippet) return null;
    const match = codeSnippet.match(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/i);
    return match ? match[1].trim() : null;
  }

  /**
   * Maps a crawled URL onto a file in the repository.
   *
   * Returns null rather than guessing when nothing matches — writing to the
   * wrong file is far worse than skipping a fix.
   */
  private async resolveTargetFile(
    repoDir: string,
    url: string,
    framework: string,
  ): Promise<string | null> {
    let segments: string[];
    try {
      segments = new URL(url).pathname.split('/').filter(Boolean);
    } catch {
      return null;
    }

    const slug = segments[segments.length - 1] ?? 'index';
    const routePath = segments.join('/');

    // A client's site is often one workspace inside a monorepo, so the app is
    // not necessarily at the clone root.
    const appRoots = await this.candidateAppRoots(repoDir);

    const htmlCandidates = [
      `${routePath || 'index'}.html`,
      path.join(routePath, 'index.html'),
      `${slug}.html`,
    ];

    if (framework === 'static-html') {
      for (const appRoot of appRoots) {
        const found = await this.firstExisting(repoDir, path.join(repoDir, appRoot), htmlCandidates);
        if (found) return found;
      }
      return null;
    }

    // Two passes, ordered by how well the match is evidenced rather than by
    // directory order: a real route in the last workspace still beats a bare
    // index.html in the first. Without this, a monorepo's `admin/index.html`
    // shadowed the Next.js page that actually serves `/`.
    for (const appRoot of appRoots) {
      const base = path.join(repoDir, appRoot);

      // App Router needs a walk rather than a join: route groups `(marketing)`
      // and parallel routes `@modal` sit in the path on disk but not in the
      // URL, so `/` can live at `src/app/(public)/page.jsx`.
      for (const appDir of ['src/app', 'app']) {
        const resolved = await this.findAppRouterPage(repoDir, path.join(base, appDir), segments);
        if (resolved) return resolved;
      }

      const pagesRouter: string[] = [];
      for (const ext of PAGE_EXTENSIONS) {
        pagesRouter.push(path.join('src/pages', `${routePath || 'index'}.${ext}`));
        pagesRouter.push(path.join('pages', `${routePath || 'index'}.${ext}`));
      }
      const found = await this.firstExisting(repoDir, base, pagesRouter);
      if (found) return found;
    }

    for (const appRoot of appRoots) {
      const found = await resolveReactRoute(path.join(repoDir, appRoot), `/${routePath}`);
      if (found) return found;
    }

    for (const appRoot of appRoots) {
      const found = await this.firstExisting(repoDir, path.join(repoDir, appRoot), htmlCandidates);
      if (found) return found;
    }

    return null;
  }

  /**
   * Finds the file to add an internal link *from*, for an orphan page.
   *
   * The homepage is the one page on any site guaranteed to already be
   * crawled, so it is the safe, unambiguous place to add the link — picking
   * some other "related" page would mean guessing, and a wrong guess here
   * means a link inserted into an unrelated customer page.
   */
  private async resolveInternalLinkSource(
    repoDir: string,
    affectedUrl: string,
    framework: string,
  ): Promise<string | null> {
    let origin: string;
    try {
      origin = new URL(affectedUrl).origin;
    } catch {
      return null;
    }

    const homepageUrl = `${origin}/`;
    const normalizedAffected = affectedUrl.endsWith('/') ? affectedUrl : `${affectedUrl}/`;
    // The homepage cannot fix its own orphan status by linking to itself.
    if (normalizedAffected === homepageUrl) return null;

    return this.resolveTargetFile(repoDir, homepageUrl, framework);
  }

  /**
   * Turns a run failure into something safe to store and useful to read.
   *
   * The clone URL carries the customer's access token, and git quotes the
   * remote back on failure — "could not read Password for
   * 'https://<token>@github.com'" — so the raw message would put a live
   * credential in the run record, in the logs and on the dashboard. Redact
   * first, then translate the failures an operator can act on.
   */
  private describeRunFailure(error: any, token?: string): string {
    let message = String(error?.message ?? error ?? 'Unknown error');

    if (token && token.length >= 8) {
      message = message.split(token).join('[REDACTED]');
    }
    // Any other credential embedded in a URL, and bearer-shaped tokens.
    message = message
      .replace(/\/\/[^/@\s]+@/g, '//[REDACTED]@')
      .replace(/\b(gh[pousr]|github_pat)_[A-Za-z0-9_]{8,}/g, '[REDACTED]');

    if (/spawn git ENOENT/i.test(message)) {
      return 'git is not available on the server, so the repository could not be cloned. This is a deployment problem, not a problem with your repository.';
    }
    if (/could not read (Password|Username)|Authentication failed|invalid username or password/i.test(message)) {
      return 'GitHub rejected the access token. Check that it has not expired and still grants Contents and Pull requests read and write access.';
    }
    if (/Repository not found|remote: Not Found|fatal: repository .* not found/i.test(message)) {
      return 'GitHub could not find that repository. Check the owner and repository name, and that the token can see it.';
    }
    if (/\b403\b|Resource not accessible|permission denied/i.test(message)) {
      return 'GitHub refused the request. The token is missing Contents or Pull requests write access for this repository.';
    }

    return message;
  }

  /** Resolves the first candidate that exists, without escaping the clone. */
  private async firstExisting(
    repoDir: string,
    base: string,
    candidates: string[],
  ): Promise<string | null> {
    for (const candidate of candidates) {
      const absolute = path.join(base, candidate);
      // Never escape the clone directory, whatever the URL contained.
      if (!absolute.startsWith(repoDir)) continue;
      try {
        await fs.access(absolute);
        const dirEntries = await fs.readdir(path.dirname(absolute));
        if (!dirEntries.includes(path.basename(absolute))) continue;
        return absolute;
      } catch {
        // try the next candidate
      }
    }
    return null;
  }

  /**
   * The clone root, plus any first-level workspace that holds a web app.
   * Ordered so the root always wins a tie.
   */
  private async candidateAppRoots(repoDir: string): Promise<string[]> {
    const roots = [''];
    let entries: import('fs').Dirent[];
    try {
      entries = await fs.readdir(repoDir, { withFileTypes: true });
    } catch {
      return roots;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) continue;
      for (const marker of ['src/app', 'app', 'src/pages', 'pages', 'index.html']) {
        try {
          await fs.access(path.join(repoDir, entry.name, marker));
          roots.push(entry.name);
          break;
        } catch {
          // keep looking
        }
      }
    }
    return roots;
  }

  /**
   * Walks an App Router tree for the page serving `segments`, ignoring route
   * groups and parallel-route folders. An exact route wins; a dynamic segment
   * (`[slug]`) is only accepted when nothing matches literally.
   */
  private async findAppRouterPage(
    repoDir: string,
    appDir: string,
    segments: string[],
  ): Promise<string | null> {
    if (!appDir.startsWith(repoDir)) return null;
    try {
      const stat = await fs.stat(appDir);
      if (!stat.isDirectory()) return null;
    } catch {
      return null;
    }

    const exact = await this.walkRoute(appDir, segments, false);
    return exact ?? (await this.walkRoute(appDir, segments, true));
  }

  private async walkRoute(
    dir: string,
    remaining: string[],
    allowDynamic: boolean,
    depth = 0,
  ): Promise<string | null> {
    if (depth > MAX_ROUTE_DEPTH) return null;

    let entries: import('fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return null;
    }

    if (remaining.length === 0) {
      for (const entry of entries) {
        if (entry.isFile() && PAGE_FILE.test(entry.name)) return path.join(dir, entry.name);
      }
    }

    const passthrough = entries.filter(
      (e) => e.isDirectory() && (/^\(.+\)$/.test(e.name) || e.name.startsWith('@')),
    );
    for (const entry of passthrough) {
      const found = await this.walkRoute(path.join(dir, entry.name), remaining, allowDynamic, depth + 1);
      if (found) return found;
    }

    if (remaining.length === 0) return null;
    const [head, ...tail] = remaining;

    const literal = entries.find((e) => e.isDirectory() && e.name === head);
    if (literal) {
      const found = await this.walkRoute(path.join(dir, head), tail, allowDynamic, depth + 1);
      if (found) return found;
    }

    if (allowDynamic) {
      const dynamic = entries.filter((e) => e.isDirectory() && /^\[.+\]$/.test(e.name));
      for (const entry of dynamic) {
        // A catch-all consumes the rest of the path.
        const rest = /^\[\.\.\./.test(entry.name) ? [] : tail;
        const found = await this.walkRoute(path.join(dir, entry.name), rest, allowDynamic, depth + 1);
        if (found) return found;
      }
    }

    return null;
  }

  /** Common content folders, checked in order of popularity. */
  private async guessContentDir(repoDir: string): Promise<string> {
    for (const dir of ['content/blog', 'content/posts', 'content', 'src/content', 'posts', '_posts']) {
      try {
        await fs.access(path.join(repoDir, dir));
        return dir;
      } catch {
        // keep looking
      }
    }
    return 'content/blog';
  }

  private fixPrBody(issues: any[], changed: string[], skipped: string[], validationOutput: string): string {
    return [
      '## Automated SEO fixes by Reigel AI',
      '',
      `Prepared **${changed.length}** change(s) from the audit findings.`,
      '',
      '### Validation',
      String(validationOutput).slice(0, 1000),
      '',
      '### Files changed',
      ...changed.map((f) => `- \`${f}\``),
      '',
      '### Issues addressed',
      ...issues.slice(0, 20).map((i) => `- **${i.severity}** ${i.issueType} — ${i.affectedUrl}`),
      skipped.length ? `\n### Skipped\n${skipped.map((s) => `- ${s}`).join('\n')}` : '',
      '',
      '> Review the diff before merging. Nothing here has been published to the live site.',
    ]
      .filter(Boolean)
      .join('\n');
  }

  private contentPrBody(pieces: any[], changed: string[]): string {
    return [
      '## New content by Reigel AI',
      '',
      `Adds **${changed.length}** page(s), written against queries where competitors are currently cited.`,
      '',
      ...pieces.map(
        (p) => `- **${p.title}** — targets \`${p.targetQuery ?? 'n/a'}\` (${p.generatedByModel ?? 'unknown model'})`,
      ),
      '',
      '> AI-written copy. Read it before merging — it is going on a client site.',
    ].join('\n');
  }

  private step(step: string, detail: string, ok: boolean): RunStep {
    return { at: new Date().toISOString(), step, detail, ok };
  }

  private async startRun(repositoryId: string, projectId: string, kind: AutomationRunKind) {
    return this.prisma.automationRun.create({
      data: { repositoryId, projectId, kind, status: AutomationRunStatus.RUNNING },
    });
  }

  private async finishRun(
    runId: string,
    status: AutomationRunStatus,
    steps: RunStep[],
    extra: { error?: string; branch?: string; pullRequestUrl?: string; filesChanged?: string[] } = {},
  ) {
    return this.prisma.automationRun.update({
      where: { id: runId },
      data: {
        status,
        steps: steps as any,
        finishedAt: new Date(),
        error: extra.error ?? null,
        branch: extra.branch ?? null,
        pullRequestUrl: extra.pullRequestUrl ?? null,
        filesChanged: extra.filesChanged ?? [],
      },
    });
  }

  /** Clones contain a customer's source; remove them as soon as we are done. */
  private async cleanup(dir: string) {
    if (!dir) return;
    try {
      await fs.rm(dir, { recursive: true, force: true });
    } catch (error: any) {
      this.logger.warn(`Could not clean up ${dir}: ${error.message}`);
    }
  }
}
