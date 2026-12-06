"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Panel } from "@/components/ui/console";
import { api, type CrawlJob } from "@/lib/api-client";

export function CrawlProgress({ projectId }: { projectId: string | null }) {
  const data = useQuery({ queryKey: ["project-crawl-progress", projectId], queryFn: () => api.getProjectCrawlProgress(projectId!), enabled: !!projectId, refetchInterval: 5000 });
  if (!data.data) return data.isError ? <span role="status" className="text-xs text-brand-500">Crawl counts unavailable</span> : null;
  const { active, monthlyBudget } = data.data;
  const completed = active.reduce((sum, crawl) => sum + (crawl.progress?.completed ?? crawl.pagesCrawled), 0);
  const discovered = active.reduce((sum, crawl) => sum + (crawl.progress?.discovered ?? crawl.pagesDiscovered ?? 0), 0);
  return <details className="relative shrink-0 text-xs text-brand-700">
    <summary className="cursor-pointer rounded-full border bg-surface-1 px-3 py-1.5 font-medium">
      {active.length > 0 ? `${completed.toLocaleString()} / ${discovered.toLocaleString()} URLs` : "Crawl allowance"}
    </summary>
    <Panel padded className="absolute left-0 top-full z-50 mt-2 max-h-96 w-80 max-w-[85vw] overflow-auto shadow-xl">
      <p className="mb-2">{monthlyBudget.used.toLocaleString()} / {monthlyBudget.limit.toLocaleString()} pages this month · {monthlyBudget.remaining.toLocaleString()} remaining</p>
      <p className="mb-3 text-brand-500">Resets {new Date(monthlyBudget.resetsAt).toLocaleDateString()} (UTC). Includes your website and competitors.</p>
      {data.isError && <p role="status">Updates are temporarily unavailable.</p>}
      {active.length === 0 && <p>No crawls running.</p>}
      {active.map((crawl) => <CrawlRun key={crawl.id} crawl={crawl} projectId={projectId!} />)}
    </Panel>
  </details>;
}

function CrawlRun({ crawl, projectId }: { crawl: CrawlJob; projectId: string }) {
  const queries = useQueryClient();
  const stop = useMutation({ mutationFn: () => api.cancelProjectCrawl(projectId, crawl.id),
    onSuccess: () => { void queries.invalidateQueries({ queryKey: ["latest-crawl"] }); void queries.invalidateQueries({ queryKey: ["project-crawl-progress", projectId] }); } });
  if (!crawl) return null;
  const active = ["PENDING", "RUNNING"].includes(crawl.status);
  const p = crawl.progress;
  return <div className="flex flex-wrap items-center gap-2 text-xs text-brand-700" aria-live="polite">
    {active && <>
      <span>{crawl.website?.domain}: {(p?.completed ?? crawl.pagesCrawled).toLocaleString()} completed · {(p?.discovered ?? crawl.pagesDiscovered ?? 0).toLocaleString()} discovered</span>
      {p && <span>{p.failed.toLocaleString()} failed · {p.remaining.toLocaleString()} remaining · {p.excluded.toLocaleString()} excluded</span>}
      <button type="button" disabled={stop.isPending} onClick={() => stop.mutate()} className="font-semibold text-error-600 disabled:opacity-50">
        {stop.isPending ? "Stopping…" : "Stop crawl"}
      </button>
      {stop.isError && <span role="alert">Could not stop crawl. Try again.</span>}
    </>}

  </div>;
}
