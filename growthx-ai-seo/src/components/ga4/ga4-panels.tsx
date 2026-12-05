"use client";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { RefreshCw } from "lucide-react";
import { ActionButton, Kpi, Panel, StatusNote, relativeTime } from "@/components/ui/console";
import {
  CHART_AXIS_TICK,
  CHART_CURSOR_LINE,
  CHART_GRID_PROPS,
  ChartTooltipCard,
} from "@/components/ui/chart-primitives";
import {
  FailedState,
  LoadingState,
  NoDataState,
  NotConfiguredState,
  NotConnectedState,
} from "@/components/ui/truthful-state";
import { useGa4Report } from "@/hooks/use-ga4-report";
import { type Ga4Report, type Ga4ReportData } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";

import { formatDayLabel, shortDay } from "@/lib/google-format";

const count = (n: number) => Math.round(n).toLocaleString();
const percent = (rate: number) => `${(rate * 100).toFixed(1)}%`;
const duration = (seconds: number) => {
  const s = Math.round(seconds);
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
};

type Ga4Hook = ReturnType<typeof useGa4Report>;

/**
 * Renders GA4 figures, or says exactly why there are none.
 *
 * Every non-data state names its cause and, where one exists, offers the one
 * action that fixes it. There is deliberately no branch that renders zeros or
 * an empty box.
 */
function Ga4Gate({
  ga4,
  children,
}: {
  ga4: Ga4Hook;
  children: (data: Ga4ReportData, report: Ga4Report) => React.ReactNode;
}) {
  const { report, sync } = ga4;
  const data = report.data;
  const retry = () => sync.mutate();
  const fetching = sync.isPending;

  if (report.isLoading) return <LoadingState compact title="Loading Google Analytics…" message="Reading the saved report for this workspace." />;
  if (report.error || !data) {
    return (
      <FailedState
        compact
        title="Could not load Google Analytics"
        error={errorMessage(report.error)}
        onRetry={() => report.refetch()}
      />
    );
  }
  if (fetching && !data.data) {
    return <LoadingState compact title="Fetching from Google Analytics…" message="This can take up to a minute the first time." />;
  }

  switch (data.state) {
    case "NOT_CONNECTED":
      return (
        <NotConnectedState
          compact
          title="Google Analytics 4 is not connected"
          missing={data.message ?? undefined}
          whyItMatters="Sessions, users and conversions come straight from your own GA4 property."
          action={{ label: "Connect Google Analytics", href: "/integrations" }}
        />
      );
    case "NEEDS_SELECTION":
      return (
        <NotConfiguredState
          compact
          title="Choose a GA4 property"
          missing={data.message ?? undefined}
          whyItMatters="Google Analytics has several properties per account; we only read the one you pick."
          actionRequired="Pick your website's property."
          action={{ label: "Choose property", href: "/integrations" }}
        />
      );
    case "NEEDS_REAUTH":
      return (
        <NotConnectedState
          compact
          title="Google Analytics needs to be reconnected"
          missing={data.message ?? undefined}
          whyItMatters="Google stopped accepting the saved permission, so nothing new can be read until you reconnect."
          actionRequired="Reconnect Google."
          action={{ label: "Reconnect", href: "/integrations" }}
        />
      );
    case "ERROR":
      return <FailedState compact title="Google Analytics could not be read" error={data.message ?? undefined} onRetry={retry} />;
    case "NEVER_SYNCED":
      return sync.error ? (
        <FailedState compact title="Google Analytics could not be read" error={errorMessage(sync.error)} onRetry={retry} />
      ) : (
        <NoDataState
          compact
          title="Nothing fetched from Google Analytics yet"
          missing={data.message ?? undefined}
          whyItMatters="The first fetch reads the last 90 days. After that it refreshes on its own every day."
          actionRequired="Fetch your Google Analytics data now."
          action={{ label: "Fetch now", onClick: retry, variant: "primary" }}
        />
      );
    case "EMPTY":
      return (
        <NoDataState
          compact
          title="Google Analytics has no data for this period"
          missing={data.message ?? undefined}
          whyItMatters="If you expected traffic, the wrong property may be selected, or its data stream is not receiving visits."
          actionRequired="Check the property, then fetch again."
          action={{ label: "Fetch again", onClick: retry, variant: "secondary" }}
          secondaryAction={{ label: "Change property", href: "/integrations" }}
        />
      );
    default: {
      if (!data.data) return null;
      const failure = sync.error ? errorMessage(sync.error) : data.lastError;
      return (
        <div className="space-y-3">
          {failure && (
            <StatusNote tone="bad">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  The latest refresh failed, so this is the data from {relativeTime(data.lastSyncedAt)}. {failure}
                </span>
                <ActionButton onClick={retry} disabled={fetching} icon={<RefreshCw size={12} />}>
                  Retry
                </ActionButton>
              </span>
            </StatusNote>
          )}
          {children(data.data, data)}
        </div>
      );
    }
  }
}

function Freshness({ ga4 }: { ga4: Ga4Hook }) {
  const data = ga4.report.data;
  if (!data?.lastSyncedAt) return null;
  return (
    <span className="flex items-center gap-2 text-[11px] text-brand-400">
      Synced {relativeTime(data.lastSyncedAt)}
      <ActionButton
        onClick={() => ga4.sync.mutate()}
        disabled={ga4.sync.isPending}
        icon={<RefreshCw size={12} className={ga4.sync.isPending ? "animate-spin" : undefined} />}
      >
        {ga4.sync.isPending ? "Refreshing…" : "Refresh"}
      </ActionButton>
    </span>
  );
}

// ── Where visitors are ──────────────────────────────────────────────────────

interface ShareRow {
  key: string;
  label: string;
  detail?: string;
  sessions: number;
  users: number;
}

/** A ranked list where each row's bar is its share of all sessions in the window. */
function ShareList({ title, rows, total }: { title: string; rows: ShareRow[]; total: number }) {
  return (
    <div>
      <p className="mb-2 text-[12px] font-semibold text-brand-950">{title}</p>
      <ul className="space-y-2.5">
        {rows.map((row) => {
          const share = total > 0 ? row.sessions / total : 0;
          return (
            <li key={row.key}>
              <div className="flex items-baseline justify-between gap-3 text-[12px]">
                <span className="min-w-0 truncate text-brand-950">
                  {row.label}
                  {row.detail && <span className="ml-1.5 text-[11px] text-brand-400">{row.detail}</span>}
                </span>
                <span className="shrink-0 font-mono text-[11.5px] text-brand-600">
                  {count(row.sessions)} sessions · {count(row.users)} users · {percent(share)}
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full rounded-full bg-brand-100">
                <div className="h-1.5 rounded-full bg-primary-600" style={{ width: `${Math.max(2, share * 100)}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const place = (name: string) => (name === "(not set)" ? "Location unknown" : name);

/**
 * Where a website's visitors are, from Google Analytics 4 — countries and the
 * cities within them. GA4 cannot place some visits at all; those rows are
 * labelled "Location unknown" rather than dropped, so the shares add up.
 */
function Ga4Geography({ d }: { d: Ga4ReportData }) {
  const total = d.totals.sessions;
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <ShareList
        title="Countries"
        total={total}
        rows={d.countries.map((c) => ({ key: c.country, label: place(c.country), sessions: c.sessions, users: c.users }))}
      />
      {d.cities && d.cities.length > 0 ? (
        <ShareList
          title="Cities and towns"
          total={total}
          rows={d.cities.map((c) => ({
            key: `${c.city}|${c.country}`,
            label: place(c.city),
            detail: c.city === "(not set)" ? undefined : place(c.country),
            sessions: c.sessions,
            users: c.users,
          }))}
        />
      ) : (
        <p className="self-center text-[12px] text-brand-500">
          Cities and towns will appear after the next refresh. Press Refresh to load them now.
        </p>
      )}
    </div>
  );
}

// ── Dashboard ───────────────────────────────────────────────────────────────

/**
 * GA4 headline figures, sessions over time and Organic Search on the Dashboard.
 * Renders nothing while GA4 is not connected — the setup guide on that page
 * already asks for the connection.
 */
export function Ga4Overview({ projectId }: { projectId: string | null }) {
  const ga4 = useGa4Report(projectId);
  if (!projectId) return null;
  if (ga4.report.data?.state === "NOT_CONNECTED") return null;

  return (
    <Panel
      title="Website traffic"
      subtitle={`From Google Analytics 4 · last ${ga4.days} days${ga4.report.data?.propertyName ? ` · ${ga4.report.data.propertyName}` : ""}`}
      actions={<Freshness ga4={ga4} />}
    >
      <div className="p-4">
        <Ga4Gate ga4={ga4}>
          {(d) => (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <Kpi domain="traffic" label="Sessions" value={count(d.totals.sessions)} sub={`${count(d.totals.views)} page views`} />
                <Kpi domain="traffic" label="Active users" value={count(d.totals.activeUsers)} sub={`${count(d.totals.newUsers)} new`} />
                <Kpi
                  domain="traffic"
                  label="Engagement rate"
                  value={percent(d.totals.engagementRate)}
                  sub={`${duration(d.totals.averageEngagementTimeSec)} average engagement time`}
                />
                <Kpi
                  domain="traffic"
                  label="Key events"
                  value={d.totals.keyEvents === null ? "—" : count(d.totals.keyEvents)}
                  sub={d.totals.keyEvents === null ? "None set up in this GA4 property" : "Conversions marked in GA4"}
                />
                <Kpi
                  domain="traffic"
                  label="Organic Search sessions"
                  value={count(d.organicSearchSessions)}
                  tone={d.organicSearchSessions > 0 ? "good" : "default"}
                  sub={
                    d.totals.sessions > 0
                      ? `${percent(d.organicSearchSessions / d.totals.sessions)} of all sessions`
                      : undefined
                  }
                />
              </div>
              <div>
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <p className="text-[12px] font-semibold text-brand-950">Sessions over time</p>
                  <div className="flex items-center gap-3 text-[11px] text-brand-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: "var(--color-series-3)" }} />
                      Sessions
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: "var(--color-series-1)" }} />
                      Active users
                    </span>
                  </div>
                </div>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={d.daily} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <defs>
                        <linearGradient id="ga4OverviewFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--color-series-3)" stopOpacity={0.18} />
                          <stop offset="100%" stopColor="var(--color-series-3)" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid {...CHART_GRID_PROPS} />
                      <XAxis dataKey="date" tickFormatter={shortDay} tick={CHART_AXIS_TICK} axisLine={false} tickLine={false} minTickGap={26} dy={6} />
                      <YAxis tick={CHART_AXIS_TICK} axisLine={false} tickLine={false} tickCount={4} allowDecimals={false} width={36} />
                      <Tooltip
                        cursor={CHART_CURSOR_LINE}
                        content={({ active, payload }) => {
                          if (!active || !payload?.length) return null;
                          const row = payload[0]?.payload as { date: string; sessions: number; users: number } | undefined;
                          if (!row) return null;
                          return (
                            <ChartTooltipCard
                              title={formatDayLabel(row.date)}
                              rows={[
                                { label: "Sessions", value: count(row.sessions), color: "var(--color-series-3)" },
                                { label: "Active users", value: count(row.users), color: "var(--color-series-1)", shape: "dash" },
                              ]}
                            />
                          );
                        }}
                      />
                      <Area
                        type="monotone"
                        name="Sessions"
                        dataKey="sessions"
                        stroke="var(--color-series-3)"
                        strokeWidth={2}
                        fill="url(#ga4OverviewFill)"
                        dot={false}
                        activeDot={{ r: 4, fill: "var(--color-series-3)", strokeWidth: 2, stroke: "var(--color-surface-1)" }}
                      />
                      <Line
                        type="monotone"
                        name="Users"
                        dataKey="users"
                        stroke="var(--color-series-1)"
                        strokeWidth={1.6}
                        strokeDasharray="4 4"
                        dot={false}
                        activeDot={{ r: 3.5, fill: "var(--color-series-1)", strokeWidth: 2, stroke: "var(--color-surface-1)" }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
              {d.countries.length > 0 && (
                <div className="border-t pt-4">
                  <p className="mb-3 text-[13px] font-semibold text-brand-950">Where your visitors are</p>
                  <Ga4Geography d={d} />
                </div>
              )}
            </div>
          )}
        </Ga4Gate>
      </div>
    </Panel>
  );
}

// ── Google Search page ──────────────────────────────────────────────────────

