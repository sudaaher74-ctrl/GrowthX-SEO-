"use client";

import { Suspense, useState, useMemo, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Bot,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  CreditCard,
  ExternalLink,
  FileCode2,
  GitBranch,
  GitPullRequest,
  Globe,
  HelpCircle,
  Loader2,
  Lock,
  Play,
  Plug,
  Radar,
  Radio,
  RefreshCw,
  Send,
  Shield,
  ShieldCheck,
  Sliders,
  SlidersHorizontal,
  Smartphone,
  Terminal,
  Trash2,
  Zap,
  Sparkles,
} from "lucide-react";
import { WhiteLabelSettingsCard } from "@/components/settings/white-label-settings-card";
import {
  GoogleSearchConsoleLogo,
  GoogleAnalyticsLogo,
  GitHubLogo,
  GooglePlacesLogo,
  WordPressLogo,
  ShopifyLogo,
  WebflowLogo,
} from "@/components/settings/integration-logos";
import { GitHubAgentConnectWorkflow } from "@/components/settings/github-agent-connect-workflow";
import { WordPressConnectModal, type CmsConnectPlatform } from "@/components/settings/wordpress-connect-modal";
import {
  useConnectRepository,
  useDisconnectRepository,
  useRepository,
  useWorkspace,
  useProfile,
  useMembers,
  useAddMember,
  useRemoveMember,
  useUpdateMemberRole,
  usePortfolio,
  useLocalSeo,
  useTokens,
  setActiveProject,
  useStartCrawl,
  useLatestCrawl,
  useCrawlHistory,
} from "@/hooks/use-growthx";
import { stagingEngine } from "@/lib/staging-engine";
import {
  useSubscription,
  subscriptionEngine,
  isSelfServiceFreeTier,
  SUBSCRIPTION_PLANS,
  DEFAULT_SUBSCRIPTION_LIMITS,
  type SubscriptionTierId,
} from "@/lib/subscription-engine";
import { resetTour } from "@/hooks/use-tour";
import { formatTokens, formatTokensExact, isActive, refillDate, standingOf } from "@/lib/tokens";
import { api, type GoogleProviderStatus, type Role } from "@/lib/api-client";
import { getGitHubAuthorizationUrl } from "@/lib/github-oauth-client";
import { requireSuccessfulSync } from "@/hooks/use-google";
import type { AutomationRun } from "@/lib/api-types";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/lib/error-message";
import { PropertyPicker } from "@/components/ui/property-picker";
import { relativeTime } from "@/components/ui/console";
import { PLANS, planPrice, type Currency, type BillingCycle, type PlanId } from "@/lib/pricing";

type SettingsTab =
  | "websites"
  | "credits"
  | "agents"
  | "integrations"
  | "skills"
  | "team"
  | "personalization"
  | "account"
  | "devices"
  | "subscription"
  | "automation"
  | "whitelabel";

const HIDDEN_SETTINGS_TABS = new Set(["skills", "team", "devices", "personalization"]);
const VISIBLE_SETTINGS_TABS = new Set<SettingsTab>([
  "websites",
  "credits",
  "agents",
  "integrations",
  "automation",
  "account",
  "subscription",
  "whitelabel",
]);

function normalizeSettingsTab(value: string | null): SettingsTab {
  if (!value || HIDDEN_SETTINGS_TABS.has(value) || !VISIBLE_SETTINGS_TABS.has(value as SettingsTab)) {
    return "integrations";
  }
  return value as SettingsTab;
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-brand-400">Loading Settings…</div>}>
      <SettingsClient />
    </Suspense>
  );
}

function SettingsClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = normalizeSettingsTab(searchParams?.get("tab") ?? null);
  const [activeTab, setActiveTab] = useState<SettingsTab>(rawTab);
  const qc = useQueryClient();
  const { projectId, projects } = useWorkspace();
  const currentProject = projects.find((p) => p.id === projectId);
  const repo = useRepository(projectId);

  const googleQuery = useQuery({
    queryKey: ["google-connections", projectId],
    queryFn: () => (projectId ? api.googleConnections(projectId) : null),
    enabled: Boolean(projectId),
  });

  const wpQuery = useQuery({
    queryKey: ["wordpress-connection", projectId],
    queryFn: () => (projectId ? api.getWordPressConnection(projectId) : null),
    enabled: Boolean(projectId),
    retry: false,
  });

  const shopifyQuery = useQuery({
    queryKey: ["shopify-connection", projectId],
    queryFn: () => (projectId ? api.getShopifyConnection(projectId) : null),
    enabled: Boolean(projectId),
    retry: false,
  });

  const webflowQuery = useQuery({
    queryKey: ["webflow-connection", projectId],
    queryFn: () => (projectId ? api.getWebflowConnection(projectId) : null),
    enabled: Boolean(projectId),
    retry: false,
  });

  const [isRefreshing, setIsRefreshing] = useState(false);
  const handleRefreshDiagnostics = async () => {
    setIsRefreshing(true);
    await Promise.allSettled([
      qc.invalidateQueries({ queryKey: ["google-connections", projectId] }),
      qc.invalidateQueries({ queryKey: ["repository", projectId] }),
      qc.invalidateQueries({ queryKey: ["wordpress-connection", projectId] }),
      qc.invalidateQueries({ queryKey: ["shopify-connection", projectId] }),
      qc.invalidateQueries({ queryKey: ["webflow-connection", projectId] }),
      qc.invalidateQueries({ queryKey: ["local-seo", projectId] }),
    ]);
    setTimeout(() => setIsRefreshing(false), 600);
  };

  const gsc = googleQuery.data?.providers.find((p) => p.id === "search_console");
  const ga4 = googleQuery.data?.providers.find((p) => p.id === "analytics");
  const isGscConnected = gsc?.status === "CONNECTED";
  const isGa4Connected = ga4?.status === "CONNECTED";
  const isGitHubConnected = Boolean(repo.data?.owner && repo.data?.name);
  const isCmsConnected = Boolean(
    wpQuery.data?.connected || shopifyQuery.data?.connected || webflowQuery.data?.connected
  );
  const cmsLabel = wpQuery.data?.connected
    ? "WordPress"
    : shopifyQuery.data?.connected
      ? "Shopify"
      : webflowQuery.data?.connected
        ? "Webflow"
        : "Manual";

  const totalConnectedServices =
    (isGscConnected ? 1 : 0) +
    (isGa4Connected ? 1 : 0) +
    (isGitHubConnected ? 1 : 0) +
    (isCmsConnected ? 1 : 0);

  useEffect(() => {
    const requestedTab = searchParams?.get("tab") ?? null;
    const tab = normalizeSettingsTab(requestedTab);
    setActiveTab(tab);
    if (requestedTab && requestedTab !== tab) {
      const params = new URLSearchParams(window.location.search);
      params.set("tab", tab);
      window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
    }
  }, [searchParams]);

  const setTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    try {
      const params = new URLSearchParams(window.location.search);
      params.set("tab", tab);
      window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
    } catch {
      // ignore
    }
  };

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/dashboard");
    }
  };

  return (
    <div className="mx-auto max-w-6xl pb-16 pt-2">
      {/* Top Header matching okara.ai screenshot */}
      <div className="mb-4 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-1.5 text-2xl font-bold tracking-tight text-brand-950 transition hover:text-brand-700 cursor-pointer"
        >
          <ChevronLeft size={26} className="-ml-1 text-brand-950" />
          <span>Settings</span>
        </button>

        <button
          type="button"
          onClick={handleRefreshDiagnostics}
          disabled={isRefreshing}
          className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 hover:bg-surface-3 px-3 py-1.5 text-xs font-bold text-brand-800 shadow-2xs transition active:scale-[0.98] cursor-pointer disabled:opacity-50"
          title="Ping and refresh all connected search, code, and CMS integrations"
        >
          <RefreshCw size={13} className={cn("text-brand-500", isRefreshing && "animate-spin text-signal-500")} />
          <span>{isRefreshing ? "Testing Health…" : "Diagnostic Check"}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-12">
        {/* Left Sidebar Navigation */}
        <aside className="space-y-6 md:col-span-3">
          {/* AI CMO Category */}
          <div>
            <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-brand-400">
              AI CMO
            </p>
            <nav className="space-y-0.5">
              <SidebarItem
                label="Websites"
                icon={<Globe size={15} />}
                active={activeTab === "websites"}
                onClick={() => setTab("websites")}
              />
              <SidebarItem
                label="Credits"
                icon={<Zap size={15} />}
                hasDot
                active={activeTab === "credits"}
                onClick={() => setTab("credits")}
              />
              <SidebarItem
                label="Agents"
                icon={<SlidersHorizontal size={15} />}
                active={activeTab === "agents"}
                onClick={() => setTab("agents")}
              />
              <SidebarItem
                label="Integrations"
                icon={<Plug size={15} />}
                hasDot
                active={activeTab === "integrations"}
                onClick={() => setTab("integrations")}
              />
              <SidebarItem
                label="Automation & Webhooks"
                icon={<Radio size={15} />}
                hasDot
                active={activeTab === "automation"}
                onClick={() => setTab("automation")}
              />
            </nav>
          </div>

          {/* GENERAL Category */}
          <div>
            <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-brand-400">
              General
            </p>
            <nav className="space-y-0.5">
              <SidebarItem
                label="Account & Security"
                icon={<Shield size={15} />}
                active={activeTab === "account"}
                onClick={() => setTab("account")}
              />
              <SidebarItem
                label="Subscription"
                icon={<CreditCard size={15} />}
                active={activeTab === "subscription"}
                onClick={() => setTab("subscription")}
              />
              <button
                type="button"
                onClick={() => resetTour()}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12.5px] font-medium text-brand-600 hover:bg-surface-2 hover:text-brand-950 transition-colors cursor-pointer"
              >
                <Compass size={15} className="text-brand-400" />
                <span>Product Tour</span>
              </button>
            </nav>
          </div>

          {/* AGENCY Category */}
          <div>
            <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-wider text-brand-400">
              Agency
            </p>
            <nav className="space-y-0.5">
              <SidebarItem
                label="White-Label Reports"
                icon={<Sparkles size={15} />}
                hasDot
                active={activeTab === "whitelabel"}
                onClick={() => setTab("whitelabel")}
              />
            </nav>
          </div>
        </aside>

        {/* Right Content Area */}
        <main className="space-y-8 md:col-span-9">
          {activeTab === "integrations" && <IntegrationsView />}
          {activeTab === "automation" && <AutomationWebhooksView />}
          {activeTab === "websites" && <WebsitesView />}
          {activeTab === "credits" && <CreditsView />}
          {activeTab === "agents" && <AgentsView />}
          {activeTab === "skills" && <SkillsMcpView />}
          {activeTab === "whitelabel" && (
            <WhiteLabelSettingsCard onNavigateSubscription={() => setTab("subscription")} />
          )}
          {activeTab === "team" && <TeamSettingsView />}
          {activeTab === "personalization" && <PersonalizationView />}
          {activeTab === "account" && <AccountSecurityView />}
          {activeTab === "devices" && <DevicesView />}
          {activeTab === "subscription" && <SubscriptionView />}
        </main>
      </div>
    </div>
  );
}

function SidebarItem({
  label,
  icon,
  active,
  hasDot,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  active: boolean;
  hasDot?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12.5px] transition-colors ${active
          ? "bg-brand-100 font-semibold text-brand-950 shadow-2xs"
          : "font-medium text-brand-600 hover:bg-brand-50 hover:text-brand-950"
        }`}
    >
      <span className={active ? "text-brand-950" : "text-brand-400"}>{icon}</span>
      <span>{label}</span>
      {hasDot && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-success-500" />}
    </button>
  );
}

/* =========================================================================
   1. INTEGRATIONS VIEW (PLATFORM-ACTIVE INTEGRATIONS ONLY)
   ========================================================================= */

function accountLabel(provider: GoogleProviderStatus | undefined): string {
  if (provider?.googleAccountEmail) return provider.googleAccountEmail;
  if (!provider || provider.status === "NOT_CONNECTED" || provider.status === "DISCONNECTED") return "Not connected";
  return "Connected (email not recorded — reconnect to show it)";
}

function IntegrationsView() {
  const { projectId, projects } = useWorkspace();
  const currentDomain = projects.find((p) => p.id === projectId)?.name;
  const qc = useQueryClient();
  const searchParams = useSearchParams();
  const profile = useProfile();
  const user = profile.data;

  const repo = useRepository(projectId);
  const connectRepo = useConnectRepository(projectId);
  const disconnectRepo = useDisconnectRepository(projectId);
  const localSeo = useLocalSeo(projectId);

  // Google connections query
  const googleQuery = useQuery({
    queryKey: ["google-connections", projectId],
    queryFn: () => (projectId ? api.googleConnections(projectId) : null),
    enabled: Boolean(projectId),
  });

  // WordPress connection query
  const wpQuery = useQuery({
    queryKey: ["wordpress-connection", projectId],
    queryFn: () => (projectId ? api.getWordPressConnection(projectId) : null),
    enabled: Boolean(projectId),
    retry: false,
  });

  // Shopify connection query
  const shopifyQuery = useQuery({
    queryKey: ["shopify-connection", projectId],
    queryFn: () => (projectId ? api.getShopifyConnection(projectId) : null),
    enabled: Boolean(projectId),
    retry: false,
  });

  // Webflow connection query
  const webflowQuery = useQuery({
    queryKey: ["webflow-connection", projectId],
    queryFn: () => (projectId ? api.getWebflowConnection(projectId) : null),
    enabled: Boolean(projectId),
    retry: false,
  });

  const [actionNotice, setActionNotice] = useState<{ type: "success" | "warn" | "error"; text: string } | null>(null);
  const [isStartingGitHubOAuth, setIsStartingGitHubOAuth] = useState(false);

  const disconnectWp = useMutation({
    mutationFn: () => api.disconnectWordPress(projectId!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wordpress-connection", projectId] });
      setActionNotice({ type: "success", text: "WordPress site disconnected." });
    },
    onError: (err) => setActionNotice({ type: "error", text: errorMessage(err) }),
  });

  const disconnectShopify = useMutation({
    mutationFn: () => api.disconnectShopify(projectId!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["shopify-connection", projectId] });
      setActionNotice({ type: "success", text: "Shopify store disconnected." });
    },
    onError: (err) => setActionNotice({ type: "error", text: errorMessage(err) }),
  });

  const disconnectWebflow = useMutation({
    mutationFn: () => api.disconnectWebflow(projectId!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["webflow-connection", projectId] });
      setActionNotice({ type: "success", text: "Webflow site disconnected." });
    },
    onError: (err) => setActionNotice({ type: "error", text: errorMessage(err) }),
  });

  const [cmsModalPlatform, setCmsModalPlatform] = useState<CmsConnectPlatform | null>(null);

  const gsc = googleQuery.data?.providers.find((p) => p.id === "search_console");
  const ga4 = googleQuery.data?.providers.find((p) => p.id === "analytics");

  const githubOauthCode = searchParams?.get("github_code") || null;
  const githubOauthState = searchParams?.get("github_state") || null;
  const githubInstallationId = searchParams?.get("installation_id") || null;

  const [githubModalOpen, setGithubModalOpen] = useState(
    Boolean(githubOauthCode || githubInstallationId),
  );

  useEffect(() => {
    if (githubOauthCode || githubInstallationId) {
      setGithubModalOpen(true);
    }
  }, [githubOauthCode, githubInstallationId]);

  // Handle 1-click WordPress native authorization callback (?wp_auth=1&site_url=...&user_login=...&password=...)
  const wpCallbackHandledRef = useRef<string | null>(null);
  useEffect(() => {
    if (!projectId || typeof window === "undefined") return;
    const wpAuth = searchParams?.get("wp_auth");
    if (!wpAuth) return;
    if (wpAuth === "cancelled") {
      setActionNotice({ type: "warn", text: "WordPress authorization was cancelled." });
      const clean = new URL(window.location.href);
      clean.searchParams.delete("wp_auth");
      window.history.replaceState(null, "", clean.toString());
      return;
    }
    const wpSiteUrl = searchParams?.get("site_url") || "";
    const wpUser = searchParams?.get("user_login") || "";
    const wpPass = searchParams?.get("password") || "";
    if (!wpSiteUrl || !wpUser || !wpPass) return;

    const sig = `${projectId}:${wpSiteUrl}:${wpUser}`;
    if (wpCallbackHandledRef.current === sig) return;
    wpCallbackHandledRef.current = sig;

    // Immediately scrub credentials from the browser URL bar before verifying
    const clean = new URL(window.location.href);
    clean.searchParams.delete("wp_auth");
    clean.searchParams.delete("site_url");
    clean.searchParams.delete("user_login");
    clean.searchParams.delete("password");
    window.history.replaceState(null, "", clean.toString());

    void api
      .connectWordPress(projectId, {
        siteUrl: wpSiteUrl,
        username: wpUser,
        appPassword: wpPass,
      })
      .then((res) => {
        qc.invalidateQueries({ queryKey: ["wordpress-connection", projectId] });
        setActionNotice({
          type: "success",
          text: `Connected WordPress (${res.siteUrl}) automatically!`,
        });
      })
      .catch((err) => {
        setActionNotice({ type: "error", text: errorMessage(err) });
      });
  }, [projectId, searchParams, qc]);

  const [showGscPicker, setShowGscPicker] = useState(
    () =>
      searchParams?.get("google") === "select" &&
      (searchParams?.get("provider") === "search_console" || searchParams?.get("provider") === "google_suite"),
  );
  const [showGa4Picker, setShowGa4Picker] = useState(
    () =>
      searchParams?.get("google") === "select" &&
      (searchParams?.get("provider") === "analytics" || searchParams?.get("provider") === "google_suite"),
  );
  const [expandedConnector, setExpandedConnector] = useState<string | null>(null);

  // Handle OAuth callback parameters in URL
  const urlNotice = useMemo(() => {
    const googleStatus = searchParams?.get("google");
    const githubStatus = searchParams?.get("github");
    const wpAuth = searchParams?.get("wp_auth");
    const provider = searchParams?.get("provider");
    if (wpAuth === "cancelled") {
      return {
        type: "warn" as const,
        text: "WordPress authorization was cancelled.",
      };
    }
    if (githubStatus === "cancelled") {
      return {
        type: "warn" as const,
        text: "GitHub authorization was cancelled on github.com.",
      };
    }
    if (googleStatus === "select") {
      return {
        type: "warn" as const,
        text:
          provider === "google_suite"
            ? "Google connected! Pick your Search Console site and Google Analytics property below to start syncing."
            : `Google authorization succeeded! Please choose which ${provider === "search_console" ? "Search Console" : "Analytics"} property to read below.`,
      };
    }
    if (googleStatus === "scopes") {
      return {
        type: "warn" as const,
        text: "Google authorized your login, but some requested permissions were not checked on the consent screen.",
      };
    }
    if (googleStatus === "cancelled") {
      return {
        type: "warn" as const,
        text: "Google connection was cancelled on the consent screen.",
      };
    }
    if (googleStatus === "failed") {
      return {
        type: "error" as const,
        text: "Google authorization failed or the verification state expired.",
      };
    }
    return null;
  }, [searchParams]);

  const notice = actionNotice || urlNotice;

  // Authorize Google Provider
  const authorizeGoogle = useMutation({
    mutationFn: (provider: string) => api.googleAuthorizeUrl(projectId!, provider, "/settings?tab=integrations"),
    onSuccess: ({ authorizationUrl }) => {
      window.location.href = authorizationUrl;
    },
    onError: (err) => setActionNotice({ type: "error", text: errorMessage(err) }),
  });

  // Disconnect Google Provider
  const disconnectGoogle = useMutation({
    mutationFn: (provider: string) => api.googleDisconnect(projectId!, provider),
    onSuccess: () => {
      setActionNotice({ type: "success", text: "Disconnected integration successfully." });
      qc.removeQueries({ queryKey: ["ga4-realtime", projectId] });
      qc.invalidateQueries({ queryKey: ["google-connections", projectId] });
      qc.invalidateQueries({ queryKey: ["gsc-summary"] });
      qc.invalidateQueries({ queryKey: ["ga4-summary"] });
      qc.invalidateQueries({ queryKey: ["ga4-report"] });
    },
    onError: (err) => setActionNotice({ type: "error", text: errorMessage(err) }),
  });

  // Manual Sync Google Provider
  const syncGoogle = useMutation({
    mutationFn: async (provider: "search_console" | "analytics") => {
      const result = provider === "search_console" ? await api.gscSync(projectId!) : await api.ga4Sync(projectId!);
      return requireSuccessfulSync(provider === "search_console" ? "Search Console" : "Google Analytics", result);
    },
    onSuccess: async (result, provider) => {
      const source = provider === "search_console" ? "Search Console" : "Google Analytics";
      setActionNotice({
        type: "success",
        text: `${source} sync completed. Google returned ${result.rowsWritten ?? 0} rows. This is the latest data the connected service has made available; Search Console figures can take a few days to appear.`,
      });
    },
    onSettled: async () => {
      await Promise.all([
        ...[
          "executive-summary",
          "google-connections",
          "gsc-dash-series",
          "ga4-dash-series",
          "ga4-report",
          "ga4-realtime",
          "google-overview",
          "google-pages",
          "google-gsc-summary",
          "google-gsc-timeseries",
          "google-gsc-queries",
          "google-gsc-pages",
        ].map((key) => qc.invalidateQueries({ queryKey: [key, projectId] })),
        qc.invalidateQueries({ queryKey: ["gsc-summary"] }),
        qc.invalidateQueries({ queryKey: ["ga4-summary"] }),
        qc.invalidateQueries({ queryKey: ["ga4-report"] }),
      ]);
    },
    onError: (err) => setActionNotice({ type: "error", text: errorMessage(err) }),
  });

  const isGitHubConnected = Boolean(repo.data?.owner && repo.data?.name);

  const openGitHubModal = () => {
    setGithubModalOpen(true);
  };

  const startGitHubConnect = async () => {
    if (!projectId || isStartingGitHubOAuth) return;
    setIsStartingGitHubOAuth(true);
    setActionNotice(null);
    try {
      const authorizeUrl = await getGitHubAuthorizationUrl(projectId);
      window.location.assign(authorizeUrl);
    } catch (err) {
      setIsStartingGitHubOAuth(false);
      setActionNotice({ type: "error", text: errorMessage(err) });
    }
  };

  const handleDisconnectGitHub = async () => {
    try {
      await disconnectRepo.mutateAsync();
      setActionNotice({ type: "success", text: "GitHub repository disconnected from this workspace." });
    } catch (err) {
      setActionNotice({ type: "error", text: errorMessage(err) });
    }
  };

  const isGscConnected = gsc?.status === "CONNECTED";
  const isGscNeedsSelection = gsc?.status === "NEEDS_SELECTION";
  const isGa4Connected = ga4?.status === "CONNECTED";
  const isGa4NeedsSelection = ga4?.status === "NEEDS_SELECTION";
  const totalConnected =
    (isGscConnected ? 1 : 0) +
    (isGa4Connected ? 1 : 0) +
    (Boolean(localSeo.data?.businessName) ? 1 : 0) +
    (isGitHubConnected ? 1 : 0) +
    (wpQuery.data?.connected ? 1 : 0) +
    (shopifyQuery.data?.connected ? 1 : 0) +
    (webflowQuery.data?.connected ? 1 : 0);

  return (
    <div className="space-y-6">
      {notice && (
        <div
          className={`flex items-start justify-between rounded-xl border p-4 text-xs ${notice.type === "success"
              ? "border-success-200 bg-success-50 text-success-800"
              : notice.type === "error"
                ? "border-error-200 bg-error-50 text-error-800"
                : "border-warning-200 bg-warning-50 text-warning-800"
            }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="ml-2 font-bold hover:opacity-75"
          >
            ✕
          </button>
        </div>
      )}

      {/* Integrations Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-brand-950">Integrations</h2>
          <p className="text-xs text-brand-500">Connect search telemetry, GitHub, and CMS platforms</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(!isGscConnected || !isGa4Connected) && !isGscNeedsSelection && !isGa4NeedsSelection && (
            <button
              type="button"
              disabled={authorizeGoogle.isPending || !projectId || googleQuery.isLoading || googleQuery.isError}
              onClick={() => authorizeGoogle.mutate("google_suite")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-signal-400 px-3.5 py-1.5 text-xs font-bold text-signal-ink shadow-xs transition hover:bg-signal-500 disabled:opacity-50 cursor-pointer"
            >
              <span>
                {authorizeGoogle.isPending
                  ? "Opening Google…"
                  : !isGscConnected && !isGa4Connected
                    ? "Connect Google (Search + Analytics)"
                    : "Connect Remaining Google Service"}
              </span>
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-surface-2 px-3 py-1 text-xs font-semibold text-brand-800">
            <span className={cn("h-1.5 w-1.5 rounded-full", totalConnected > 0 ? "bg-success-500" : "bg-brand-400")} />
            <span>{totalConnected} {totalConnected === 1 ? "Service" : "Services"} Connected</span>
          </span>
        </div>
      </div>

      <div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Google Search Console */}
          <section className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs transition hover:border-brand-300">
            <div className="flex items-center justify-between gap-3.5">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <GoogleSearchConsoleLogo />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-brand-950">Google Search Console</h3>
                    {isGscConnected && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-success-500 animate-pulse" />
                        Live SERP Sync{gsc?.lastSyncedAt ? ` · ${relativeTime(gsc.lastSyncedAt)}` : ""}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-brand-500">
                    {isGscConnected && gsc?.selectedResourceName
                      ? gsc.selectedResourceName
                      : "Search queries, clicks, impressions & indexing"}
                  </p>
                </div>
              </div>
              {isGscConnected ? (
                <button
                  type="button"
                  onClick={() => setExpandedConnector(expandedConnector === "gsc" ? null : "gsc")}
                  className="shrink-0 rounded-lg border border-brand-200 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                >
                  {expandedConnector === "gsc" ? "Done" : "Manage"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={(!isGscNeedsSelection && (authorizeGoogle.isPending || !projectId || googleQuery.isLoading || googleQuery.isError))}
                  onClick={() => isGscNeedsSelection ? setShowGscPicker(!showGscPicker) : authorizeGoogle.mutate("search_console")}
                  className="shrink-0 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-700 disabled:opacity-50"
                >
                  {googleQuery.isLoading ? "Checking…" : googleQuery.isError ? "Unavailable" : isGscNeedsSelection ? "Select property" : "Connect"}
                </button>
              )}
            </div>
            {expandedConnector === "gsc" && isGscConnected && (
              <div className="mt-4 space-y-3 border-t border-brand-100 pt-3 text-xs text-brand-600">
                <div className="space-y-1">
                  <p><span className="font-semibold text-brand-800">Account</span> · {accountLabel(gsc)}</p>
                  <p><span className="font-semibold text-brand-800">Property</span> · {gsc?.selectedResourceName || "Not selected"}</p>
                  <p><span className="font-semibold text-brand-800">Last sync</span> · {gsc?.lastSyncedAt ? relativeTime(gsc.lastSyncedAt) : "Not synced yet"}</p>
                </div>
                {projectId && showGscPicker && <PropertyPicker provider="search_console" projectId={projectId} />}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setShowGscPicker(!showGscPicker)} className="rounded-lg border border-brand-200 px-2.5 py-1.5 font-medium text-brand-700 hover:bg-brand-50">{showGscPicker ? "Hide property picker" : "Change property"}</button>
                  <button type="button" disabled={syncGoogle.isPending} onClick={() => syncGoogle.mutate("search_console")} className="rounded-lg border border-brand-200 px-2.5 py-1.5 font-medium text-brand-700 hover:bg-brand-50">{syncGoogle.isPending ? "Syncing…" : "Sync now"}</button>
                  <button type="button" disabled={disconnectGoogle.isPending} onClick={() => disconnectGoogle.mutate("search_console")} className="rounded-lg border border-error-200 px-2.5 py-1.5 font-medium text-error-700 hover:bg-error-50">{disconnectGoogle.isPending ? "Disconnecting…" : "Disconnect"}</button>
                </div>
              </div>
            )}
            {!isGscConnected && isGscNeedsSelection && showGscPicker && projectId && (
              <div className="mt-3 border-t border-brand-100 pt-3"><PropertyPicker provider="search_console" projectId={projectId} /></div>
            )}
          </section>

          {/* Google Analytics */}
          <section className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs transition hover:border-brand-300">
            <div className="flex items-center justify-between gap-3.5">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <GoogleAnalyticsLogo />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-brand-950">Google Analytics</h3>
                    {isGa4Connected && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-success-500 animate-pulse" />
                        Live Telemetry{ga4?.lastSyncedAt ? ` · ${relativeTime(ga4.lastSyncedAt)}` : ""}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-brand-500">
                    {isGa4Connected && ga4?.selectedResourceName
                      ? ga4.selectedResourceName
                      : "Organic traffic, sessions & engagement metrics"}
                  </p>
                </div>
              </div>
              {isGa4Connected ? (
                <button
                  type="button"
                  onClick={() => setExpandedConnector(expandedConnector === "ga4" ? null : "ga4")}
                  className="shrink-0 rounded-lg border border-brand-200 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                >
                  {expandedConnector === "ga4" ? "Done" : "Manage"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={(!isGa4NeedsSelection && (authorizeGoogle.isPending || !projectId || googleQuery.isLoading || googleQuery.isError))}
                  onClick={() => isGa4NeedsSelection ? setShowGa4Picker(!showGa4Picker) : authorizeGoogle.mutate("analytics")}
                  className="shrink-0 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-700 disabled:opacity-50"
                >
                  {googleQuery.isLoading ? "Checking…" : googleQuery.isError ? "Unavailable" : isGa4NeedsSelection ? "Select property" : "Connect"}
                </button>
              )}
            </div>
            {expandedConnector === "ga4" && isGa4Connected && (
              <div className="mt-4 space-y-3 border-t border-brand-100 pt-3 text-xs text-brand-600">
                <div className="space-y-1">
                  <p><span className="font-semibold text-brand-800">Account</span> · {accountLabel(ga4)}</p>
                  <p><span className="font-semibold text-brand-800">Property</span> · {ga4?.selectedResourceName || "Not selected"}</p>
                  <p><span className="font-semibold text-brand-800">Last sync</span> · {ga4?.lastSyncedAt ? relativeTime(ga4.lastSyncedAt) : "Not synced yet"}</p>
                </div>
                {projectId && showGa4Picker && <PropertyPicker provider="analytics" projectId={projectId} />}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setShowGa4Picker(!showGa4Picker)} className="rounded-lg border border-brand-200 px-2.5 py-1.5 font-medium text-brand-700 hover:bg-brand-50">{showGa4Picker ? "Hide property picker" : "Change property"}</button>
                  <button type="button" disabled={syncGoogle.isPending} onClick={() => syncGoogle.mutate("analytics")} className="rounded-lg border border-brand-200 px-2.5 py-1.5 font-medium text-brand-700 hover:bg-brand-50">{syncGoogle.isPending ? "Syncing…" : "Sync now"}</button>
                  <button type="button" disabled={disconnectGoogle.isPending} onClick={() => disconnectGoogle.mutate("analytics")} className="rounded-lg border border-error-200 px-2.5 py-1.5 font-medium text-error-700 hover:bg-error-50">{disconnectGoogle.isPending ? "Disconnecting…" : "Disconnect"}</button>
                </div>
              </div>
            )}
            {!isGa4Connected && isGa4NeedsSelection && showGa4Picker && projectId && (
              <div className="mt-3 border-t border-brand-100 pt-3"><PropertyPicker provider="analytics" projectId={projectId} /></div>
            )}
          </section>

          {/* Google Places */}
          <section className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs transition hover:border-brand-300">
            <div className="flex items-center justify-between gap-3.5">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <GooglePlacesLogo />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-brand-950">Google Places</h3>
                    {Boolean(localSeo.data?.businessName) && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
                        Connected
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-brand-500">
                    {localSeo.data?.businessName
                      ? `${localSeo.data.businessName}${localSeo.data.reviewCount ? ` · ${localSeo.data.rating.toFixed(1)} ★ (${localSeo.data.reviewCount})` : ""}`
                      : "Google Business Profile, reviews & local pack"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={localSeo.isLoading || localSeo.isError}
                onClick={() => { window.location.href = "/local-seo"; }}
                className="shrink-0 rounded-lg border border-brand-200 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
              >
                {localSeo.isLoading ? "Checking…" : localSeo.isError ? "Unavailable" : localSeo.data?.businessName ? "Manage" : "Set up"}
              </button>
            </div>
          </section>

          {/* GitHub */}
          <section className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs transition hover:border-brand-300">
            <div className="flex items-center justify-between gap-3.5">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <GitHubLogo />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-brand-950">GitHub</h3>
                    {isGitHubConnected && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
                        Safe PR Staging
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-brand-500">
                    {isGitHubConnected
                      ? `${repo.data?.owner}/${repo.data?.name} · Isolated Branching`
                      : "Automated Pull Requests for code & template fixes"}
                  </p>
                </div>
              </div>
              {isGitHubConnected ? (
                <button
                  type="button"
                  onClick={() => setExpandedConnector(expandedConnector === "github" ? null : "github")}
                  className="shrink-0 rounded-lg border border-brand-200 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                >
                  {expandedConnector === "github" ? "Done" : "Manage"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={repo.isLoading || repo.isError || isStartingGitHubOAuth}
                  onClick={startGitHubConnect}
                  className="shrink-0 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-700"
                >
                  {repo.isLoading ? "Checking…" : repo.isError ? "Unavailable" : isStartingGitHubOAuth ? "Opening GitHub…" : "Connect"}
                </button>
              )}
            </div>
            {expandedConnector === "github" && isGitHubConnected && (
              <div className="mt-4 space-y-3 border-t border-brand-100 pt-3 text-xs text-brand-600">
                <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-brand-800">Target Repository</span>
                    <span className="font-mono text-[11px] font-medium text-brand-900 bg-surface-1 px-2 py-0.5 rounded border border-brand-200">{repo.data?.owner}/{repo.data?.name}</span>
                  </div>
                  <div className="flex items-start gap-2 text-[11px] text-brand-600 pt-1 border-t border-brand-100">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-600" />
                    <span><strong>Branch Isolation Guarantee:</strong> Reigel never writes directly to <code className="font-mono text-brand-900">main</code> or <code className="font-mono text-brand-900">production</code>. All automated fixes are staged to isolated branches (<code className="font-mono text-brand-900">reigel/seo-fixes-...</code>) and submitted via GitHub Pull Requests requiring review.</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={openGitHubModal} className="rounded-lg border border-brand-200 px-2.5 py-1.5 font-medium text-brand-700 hover:bg-brand-50">Change repository</button>
                  <button type="button" disabled={disconnectRepo.isPending} onClick={handleDisconnectGitHub} className="rounded-lg border border-error-200 px-2.5 py-1.5 font-medium text-error-700 hover:bg-error-50 disabled:opacity-50">{disconnectRepo.isPending ? "Disconnecting…" : "Disconnect"}</button>
                </div>
              </div>
            )}
          </section>

          {/* WordPress CMS */}
          <section className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs transition hover:border-brand-300">
            <div className="flex items-center justify-between gap-3.5">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <WordPressLogo />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-brand-950">WordPress CMS</h3>
                    {wpQuery.data?.connected && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
                        Connected
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-brand-500">
                    {wpQuery.data?.connected
                      ? `${wpQuery.data.siteUrl} · ${wpQuery.data.username} (${(wpQuery.data.seoPlugin || "core").toUpperCase()})`
                      : "Stage SEO revisions via Application Password"}
                  </p>
                </div>
              </div>
              {wpQuery.data?.connected ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button type="button" onClick={() => setCmsModalPlatform("wordpress")} className="rounded-lg border border-brand-200 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50">
                    Change
                  </button>
                  <button type="button" disabled={disconnectWp.isPending} onClick={() => disconnectWp.mutate()} className="rounded-lg border border-error-200 px-2.5 py-1.5 text-xs font-semibold text-error-700 hover:bg-error-50">
                    {disconnectWp.isPending ? "Disconnecting…" : "Disconnect"}
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setCmsModalPlatform("wordpress")} className="shrink-0 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-700">
                  Connect
                </button>
              )}
            </div>
          </section>

          {/* Shopify */}
          <section className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs transition hover:border-brand-300">
            <div className="flex items-center justify-between gap-3.5">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <ShopifyLogo />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-brand-950">Shopify</h3>
                    {shopifyQuery.data?.connected && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
                        Connected
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-brand-500">
                    {shopifyQuery.data?.connected
                      ? `${shopifyQuery.data.shopDomain || ""}${shopifyQuery.data.shopName ? ` · ${shopifyQuery.data.shopName}` : ""}`
                      : "Update page, product & article SEO via Admin API"}
                  </p>
                </div>
              </div>
              {shopifyQuery.data?.connected ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button type="button" onClick={() => setCmsModalPlatform("shopify")} className="rounded-lg border border-brand-200 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50">
                    Change
                  </button>
                  <button type="button" disabled={disconnectShopify.isPending} onClick={() => disconnectShopify.mutate()} className="rounded-lg border border-error-200 px-2.5 py-1.5 text-xs font-semibold text-error-700 hover:bg-error-50">
                    {disconnectShopify.isPending ? "Disconnecting…" : "Disconnect"}
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setCmsModalPlatform("shopify")} className="shrink-0 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-700">
                  Connect
                </button>
              )}
            </div>
          </section>

          {/* Webflow */}
          <section className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs transition hover:border-brand-300">
            <div className="flex items-center justify-between gap-3.5">
              <div className="flex min-w-0 flex-1 items-center gap-3.5">
                <WebflowLogo />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-brand-950">Webflow</h3>
                    {webflowQuery.data?.connected && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
                        Connected
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-brand-500">
                    {webflowQuery.data?.connected
                      ? `${webflowQuery.data.siteName || webflowQuery.data.siteId}${webflowQuery.data.siteUrl ? ` · ${webflowQuery.data.siteUrl}` : ""}`
                      : "Update page SEO & Open Graph via Webflow v2 API"}
                  </p>
                </div>
              </div>
              {webflowQuery.data?.connected ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button type="button" onClick={() => setCmsModalPlatform("webflow")} className="rounded-lg border border-brand-200 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50">
                    Change
                  </button>
                  <button type="button" disabled={disconnectWebflow.isPending} onClick={() => disconnectWebflow.mutate()} className="rounded-lg border border-error-200 px-2.5 py-1.5 text-xs font-semibold text-error-700 hover:bg-error-50">
                    {disconnectWebflow.isPending ? "Disconnecting…" : "Disconnect"}
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setCmsModalPlatform("webflow")} className="shrink-0 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-700">
                  Connect
                </button>
              )}
            </div>
          </section>
        </div>
      </div>

      {cmsModalPlatform && projectId && (
        <WordPressConnectModal
          projectId={projectId}
          initialPlatform={cmsModalPlatform}
          existingSiteUrl={wpQuery.data?.siteUrl}
          existingUsername={wpQuery.data?.username}
          defaultSiteUrl={
            cmsModalPlatform === "shopify"
              ? shopifyQuery.data?.shopDomain
              : cmsModalPlatform === "webflow"
                ? webflowQuery.data?.siteUrl
                : wpQuery.data?.siteUrl
          }
          onClose={() => setCmsModalPlatform(null)}
          onConnected={(info) => {
            setCmsModalPlatform(null);
            qc.invalidateQueries({ queryKey: ["wordpress-connection", projectId] });
            qc.invalidateQueries({ queryKey: ["shopify-connection", projectId] });
            qc.invalidateQueries({ queryKey: ["webflow-connection", projectId] });
            setActionNotice({
              type: "success",
              text: `${(info.platform || cmsModalPlatform).toUpperCase()} connected (${info.siteUrl}).`,
            });
          }}
        />
      )}

      {/* Unified Google -> GitHub -> Select Project -> Share with Coding Agent Modal */}
      {githubModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Connect GitHub Project to Reigel Coding Agent"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGithubModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-black/75 p-3 sm:p-4 backdrop-blur-xs"
        >
          <GitHubAgentConnectWorkflow
            projectId={projectId}
            projectDomain={currentDomain}
            userEmail={user?.email}
            existingRepo={repo.data ?? null}
            mode="modal"
            oauthCode={githubOauthCode}
            oauthState={githubOauthState}
            installationId={githubInstallationId}
            onCancel={() => setGithubModalOpen(false)}
            onConnected={(connected) => {
              setGithubModalOpen(false);
              qc.invalidateQueries({ queryKey: ["repository", projectId] });
              qc.invalidateQueries({ queryKey: ["automation-repo", projectId] });
              setActionNotice({
                type: "success",
                text: `GitHub repository ${connected.owner}/${connected.name} (${connected.defaultBranch}) authenticated via github.com and connected to Reigel Coding Agent.`,
              });
            }}
          />
        </div>
      )}
    </div>
  );
}

/* =========================================================================
   1b. AUTONOMOUS CRAWL REGRESSIONS & WEBHOOKS VIEW
   ========================================================================= */

interface WebhookEventsConfig {
  healthDrop: boolean;
  regressionDetected: boolean;
  crawlCompleted: boolean;
  fixRolledBack: boolean;
  monthlyReportLocked: boolean;
}

interface WebhookEndpointsConfig {
  slackUrl: string;
  discordUrl: string;
  restUrl: string;
  secretToken: string;
  events: WebhookEventsConfig;
}

interface CadenceConfig {
  frequency: "off" | "daily" | "weekly" | "biweekly" | "monthly";
  pipelineMode: "CRAWL_ONLY" | "FULL_PIPELINE";
  maxDepth: number;
  maxConcurrency: number;
  useSitemap: boolean;
}

const DEFAULT_WEBHOOK_CONFIG: WebhookEndpointsConfig = {
  slackUrl: "",
  discordUrl: "",
  restUrl: "",
  secretToken: "",
  events: {
    healthDrop: true,
    regressionDetected: true,
    crawlCompleted: false,
    fixRolledBack: true,
    monthlyReportLocked: false,
  },
};

const DEFAULT_CADENCE_CONFIG: CadenceConfig = {
  frequency: "weekly",
  pipelineMode: "CRAWL_ONLY",
  maxDepth: 500,
  maxConcurrency: 3,
  useSitemap: true,
};

function AutomationWebhooksView() {
  const router = useRouter();
  const qc = useQueryClient();
  const { projectId, projects } = useWorkspace();
  const currentProject = projects.find((p) => p.id === projectId) ?? projects[0];
  const currentDomain = currentProject?.name;

  const latestCrawlQuery = useLatestCrawl(currentDomain);
  const crawlHistoryQuery = useCrawlHistory(currentDomain, 10);
  const startCrawlMutation = useStartCrawl();

  const automationSettingsQuery = useQuery({
    queryKey: ["automation-settings", projectId],
    queryFn: () => api.automationSettings.get(projectId!),
    enabled: Boolean(projectId),
    retry: false,
  });

  const [notice, setNotice] = useState<{ text: string; type: "success" | "error" | "info" } | null>(null);
  const [isCrawling, setIsCrawling] = useState(false);

  const serverSettings = automationSettingsQuery.data;
  const serverCadence: CadenceConfig = serverSettings
    ? {
      frequency: serverSettings.crawlFrequency.toLowerCase() as CadenceConfig["frequency"],
      pipelineMode: serverSettings.pipelineMode,
      maxDepth: serverSettings.maxDepth,
      maxConcurrency: serverSettings.maxConcurrency,
      useSitemap: serverSettings.useSitemap,
    }
    : DEFAULT_CADENCE_CONFIG;

  const [cadenceDraft, setCadenceDraft] = useState<{ projectId: string; value: CadenceConfig } | null>(null);
  const cadence =
    cadenceDraft && cadenceDraft.projectId === (projectId ?? "") ? cadenceDraft.value : serverCadence;
  const setCadence = (next: CadenceConfig) =>
    setCadenceDraft({ projectId: projectId ?? "", value: next });

  const [autoStageDraft, setAutoStageDraft] = useState<{ projectId: string; value: boolean } | null>(null);
  const autoStage =
    autoStageDraft && autoStageDraft.projectId === (projectId ?? "")
      ? autoStageDraft.value
      : (serverSettings?.autoStageLowRisk ?? false);

  // Real persisted webhook config & delivery logs from Postgres
  const webhooksQuery = useQuery({
    queryKey: ["project-webhooks", projectId],
    queryFn: () => api.webhooks.get(projectId!),
    enabled: Boolean(projectId),
    retry: false,
  });

  const serverWebhooks = webhooksQuery.data;
  const [webhooksDraft, setWebhooksDraft] = useState<{
    projectId: string;
    value: WebhookEndpointsConfig;
  } | null>(null);

  const webhooks: WebhookEndpointsConfig =
    webhooksDraft && webhooksDraft.projectId === (projectId ?? "")
      ? webhooksDraft.value
      : serverWebhooks
        ? {
          slackUrl: serverWebhooks.slackUrl,
          discordUrl: serverWebhooks.discordUrl,
          restUrl: serverWebhooks.restUrl,
          secretToken: "",
          events: {
            healthDrop: serverWebhooks.events.healthDrop,
            regressionDetected: serverWebhooks.events.regressionDetected,
            crawlCompleted: serverWebhooks.events.crawlCompleted,
            fixRolledBack: serverWebhooks.events.fixRolledBack,
            monthlyReportLocked: serverWebhooks.events.monthlyReportLocked,
          },
        }
        : DEFAULT_WEBHOOK_CONFIG;

  const setWebhooks = (next: WebhookEndpointsConfig) =>
    setWebhooksDraft({ projectId: projectId ?? "", value: next });

  const deliveryLogs = serverWebhooks?.logs ?? [];

  // Live test dispatch state (real backend HTTP POST)
  const [simChannel, setSimChannel] = useState<"slack" | "discord" | "rest">("slack");
  const [isSimulating, setIsSimulating] = useState(false);
  const [simResult, setSimResult] = useState<{
    channel: string;
    status: string;
    statusCode: number | null;
    latencyMs: number;
    error: string | null;
    payload: Record<string, unknown>;
  } | null>(null);
  const [showPayloadModal, setShowPayloadModal] = useState(false);

  // Real crawl comparison calculations
  const latestCrawl = latestCrawlQuery.data;
  const history = crawlHistoryQuery.data ?? [];
  const previousCrawl = history.length > 1 ? history[history.length - 2] : null;

  const currentHealth = latestCrawl?.healthScore ?? null;
  const previousHealth = previousCrawl?.performance?.performanceScore ?? null;
  const healthDelta = currentHealth !== null && previousHealth !== null ? currentHealth - previousHealth : null;

  const currentIssues = latestCrawl?.issuesFound ?? null;
  const previousIssues = previousCrawl?.issuesFound ?? null;
  const issuesDelta = currentIssues !== null && previousIssues !== null ? currentIssues - previousIssues : null;

  const isCrawlRunning = latestCrawl?.status === "RUNNING" || latestCrawl?.status === "PENDING" || isCrawling;

  // Active webhook channels count
  const activeWebhookChannelsCount = [webhooks.slackUrl, webhooks.discordUrl, webhooks.restUrl].filter(
    (url) => url.trim().length > 0
  ).length;

  const saveCadenceMutation = useMutation({
    mutationFn: () =>
      api.automationSettings.update(projectId!, {
        crawlFrequency: cadence.frequency.toUpperCase() as
          | "OFF"
          | "DAILY"
          | "WEEKLY"
          | "BIWEEKLY"
          | "MONTHLY",
        pipelineMode: cadence.pipelineMode,
        maxDepth: cadence.maxDepth,
        maxConcurrency: cadence.maxConcurrency,
        useSitemap: cadence.useSitemap,
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["automation-settings", projectId], updated);
      setCadenceDraft(null);
      setNotice({
        type: "success",
        text: `Saved to backend scheduler (${updated.crawlFrequency} · ${updated.pipelineMode === "FULL_PIPELINE" ? "Full 5-Stage Pipeline" : "Website Crawl"}).`,
      });
    },
    onError: (err) => {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to save cadence settings.",
      });
    },
  });

  const runNowMutation = useMutation({
    mutationFn: () => api.automationSettings.runNow(projectId!),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["automation-settings", projectId] });
      void qc.invalidateQueries({ queryKey: ["latest-crawl", currentDomain] });
      void qc.invalidateQueries({ queryKey: ["workspace-pipeline", projectId] });
      setNotice({ type: "success", text: res.message });
    },
    onError: (err) => {
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to dispatch scheduled workload.",
      });
    },
  });

  // Save Cadence to Postgres
  const handleSaveCadence = () => {
    if (!projectId) return;
    saveCadenceMutation.mutate();
  };

  const saveWebhooksMutation = useMutation({
    mutationFn: () =>
      api.webhooks.save(projectId!, {
        slackUrl: webhooks.slackUrl.trim() || null,
        discordUrl: webhooks.discordUrl.trim() || null,
        restUrl: webhooks.restUrl.trim() || null,
        ...(webhooks.secretToken.trim() ? { secretToken: webhooks.secretToken.trim() } : {}),
        events: webhooks.events,
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["project-webhooks", projectId], updated);
      setWebhooksDraft(null);
      setNotice({
        type: "success",
        text: "Webhook alert endpoints and event subscriptions saved to Postgres (SSRF-validated).",
      });
    },
    onError: (err) => {
      setNotice({ type: "error", text: errorMessage(err) });
    },
  });

  // Save Webhooks to Postgres
  const handleSaveWebhooks = () => {
    if (!projectId) return;
    saveWebhooksMutation.mutate();
  };

  // Toggle Auto-Stage (persisted in Postgres)
  const handleToggleAutoStage = async (enabled: boolean) => {
    if (!projectId) return;
    setAutoStageDraft({ projectId, value: enabled });
    try {
      const updated = await api.automationSettings.update(projectId, { autoStageLowRisk: enabled });
      qc.setQueryData(["automation-settings", projectId], updated);
      setAutoStageDraft(null);
      setNotice({
        type: "success",
        text: enabled
          ? "Auto-staging enabled & saved to server: Critical regressions will automatically queue in Fix Engine."
          : "Auto-staging disabled & saved to server: Regressions will require manual approval.",
      });
    } catch (err) {
      setAutoStageDraft(null);
      setNotice({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to persist auto-staging preference.",
      });
    }
  };

  // Trigger Ad-hoc Crawl
  const handleTriggerCrawl = async () => {
    if (!currentDomain) {
      setNotice({ type: "error", text: "No active domain found for this workspace project." });
      return;
    }
    try {
      setIsCrawling(true);
      setNotice({ type: "info", text: `Dispatching continuous crawler for ${currentDomain}…` });
      await startCrawlMutation.mutateAsync({
        domain: currentDomain,
        maxDepth: cadence.maxDepth,
        maxConcurrency: cadence.maxConcurrency,
        useSitemap: cadence.useSitemap,
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["latest-crawl", currentDomain] }),
        qc.invalidateQueries({ queryKey: ["crawl-history", currentDomain] }),
      ]);
      setNotice({ type: "success", text: "Autonomous crawl dispatched! Workers are analyzing pages." });
    } catch (err) {
      setNotice({ type: "error", text: errorMessage(err) });
    } finally {
      setIsCrawling(false);
    }
  };

  // Stage Regressions into Fix Engine
  const handleStageRegressions = () => {
    if (!projectId) return;
    const count = issuesDelta && issuesDelta > 0 ? issuesDelta : (currentIssues ?? 0);
    if (count === 0) {
      setNotice({ type: "info", text: "Zero regressions detected — crawl health is optimal." });
      return;
    }

    try {
      stagingEngine.stage(projectId, {
        title: `Remediate ${count} Crawl Regressions on ${currentDomain || "Active Domain"}`,
        category: "Technical SEO",
        source: "TECHNICAL_AUDIT",
        priority: "HIGH",
        impact: "Halts search engine de-indexing and restores lost domain crawl equity.",
        effortHours: 1.5,
        deliverable: "Automated redirect mappings and canonical alignment recipe",
        evidence: `Surveillance flagged ${count} newly introduced issues in latest crawl cycle.`,
        affectedUrl: currentDomain ? `https://${currentDomain}` : undefined,
      });
      setNotice({
        type: "success",
        text: `Successfully staged regression remediation batch in Fix Engine! View in Fix Engine tab.`,
      });
    } catch (err) {
      setNotice({ type: "error", text: errorMessage(err) });
    }
  };

  // Send REAL SSRF-safe Test Webhook via backend
  const handleSendTestWebhook = async () => {
    if (!projectId) return;
    setIsSimulating(true);
    setNotice(null);
    try {
      const channelUpper = simChannel.toUpperCase() as "SLACK" | "DISCORD" | "REST";
      const log = await api.webhooks.test(projectId, channelUpper);
      setSimResult({
        channel: log.channel,
        status: log.status,
        statusCode: log.statusCode,
        latencyMs: log.latencyMs,
        error: log.error,
        payload: log.payload,
      });
      void qc.invalidateQueries({ queryKey: ["project-webhooks", projectId] });
      setNotice({
        type: log.status === "SUCCESS" ? "success" : "error",
        text:
          log.status === "SUCCESS"
            ? `Real webhook delivered to ${log.channel} (${log.targetHost}) — ${log.statusCode ? `HTTP ${log.statusCode}` : "OK"} (${log.latencyMs}ms).`
            : `Webhook delivery to ${log.channel} failed: ${log.error || (log.statusCode ? `HTTP ${log.statusCode}` : "Network error")}`,
      });
    } catch (err) {
      setNotice({ type: "error", text: errorMessage(err) });
    } finally {
      setIsSimulating(false);
    }
  };

  const handleClearLogs = async () => {
    if (!projectId) return;
    try {
      await api.webhooks.clearLogs(projectId);
      void qc.invalidateQueries({ queryKey: ["project-webhooks", projectId] });
      setSimResult(null);
    } catch (err) {
      setNotice({ type: "error", text: errorMessage(err) });
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner / Notification */}
      {notice && (
        <div
          className={cn(
            "flex items-center justify-between rounded-xl p-3.5 text-xs font-medium border shadow-2xs transition-all",
            notice.type === "success" && "border-success-200 bg-success-50 text-success-700",
            notice.type === "error" && "border-error-200 bg-error-50 text-error-700",
            notice.type === "info" && "border-brand-200 bg-surface-2 text-brand-800"
          )}
        >
          <div className="flex items-center gap-2">
            {notice.type === "success" && <CheckCircle2 size={16} className="text-success-600 shrink-0" />}
            {notice.type === "error" && <AlertCircle size={16} className="text-error-600 shrink-0" />}
            {notice.type === "info" && <Radio size={16} className="text-signal-500 animate-pulse shrink-0" />}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-bold underline opacity-80 hover:opacity-100 cursor-pointer ml-3"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-brand-950">Autonomous Surveillance &amp; Webhook Engine</h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-surface-2 px-2.5 py-0.5 text-[10px] font-bold font-mono text-brand-900">
              <span className="h-1.5 w-1.5 rounded-full bg-signal-500 animate-pulse" />
              Surveillance Engine
            </span>
          </div>
          <p className="text-xs text-brand-500">
            Automated crawl regression detection, auto-staging into Fix Engine, and instant webhook dispatches for Slack, Discord, and REST APIs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-1 px-3 py-1.5 text-xs font-semibold text-brand-700 shadow-2xs">
            <Globe size={13} className="text-brand-400" />
            <span className="font-mono text-brand-950">{currentDomain || "Workspace Active"}</span>
          </span>
          <button
            type="button"
            onClick={handleTriggerCrawl}
            disabled={isCrawlRunning || !currentDomain}
            className="inline-flex items-center gap-1.5 rounded-xl border border-signal-400 bg-signal-400/10 hover:bg-signal-400/20 px-3 py-1.5 text-xs font-bold text-brand-950 shadow-2xs transition cursor-pointer disabled:opacity-50"
          >
            <Play size={13} className={cn("text-signal-500", isCrawlRunning && "animate-spin")} />
            <span>{isCrawlRunning ? "Crawling…" : "Run Surveillance Crawl"}</span>
          </button>
        </div>
      </div>

      {/* SECTION 1: CRAWL REGRESSION DETECTOR */}
      <div className="rounded-2xl border border-brand-200/80 bg-surface-1 p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 border border-brand-200 text-brand-950 shadow-2xs">
              <Radar className="h-4.5 w-4.5 text-signal-500" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-brand-950">Autonomous Crawl Regression Detector</h3>
              <p className="text-xs text-brand-500">
                Detects newly introduced 404s, dropped canonicals, and latency dips between sequential crawl cycles.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleStageRegressions}
              disabled={!latestCrawl || latestCrawl.issuesFound === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 hover:bg-surface-3 px-3 py-1.5 text-xs font-bold text-brand-800 shadow-2xs transition cursor-pointer disabled:opacity-40"
            >
              <Zap size={13} className="text-signal-500" />
              <span>Stage Detected Regressions</span>
            </button>
          </div>
        </div>

        {/* Telemetry Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
          {/* Health Score */}
          <div className="rounded-xl border border-brand-200/70 bg-surface-2 p-3">
            <div className="flex items-center justify-between text-xs text-brand-500">
              <span>Health Score</span>
              {healthDelta !== null && (
                <span
                  className={cn(
                    "text-[10px] font-bold font-mono px-1.5 py-0.2 rounded-md",
                    healthDelta >= 0 ? "bg-success-50 text-success-700" : "bg-error-50 text-error-700"
                  )}
                >
                  {healthDelta >= 0 ? `+${healthDelta}` : healthDelta}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-xl font-bold font-mono text-brand-950">
                {currentHealth !== null ? currentHealth : "Pending"}
              </span>
              <span className="text-xs text-brand-400">/ 100</span>
            </div>
            <p className="mt-1 text-[11px] text-brand-400">
              {previousHealth !== null ? `Baseline: ${previousHealth}` : "First crawl baseline"}
            </p>
          </div>

          {/* Issues Found */}
          <div className="rounded-xl border border-brand-200/70 bg-surface-2 p-3">
            <div className="flex items-center justify-between text-xs text-brand-500">
              <span>Total Issues</span>
              {issuesDelta !== null && (
                <span
                  className={cn(
                    "text-[10px] font-bold font-mono px-1.5 py-0.2 rounded-md",
                    issuesDelta > 0 ? "bg-error-50 text-error-700" : "bg-success-50 text-success-700"
                  )}
                >
                  {issuesDelta > 0 ? `+${issuesDelta} new` : `${issuesDelta} resolved`}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-xl font-bold font-mono text-brand-950">
                {currentIssues !== null ? currentIssues : "—"}
              </span>
              <span className="text-xs text-brand-400">findings</span>
            </div>
            <p className="mt-1 text-[11px] text-brand-400">
              {previousIssues !== null ? `Previous: ${previousIssues}` : "Current snapshot"}
            </p>
          </div>

          {/* Regressions Count */}
          <div className="rounded-xl border border-brand-200/70 bg-surface-2 p-3">
            <div className="text-xs text-brand-500">Active Regressions</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span
                className={cn(
                  "text-xl font-bold font-mono",
                  issuesDelta && issuesDelta > 0 ? "text-error-600" : "text-brand-950"
                )}
              >
                {issuesDelta && issuesDelta > 0 ? issuesDelta : 0}
              </span>
              <span className="text-xs text-brand-400">critical</span>
            </div>
            <p className="mt-1 text-[11px] text-brand-400">
              {issuesDelta && issuesDelta > 0 ? "Requires remediation" : "No newly introduced bugs"}
            </p>
          </div>

          {/* Pages Monitored */}
          <div className="rounded-xl border border-brand-200/70 bg-surface-2 p-3">
            <div className="text-xs text-brand-500">Pages Crawled</div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <span className="text-xl font-bold font-mono text-brand-950">
                {latestCrawl?.pagesCrawled ?? 0}
              </span>
              <span className="text-xs text-brand-400">URLs</span>
            </div>
            <p className="mt-1 text-[11px] text-brand-400">
              {latestCrawl?.finishedAt
                ? `Finished ${new Date(latestCrawl.finishedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                : "Awaiting crawl"}
            </p>
          </div>
        </div>

        {/* Auto-staging switch */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-200/60 bg-surface-2 p-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-1 border border-brand-200">
              <GitPullRequest className="h-4 w-4 text-brand-600" />
            </div>
            <div>
              <p className="text-xs font-bold text-brand-950">Auto-Stage Critical Regressions into Fix Engine</p>
              <p className="text-[11px] text-brand-500">
                When new 404s, broken canonicals, or meta errors are detected, immediately stage them as remediations without waiting for manual audit review.
              </p>
            </div>
          </div>

          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={autoStage}
              onChange={(e) => handleToggleAutoStage(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-brand-200 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-surface-1 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-surface-1 after:border-brand-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-signal-500" />
          </label>
        </div>
      </div>

      {/* SECTION 2: AUTONOMOUS CRAWL CADENCE SCHEDULER */}
      <div className="rounded-2xl border border-brand-200/80 bg-surface-1 p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 border border-brand-200 text-brand-950 shadow-2xs">
              <Clock className="h-4.5 w-4.5 text-signal-500" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-brand-950">Autonomous Crawl Cadence Scheduler</h3>
              <p className="text-xs text-brand-500">
                Configure background audit schedules, crawl depth, concurrency limits, and sitemap exploration rules.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!projectId || runNowMutation.isPending}
              onClick={() => runNowMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 hover:bg-surface-3 px-3 py-1.5 text-xs font-semibold text-brand-900 transition cursor-pointer disabled:opacity-50"
            >
              <Play size={12} className="text-signal-500" />
              <span>{runNowMutation.isPending ? "Dispatching…" : "Run Scheduled Job Now"}</span>
            </button>
            <button
              type="button"
              disabled={!projectId || saveCadenceMutation.isPending}
              onClick={handleSaveCadence}
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-950 hover:bg-brand-900 px-3.5 py-1.5 text-xs font-bold text-surface-1 shadow-2xs transition cursor-pointer disabled:opacity-50"
            >
              <Check size={13} className="text-success-400" />
              <span>{saveCadenceMutation.isPending ? "Saving…" : "Save Cadence Settings"}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {/* Cadence Frequency */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-brand-900">Surveillance Cadence (Server Cron)</label>
            <select
              value={cadence.frequency}
              onChange={(e) => setCadence({ ...cadence, frequency: e.target.value as CadenceConfig["frequency"] })}
              className="w-full rounded-xl border border-brand-200 bg-surface-2 px-3 py-2 text-xs font-medium text-brand-900 focus:outline-hidden focus:ring-2 focus:ring-signal-400 cursor-pointer"
            >
              <option value="off">Manual Only (Scheduled runs paused)</option>
              <option value="daily">Daily (00:00 UTC)</option>
              <option value="weekly">Weekly (Every Monday at 01:00 UTC) — Recommended</option>
              <option value="biweekly">Bi-weekly (1st &amp; 15th of each month at 02:00 UTC)</option>
              <option value="monthly">Monthly (1st of each month at 02:00 UTC)</option>
            </select>
            <p className="text-[11px] text-brand-500">
              Next scheduled run:{" "}
              <span className="font-mono font-semibold text-brand-800">
                {serverSettings?.nextScheduledRunAt
                  ? new Date(serverSettings.nextScheduledRunAt).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })
                  : cadence.frequency === "off"
                    ? "Paused (manual runs only)"
                    : "Save to compute schedule"}
              </span>
              {serverSettings?.lastScheduledStatus && (
                <span className="ml-2 text-brand-400">
                  · Last: {serverSettings.lastScheduledStatus}
                </span>
              )}
            </p>
          </div>

          {/* Scheduled Workload Mode */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-brand-900">Scheduled Workload Scope</label>
            <select
              value={cadence.pipelineMode}
              onChange={(e) =>
                setCadence({
                  ...cadence,
                  pipelineMode: e.target.value as CadenceConfig["pipelineMode"],
                })
              }
              className="w-full rounded-xl border border-brand-200 bg-surface-2 px-3 py-2 text-xs font-medium text-brand-900 focus:outline-hidden focus:ring-2 focus:ring-signal-400 cursor-pointer"
            >
              <option value="CRAWL_ONLY">Website Technical Audit + Fix Engine Sync</option>
              <option value="FULL_PIPELINE">Full 5-Stage Pipeline (Audit + Rivals + AI Visibility + Backlinks + Fix Engine)</option>
            </select>
            <p className="text-[11px] text-brand-400">
              Persisted to Postgres — runs automatically on server schedule without keeping your browser open.
            </p>
          </div>

          {/* Max Crawl Depth */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-brand-900">Max Crawl Page Depth Limit</label>
            <select
              value={cadence.maxDepth}
              onChange={(e) => setCadence({ ...cadence, maxDepth: Number(e.target.value) })}
              className="w-full rounded-xl border border-brand-200 bg-surface-2 px-3 py-2 text-xs font-medium text-brand-900 focus:outline-hidden focus:ring-2 focus:ring-signal-400 cursor-pointer"
            >
              <option value={100}>100 Pages (Quick Smoke Audit)</option>
              <option value={500}>500 Pages (Standard Coverage)</option>
              <option value={2500}>2,500 Pages (Deep Audit)</option>
              <option value={10000}>10,000 Pages (Full Enterprise Domain Sweep)</option>
            </select>
            <p className="text-[11px] text-brand-400">
              Controls maximum URLs queued per run to maintain server performance.
            </p>
          </div>

          {/* Worker Concurrency */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-brand-900">Crawler Concurrency</label>
            <select
              value={cadence.maxConcurrency}
              onChange={(e) => setCadence({ ...cadence, maxConcurrency: Number(e.target.value) })}
              className="w-full rounded-xl border border-brand-200 bg-surface-2 px-3 py-2 text-xs font-medium text-brand-900 focus:outline-hidden focus:ring-2 focus:ring-signal-400 cursor-pointer"
            >
              <option value={1}>1 Worker (Gentle / Minimal Host Impact)</option>
              <option value={3}>3 Workers (Balanced / Recommended)</option>
              <option value={5}>5 Workers (High Speed / Production Grade)</option>
            </select>
            <p className="text-[11px] text-brand-400">
              Parallel HTTP threads fetching and parsing DOM nodes.
            </p>
          </div>

          {/* Sitemap Priority */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-brand-900">Sitemap Discovery</label>
            <div className="flex items-center gap-2 rounded-xl border border-brand-200 bg-surface-2 px-3 py-2">
              <input
                id="sitemap-toggle"
                type="checkbox"
                checked={cadence.useSitemap}
                onChange={(e) => setCadence({ ...cadence, useSitemap: e.target.checked })}
                className="h-4 w-4 rounded-md border-brand-300 text-signal-500 focus:ring-signal-400 cursor-pointer"
              />
              <label htmlFor="sitemap-toggle" className="text-xs font-medium text-brand-800 cursor-pointer">
                Prioritize XML sitemap before anchor traversal
              </label>
            </div>
            <p className="text-[11px] text-brand-400">
              Extracts URLs from /sitemap.xml and sitemap indexes first.
            </p>
          </div>
        </div>

        {serverSettings && serverSettings.recentRuns.length > 0 && (
          <div className="border-t border-brand-200/70 pt-3 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-brand-500">
              Recent Crawls &amp; Scheduled Pipeline Runs
            </p>
            <div className="divide-y divide-brand-200/60 rounded-xl border border-brand-200/70 bg-surface-2/50">
              {serverSettings.recentRuns.slice(0, 5).map((run) => (
                <div key={run.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="rounded bg-surface-1 border border-brand-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-brand-700">
                      {run.kind}
                    </span>
                    <span className="truncate text-brand-900 font-medium">{run.summary}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[10.5px] text-brand-500 shrink-0">
                    <span>{run.status}</span>
                    <span>·</span>
                    <span>{new Date(run.startedAt).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* SECTION 3: REAL-TIME WEBHOOK ALERT DISPATCHER */}
      <div className="rounded-2xl border border-brand-200/80 bg-surface-1 p-5 shadow-2xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 border border-brand-200 text-brand-950 shadow-2xs">
              <Bell className="h-4.5 w-4.5 text-signal-500" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-brand-950">Webhook Alert Dispatcher</h3>
                <span className="rounded-full bg-signal-400/20 px-2 py-0.5 text-[10.5px] font-bold text-brand-900 font-mono">
                  {activeWebhookChannelsCount} Active Channel{activeWebhookChannelsCount === 1 ? "" : "s"}
                </span>
              </div>
              <p className="text-xs text-brand-500">
                Dispatch structured JSON payloads to Slack, Discord, and external incident REST endpoints.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveWebhooks}
            className="inline-flex items-center gap-1.5 rounded-xl bg-signal-400 hover:bg-signal-500 px-3.5 py-1.5 text-xs font-bold text-signal-ink shadow-2xs transition cursor-pointer"
          >
            <Check size={13} className="text-signal-ink" />
            <span>Save Webhook Endpoints</span>
          </button>
        </div>

        {/* Webhook URLs */}
        <div className="space-y-3">
          {/* Slack */}
          <div className="rounded-xl border border-brand-200/70 bg-surface-2 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-brand-900 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-signal-500" />
                Slack Incoming Webhook URL
              </label>
              <span className="text-[11px] font-mono text-brand-400">POST json</span>
            </div>
            <input
              type="url"
              placeholder="https://hooks.slack.com/services/..."
              value={webhooks.slackUrl}
              onChange={(e) => setWebhooks({ ...webhooks, slackUrl: e.target.value })}
              className="w-full rounded-lg border border-brand-200 bg-surface-1 px-3 py-1.5 text-xs font-mono text-brand-900 placeholder:text-brand-300 focus:outline-hidden focus:ring-2 focus:ring-signal-400"
            />
          </div>

          {/* Discord */}
          <div className="rounded-xl border border-brand-200/70 bg-surface-2 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-brand-900 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-signal-500" />
                Discord Webhook URL
              </label>
              <span className="text-[11px] font-mono text-brand-400">POST json</span>
            </div>
            <input
              type="url"
              placeholder="https://discord.com/api/webhooks/..."
              value={webhooks.discordUrl}
              onChange={(e) => setWebhooks({ ...webhooks, discordUrl: e.target.value })}
              className="w-full rounded-lg border border-brand-200 bg-surface-1 px-3 py-1.5 text-xs font-mono text-brand-900 placeholder:text-brand-300 focus:outline-hidden focus:ring-2 focus:ring-signal-400"
            />
          </div>

          {/* Custom REST */}
          <div className="rounded-xl border border-brand-200/70 bg-surface-2 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-brand-900 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-signal-500" />
                Custom REST Incident Endpoint
              </label>
              <span className="text-[11px] font-mono text-brand-400">POST json</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div className="md:col-span-2">
                <input
                  type="url"
                  placeholder="https://api.yourdomain.com/webhooks/seo-regressions"
                  value={webhooks.restUrl}
                  onChange={(e) => setWebhooks({ ...webhooks, restUrl: e.target.value })}
                  className="w-full rounded-lg border border-brand-200 bg-surface-1 px-3 py-1.5 text-xs font-mono text-brand-900 placeholder:text-brand-300 focus:outline-hidden focus:ring-2 focus:ring-signal-400"
                />
              </div>
              <div>
                <input
                  type="password"
                  placeholder="Bearer Secret / Auth Header (Optional)"
                  value={webhooks.secretToken}
                  onChange={(e) => setWebhooks({ ...webhooks, secretToken: e.target.value })}
                  className="w-full rounded-lg border border-brand-200 bg-surface-1 px-3 py-1.5 text-xs font-mono text-brand-900 placeholder:text-brand-300 focus:outline-hidden focus:ring-2 focus:ring-signal-400"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Subscription Event Matrix */}
        <div className="rounded-xl border border-brand-200/70 bg-surface-2 p-4 space-y-3">
          <p className="text-xs font-bold text-brand-950">Subscribed Server Alert Events</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-center gap-2.5 text-xs text-brand-800 cursor-pointer">
              <input
                type="checkbox"
                checked={webhooks.events.regressionDetected}
                onChange={(e) =>
                  setWebhooks({
                    ...webhooks,
                    events: { ...webhooks.events, regressionDetected: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded-md border-brand-300 text-signal-500 focus:ring-signal-400 cursor-pointer"
              />
              <span>Regression Guard Alerts (Previously fixed defect reappeared)</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-brand-800 cursor-pointer">
              <input
                type="checkbox"
                checked={webhooks.events.fixRolledBack}
                onChange={(e) =>
                  setWebhooks({
                    ...webhooks,
                    events: { ...webhooks.events, fixRolledBack: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded-md border-brand-300 text-signal-500 focus:ring-signal-400 cursor-pointer"
              />
              <span>1-Click Fix Rollbacks (GitHub Revert PR or CMS restore)</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-brand-800 cursor-pointer">
              <input
                type="checkbox"
                checked={webhooks.events.healthDrop}
                onChange={(e) =>
                  setWebhooks({
                    ...webhooks,
                    events: { ...webhooks.events, healthDrop: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded-md border-brand-300 text-signal-500 focus:ring-signal-400 cursor-pointer"
              />
              <span>Health Score Drop Alerts (Technical audit score decline)</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-brand-800 cursor-pointer">
              <input
                type="checkbox"
                checked={webhooks.events.monthlyReportLocked}
                onChange={(e) =>
                  setWebhooks({
                    ...webhooks,
                    events: { ...webhooks.events, monthlyReportLocked: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded-md border-brand-300 text-signal-500 focus:ring-signal-400 cursor-pointer"
              />
              <span>Monthly Report Snapshot Frozen (Ready for client delivery)</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-brand-800 cursor-pointer">
              <input
                type="checkbox"
                checked={webhooks.events.crawlCompleted}
                onChange={(e) =>
                  setWebhooks({
                    ...webhooks,
                    events: { ...webhooks.events, crawlCompleted: e.target.checked },
                  })
                }
                className="h-4 w-4 rounded-md border-brand-300 text-signal-500 focus:ring-signal-400 cursor-pointer"
              />
              <span>Website Crawl Completed (Every completed scheduled audit)</span>
            </label>
          </div>
          {serverWebhooks?.hasSecretToken && (
            <p className="text-[11px] text-success-700 font-mono">
              HMAC-SHA256 signing secret saved on server (sent via X-Reigel-Signature on REST deliveries).
            </p>
          )}
        </div>

        {/* Live Real HTTP Webhook Tester */}
        <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-brand-950 flex items-center gap-1.5">
                <Terminal size={14} className="text-signal-500" />
                Live Webhook Delivery Tester (Real HTTP POST)
              </p>
              <p className="text-[11px] text-brand-500">
                Save an endpoint above, then send a real SSRF-checked HTTP POST from the server and inspect the measured response.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={simChannel}
                onChange={(e) => setSimChannel(e.target.value as "slack" | "discord" | "rest")}
                className="rounded-lg border border-brand-200 bg-surface-1 px-2.5 py-1.5 text-xs font-semibold text-brand-900 focus:outline-hidden focus:ring-2 focus:ring-signal-400 cursor-pointer"
              >
                <option value="slack">Slack</option>
                <option value="discord">Discord</option>
                <option value="rest">Custom REST</option>
              </select>

              <button
                type="button"
                onClick={() => void handleSendTestWebhook()}
                disabled={isSimulating || !projectId}
                className="inline-flex items-center gap-1.5 rounded-lg border border-signal-400 bg-signal-400 hover:bg-signal-500 px-3 py-1.5 text-xs font-bold text-brand-950 shadow-2xs transition cursor-pointer disabled:opacity-50"
              >
                <Send size={12} className={cn(isSimulating && "animate-pulse")} />
                <span>{isSimulating ? "Sending HTTP POST…" : "Send Real Test Webhook"}</span>
              </button>
            </div>
          </div>

          {/* Delivery Outcome Card */}
          {simResult && (
            <div
              className={cn(
                "rounded-lg border p-3 flex flex-wrap items-center justify-between gap-2 text-xs",
                simResult.status === "SUCCESS"
                  ? "border-success-200 bg-success-50 text-success-700"
                  : "border-error-200 bg-error-50 text-error-700",
              )}
            >
              <div className="flex items-center gap-2">
                {simResult.status === "SUCCESS" ? (
                  <CheckCircle2 size={15} className="text-success-600 shrink-0" />
                ) : (
                  <AlertCircle size={15} className="text-error-600 shrink-0" />
                )}
                <span className="font-bold">
                  {simResult.status === "SUCCESS"
                    ? `${simResult.statusCode ? `HTTP ${simResult.statusCode}` : "OK"} — ${simResult.channel} Delivery Succeeded`
                    : `${simResult.statusCode ? `HTTP ${simResult.statusCode}` : "ERR"} — ${simResult.error || "Delivery Failed"}`}
                </span>
                <span className="font-mono text-[11px] opacity-80">({simResult.latencyMs}ms)</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPayloadModal(!showPayloadModal)}
                className="text-xs font-semibold underline cursor-pointer"
              >
                {showPayloadModal ? "Hide Payload" : "Inspect Payload"}
              </button>
            </div>
          )}

          {/* Expandable JSON Payload Viewer */}
          {showPayloadModal && simResult && (
            <div className="rounded-xl border border-brand-200 bg-brand-950 p-3.5 text-brand-100 font-mono text-[11.5px] overflow-x-auto shadow-inner">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-brand-800 text-[10.5px] text-brand-400">
                <span>POST JSON Event Payload</span>
                <span className="text-signal-400 font-bold">
                  {simResult.statusCode ? `HTTP ${simResult.statusCode}` : simResult.status}
                </span>
              </div>
              <pre>{JSON.stringify(simResult.payload, null, 2)}</pre>
            </div>
          )}
        </div>

        {/* Webhook Delivery History Log Table */}
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-brand-950">Server Webhook Delivery Log (Recent 25 Dispatches)</h4>
            {deliveryLogs.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearLogs()}
                className="text-[11px] font-semibold text-brand-500 hover:text-brand-800 transition cursor-pointer"
              >
                Clear History
              </button>
            )}
          </div>

          {deliveryLogs.length === 0 ? (
            <div className="rounded-xl border border-brand-200/60 bg-surface-2 p-6 text-center text-xs text-brand-400">
              No webhook dispatches recorded yet. Save an endpoint and click &quot;Send Real Test Webhook&quot; to verify live delivery.
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-brand-200/70 bg-surface-1">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-brand-200/60 bg-surface-2 text-[11px] font-semibold text-brand-600">
                  <tr>
                    <th className="py-2.5 px-3">Timestamp</th>
                    <th className="py-2.5 px-3">Channel</th>
                    <th className="py-2.5 px-3">Event</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-200/50">
                  {deliveryLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-surface-2/60 transition-colors">
                      <td className="py-2 px-3 font-mono text-[11px] text-brand-600">
                        {new Date(log.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}
                      </td>
                      <td className="py-2 px-3 font-bold uppercase text-[10.5px] text-brand-800">
                        {log.channel}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-brand-700">
                        {log.event}
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold font-mono border",
                            log.status === "SUCCESS"
                              ? "bg-success-50 text-success-700 border-success-200"
                              : "bg-error-50 text-error-700 border-error-200",
                          )}
                        >
                          <span
                            className={cn(
                              "h-1 w-1 rounded-full",
                              log.status === "SUCCESS" ? "bg-success-500" : "bg-error-500",
                            )}
                          />
                          {log.statusCode ? `HTTP ${log.statusCode}` : log.status}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-[11px] text-brand-600">
                        {log.latencyMs}ms
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   2. WEBSITES VIEW
   ========================================================================= */

function WebsitesView() {
  const { orgId, projectId } = useWorkspace();
  const portfolio = usePortfolio(orgId);
  const router = useRouter();
  const { subscription, plan } = useSubscription(orgId);
  const clients = portfolio.data?.clients ?? [];
  const websiteCap = subscription ? subscription.limits.websites : DEFAULT_SUBSCRIPTION_LIMITS.websites;
  const crawlCap = subscription ? subscription.limits.crawlPages : DEFAULT_SUBSCRIPTION_LIMITS.crawlPages;
  const aiCycles = subscription ? subscription.limits.aiCycles : DEFAULT_SUBSCRIPTION_LIMITS.aiCycles;
  const activeCount = Math.max(1, clients.length);
  const isAtLimit = clients.length >= websiteCap;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-brand-950">Websites</h2>
          <p className="text-xs text-brand-500">Manage tracked websites, domains, and automated audit cadences</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-signal-400/20 px-3 py-1 text-xs font-bold text-brand-950 border border-brand-200">
            <span className={cn("h-1.5 w-1.5 rounded-full", isAtLimit ? "bg-warning-500" : "bg-success-500")} />
            <span>{plan?.name || "Active Tier"}: {activeCount} of {websiteCap} Website Slot{websiteCap === 1 ? "" : "s"} Used</span>
          </span>
          {isAtLimit && (
            <button
              type="button"
              onClick={() => {
                const params = new URLSearchParams(window.location.search);
                params.set("tab", "subscription");
                window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
                window.location.reload();
              }}
              className="rounded-lg border border-signal-400 bg-signal-400 px-2.5 py-1 text-xs font-bold text-brand-950 hover:bg-signal-500 transition cursor-pointer"
            >
              Upgrade Limit
            </button>
          )}
        </div>
      </div>

      <div className="space-y-3">
        {clients.map((c) => (
          <div
            key={c.projectId}
            className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs ${c.projectId === projectId ? "ring-1 ring-signal-400" : ""
              }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-brand-950">{c.name || c.domain}</h3>
                {c.projectId === projectId && (
                  <span className="rounded-full bg-signal-400/20 px-2 py-0.5 text-[10.5px] font-bold text-brand-950 font-mono">
                    Active
                  </span>
                )}
              </div>
              <p className="text-xs text-brand-500">{c.domain}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-brand-500">
                Audited: {c.lastCrawledAt ? new Date(c.lastCrawledAt).toLocaleDateString() : "Pending"}
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveProject(c.projectId);
                  router.push("/website");
                }}
                className="rounded-lg border border-brand-200 bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-surface-3 hover:text-brand-950 cursor-pointer transition-colors"
              >
                View Audit
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* =========================================================================
   3. CREDITS VIEW
   ========================================================================= */

function CreditsView() {
  const { orgId } = useWorkspace();
  const tokens = useTokens(orgId);
  const data = tokens.data;
  const router = useRouter();

  if (!data || !isActive(data)) {
    return (
      <div className="space-y-6 max-w-4xl">
        <div>
          <h2 className="text-base font-bold text-brand-950">Credits</h2>
          <p className="text-xs text-brand-500">Workspace balance and monthly allowance</p>
        </div>
        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-6 shadow-2xs">
          <p className="text-xs font-semibold text-brand-700">Credits are loading…</p>
        </div>
      </div>
    );
  }

  const standing = standingOf(data);
  const refills = refillDate(data.allowance.periodEnd);
  const pct = Math.round((data.allowance.remaining / Math.max(1, data.allowance.granted)) * 100);

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-base font-bold text-brand-950">Credits</h2>
        <p className="text-xs text-brand-500">Workspace balance and monthly allowance</p>
      </div>

      <div className="rounded-2xl border border-brand-200 bg-surface-1 p-6 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-brand-400">
                Available Balance
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold border",
                  standing === "out"
                    ? "bg-error-50 text-error-700 border-error-200"
                    : standing === "low"
                      ? "bg-warning-50 text-warning-700 border-warning-200"
                      : "bg-success-50 text-success-700 border-success-200"
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    standing === "out" ? "bg-error-600" : standing === "low" ? "bg-warning-600" : "bg-success-600"
                  )}
                />
                {standing === "out" ? "Exhausted" : standing === "low" ? "Low" : "Healthy"}
              </span>
            </div>
            <h3 className="mt-1 text-2xl font-black text-brand-950">
              {formatTokens(data.available)}{" "}
              <span className="text-sm font-normal text-brand-500">credits</span>
            </h3>
            <p className="mt-0.5 text-xs text-brand-500">
              {formatTokensExact(data.available)} credits · Refills on {refills}
            </p>
          </div>

          <button
            type="button"
            onClick={() => router.push("/tokens")}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 hover:bg-surface-3 px-3.5 py-2 text-xs font-bold text-brand-950 transition cursor-pointer self-start sm:self-auto shadow-2xs"
          >
            <span>View credit ledger</span>
            <ArrowRight size={13} className="text-brand-500" />
          </button>
        </div>

        <div className="mt-5 border-t border-brand-200/80 pt-4">
          <div className="flex items-center justify-between text-xs font-semibold text-brand-700">
            <span>Monthly allowance</span>
            <span className="font-mono text-brand-950">
              {formatTokens(data.allowance.remaining)} / {formatTokens(data.allowance.granted)} ({pct}%)
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-2 border border-brand-200">
            <div
              className="h-full rounded-full bg-signal-400 transition-all"
              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
            />
          </div>
          {data.bonus > 0 && (
            <p className="mt-2 text-[11px] text-brand-400">
              +{formatTokens(data.bonus)} bonus credits (never expire)
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   4. AGENTS VIEW (AUTONOMOUS AGENTS COMMAND CENTER)
   ========================================================================= */

interface AgentConfig {
  fixEngineEnabled: boolean;
  fixEngineMode: "auto_pr" | "manual_review";
  auditAgentEnabled: boolean;
  auditFrequency: "daily" | "weekly" | "biweekly" | "monthly" | "manual";
  aiMonitorEnabled: boolean;
  aiMonitorCadence: "daily" | "weekly" | "manual";
}

const DEFAULT_AGENT_CONFIG: AgentConfig = {
  fixEngineEnabled: true,
  fixEngineMode: "auto_pr",
  auditAgentEnabled: true,
  auditFrequency: "weekly",
  aiMonitorEnabled: true,
  aiMonitorCadence: "daily",
};

function AgentsView() {
  const router = useRouter();
  const qc = useQueryClient();
  const { projectId, projects } = useWorkspace();
  const currentProject = projects.find((p) => p.id === projectId) ?? projects[0];
  const currentDomain = currentProject?.name;

  // Real Grounded Queries
  const repo = useRepository(projectId);
  const crawlQuery = useQuery({
    queryKey: ["latest-crawl", currentDomain],
    queryFn: () => (currentDomain ? api.getLatestCrawl(currentDomain) : null),
    enabled: Boolean(currentDomain),
  });
  const crawl = crawlQuery.data;

  const automationRunsQuery = useQuery({
    queryKey: ["automation-runs", projectId],
    queryFn: () => (projectId ? api.listAutomationRuns(projectId) : []),
    enabled: Boolean(projectId),
  });
  const automationRuns = automationRunsQuery.data ?? [];

  const aiVisibilityQuery = useQuery({
    queryKey: ["ai-visibility", projectId],
    queryFn: () => (projectId ? api.getVisibility(projectId, 28) : null),
    enabled: Boolean(projectId),
  });
  const aiReport = aiVisibilityQuery.data;

  const startCrawlMutation = useStartCrawl();

  // Persisted Agent Settings per Project (Postgres via automation-settings)
  const agentSettingsQuery = useQuery({
    queryKey: ["automation-settings", projectId],
    queryFn: () => api.automationSettings.get(projectId!),
    enabled: Boolean(projectId),
    retry: false,
  });

  const [configDraft, setConfigDraft] = useState<{ projectId: string; value: AgentConfig } | null>(null);
  const serverAuditFrequency: AgentConfig["auditFrequency"] | undefined = (() => {
    const freq = agentSettingsQuery.data?.crawlFrequency;
    if (!freq) return undefined;
    if (freq === "OFF") return "manual";
    const lower = freq.toLowerCase();
    if (lower === "daily" || lower === "weekly" || lower === "biweekly" || lower === "monthly") {
      return lower;
    }
    return undefined;
  })();
  const config: AgentConfig =
    configDraft && configDraft.projectId === (projectId ?? "")
      ? configDraft.value
      : {
        ...DEFAULT_AGENT_CONFIG,
        ...((agentSettingsQuery.data?.agentAutonomy ?? {}) as Partial<AgentConfig>),
        ...(serverAuditFrequency ? { auditFrequency: serverAuditFrequency } : {}),
      };

  const updateConfig = async (key: keyof AgentConfig, value: unknown) => {
    const next = { ...config, [key]: value };
    if (projectId) setConfigDraft({ projectId, value: next });
    if (!projectId) return;
    try {
      const mappedCrawlFrequency =
        key === "auditFrequency"
          ? value === "manual"
            ? "OFF"
            : String(value).toUpperCase()
          : undefined;
      const updated = await api.automationSettings.update(projectId, {
        ...(mappedCrawlFrequency
          ? { crawlFrequency: mappedCrawlFrequency as "OFF" | "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY" }
          : {}),
        agentAutonomy: next as unknown as Record<string, unknown>,
      });
      qc.setQueryData(["automation-settings", projectId], updated);
      setConfigDraft(null);
      setNotice({
        type: "success",
        text: "Autonomous agent configuration saved to server.",
      });
    } catch (err) {
      setConfigDraft(null);
      setNotice({
        type: "info",
        text: err instanceof Error ? err.message : "Could not save agent configuration.",
      });
    }
  };

  // UI state
  const [expandedAgent, setExpandedAgent] = useState<"fix_engine" | "audit_agent" | "ai_monitor" | null>(null);
  const [isStartingGitHubOAuth, setIsStartingGitHubOAuth] = useState(false);
  const [notice, setNotice] = useState<{ text: string; type: "success" | "info" } | null>(null);

  const isRepoConnected = Boolean(repo.data?.owner && repo.data?.name);
  const crawlStatus = crawl?.status;
  const isCrawlRunning = crawlStatus === "RUNNING" || crawlStatus === "PENDING" || startCrawlMutation.isPending;

  const startGitHubConnect = async () => {
    if (!projectId || isStartingGitHubOAuth) return;
    setIsStartingGitHubOAuth(true);
    setNotice({ text: "Opening GitHub authorization…", type: "info" });
    try {
      const authorizeUrl = await getGitHubAuthorizationUrl(projectId);
      window.location.assign(authorizeUrl);
    } catch (err) {
      setIsStartingGitHubOAuth(false);
      setNotice({ text: errorMessage(err), type: "info" });
    }
  };

  const handleTriggerAudit = async () => {
    if (!currentDomain) return;
    try {
      setNotice({ text: `Initiating continuous crawler for ${currentDomain}…`, type: "info" });
      await startCrawlMutation.mutateAsync({ domain: currentDomain });
      setNotice({ text: "Crawl dispatched! Opening Website Audit…", type: "success" });
      setTimeout(() => {
        router.push("/website");
      }, 850);
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "Failed to start audit", type: "info" });
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-brand-950">Autonomous Agents</h2>
            <span className="rounded-full bg-signal-400/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-brand-900 border border-brand-200">
              {currentDomain ?? "Platform"}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-brand-500">
            Configure automated crawling schedules and pull request remediation
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            qc.invalidateQueries({ queryKey: ["latest-crawl", currentDomain] });
            qc.invalidateQueries({ queryKey: ["automation-runs", projectId] });
            qc.invalidateQueries({ queryKey: ["ai-visibility", projectId] });
            qc.invalidateQueries({ queryKey: ["repository", projectId] });
            setNotice({ text: "Agent telemetry refreshed.", type: "success" });
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-surface-3 transition cursor-pointer"
        >
          <RefreshCw size={12} className={crawlQuery.isFetching ? "animate-spin" : ""} />
          <span>Refresh Telemetry</span>
        </button>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-brand-200 bg-surface-2 px-3.5 py-2.5 text-xs text-brand-900 shadow-2xs"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 size={14} className="text-success-600" />
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-brand-400 hover:text-brand-950 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* AGENT CARDS GRID */}
      <div className="grid grid-cols-1 gap-4">
        {/* =========================================================================
            AGENT 1: FIX ENGINE REMEDIATION AGENT
            ========================================================================= */}
        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs transition hover:border-brand-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-signal-400 border border-brand-200">
                <FileCode2 size={18} />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-brand-950">Fix Engine Remediation Agent</h3>
                  {isRepoConnected ? (
                    config.fixEngineEnabled ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-success-50 px-2.5 py-0.5 text-[11px] font-semibold text-success-700 border border-success-200">
                        <span className="h-1.5 w-1.5 rounded-full bg-success-500 animate-pulse" />
                        Active · Auto-PR
                      </span>
                    ) : (
                      <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-brand-500 border border-brand-200">
                        Paused
                      </span>
                    )
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-warning-50 px-2.5 py-0.5 text-[11px] font-semibold text-warning-700 border border-warning-200">
                      <AlertCircle size={11} />
                      Setup Required
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-brand-500">
                  {isRepoConnected
                    ? `Connected to GitHub: ${repo.data?.owner}/${repo.data?.name} (branch: ${repo.data?.defaultBranch || "main"})`
                    : "Autonomously drafts pull requests with code patches for detected technical and content regressions"}
                </p>
              </div>
            </div>

            {/* Toggle Switch */}
            <div className="flex items-center gap-3 shrink-0 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => updateConfig("fixEngineEnabled", !config.fixEngineEnabled)}
                disabled={!isRepoConnected}
                aria-label={config.fixEngineEnabled ? "Pause Fix Engine Agent" : "Enable Fix Engine Agent"}
                className={cn(
                  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                  config.fixEngineEnabled && isRepoConnected ? "bg-signal-400" : "bg-brand-200",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-4 w-4 transform rounded-full bg-surface-1 transition shadow-sm",
                    config.fixEngineEnabled && isRepoConnected ? "translate-x-6" : "translate-x-1",
                  )}
                />
              </button>
            </div>
          </div>

          {/* Connected State Controls OR Setup Banner */}
          {isRepoConnected ? (
            <div className="mt-4 pt-3.5 border-t border-brand-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 font-medium text-brand-700">
                  <span>Execution Mode:</span>
                  <select
                    value={config.fixEngineMode}
                    onChange={(e) => updateConfig("fixEngineMode", e.target.value as "auto_pr" | "manual_review")}
                    className="rounded-lg border border-brand-200 bg-surface-2 px-2 py-1 text-xs text-brand-900 focus:outline-none"
                  >
                    <option value="auto_pr">Draft Pull Requests (Auto-PR)</option>
                    <option value="manual_review">Manual Review in Fix Engine</option>
                  </select>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExpandedAgent(expandedAgent === "fix_engine" ? null : "fix_engine")}
                  className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-surface-3 transition cursor-pointer"
                >
                  <span>Activity &amp; PRs ({automationRuns.length})</span>
                  {expandedAgent === "fix_engine" ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
                <button
                  type="button"
                  onClick={() => router.push("/fix-engine")}
                  className="inline-flex items-center gap-1 rounded-lg bg-signal-400 px-3 py-1 text-xs font-extrabold text-signal-ink shadow-xs hover:bg-signal-500 transition cursor-pointer"
                >
                  <span>Open Fix Engine</span>
                  <ArrowRight size={12} />
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-warning-200 bg-warning-50/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-brand-700">
                <span className="font-semibold text-brand-950">Connect a GitHub repository</span> to let the Fix Engine
                autonomously open pull requests for SEO titles, canonical links, and schemas.
              </div>
              <button
                type="button"
                onClick={startGitHubConnect}
                disabled={isStartingGitHubOAuth}
                className="inline-flex items-center gap-1.5 rounded-xl bg-signal-400 px-3.5 py-1.5 text-xs font-extrabold text-signal-ink shadow-xs hover:bg-signal-500 transition cursor-pointer"
              >
                <span>{isStartingGitHubOAuth ? "Opening GitHub…" : "Connect GitHub Repository"}</span>
                <ArrowRight size={13} />
              </button>
            </div>
          )}

          {/* Expandable Activity Drawer: Recent PRs */}
          {expandedAgent === "fix_engine" && (
            <div className="mt-4 pt-4 border-t border-brand-200/80 space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-brand-500">
                Recent Remediation Runs
              </h4>
              {automationRuns.length === 0 ? (
                <p className="text-xs text-brand-500 italic py-2">
                  No automated PR runs recorded yet for this workspace. Start a run from the Fix Engine.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {automationRuns.slice(0, 5).map((run: AutomationRun) => (
                    <div
                      key={run.id}
                      className="flex items-center justify-between rounded-xl border border-brand-200 bg-surface-2 p-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <GitPullRequest size={13} className="text-brand-500" />
                        <span className="font-mono text-brand-950 font-medium">
                          {run.branch || run.id.slice(0, 8)}
                        </span>
                        <span className="text-brand-500">
                          {run.filesChanged?.length ? `${run.filesChanged.length} files changed` : "Code patch"}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-bold font-mono",
                            run.status === "MERGED" || run.status === "AWAITING_REVIEW"
                              ? "bg-success-50 text-success-700"
                              : run.status === "FAILED"
                                ? "bg-error-50 text-error-700"
                                : "bg-surface-3 text-brand-600",
                          )}
                        >
                          {run.status}
                        </span>
                        {run.pullRequestUrl && (
                          <a
                            href={run.pullRequestUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-brand-500 hover:text-brand-950 inline-flex items-center gap-0.5"
                          >
                            <span>PR</span>
                            <ExternalLink size={10} />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* =========================================================================
            AGENT 2: CONTINUOUS WEBSITE AUDIT AGENT
            ========================================================================= */}
        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs transition hover:border-brand-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-signal-400 border border-brand-200">
                <Radar size={18} />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-brand-950">Continuous Website Audit Agent</h3>
                  {config.auditAgentEnabled ? (
                    isCrawlRunning ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-signal-400/20 px-2.5 py-0.5 text-[11px] font-semibold text-brand-950 border border-brand-200">
                        <Loader2 size={11} className="animate-spin text-signal-400" />
                        Running Live Audit…
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-success-50 px-2.5 py-0.5 text-[11px] font-semibold text-success-700 border border-success-200">
                        <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
                        Scheduled · Active
                      </span>
                    )
                  ) : (
                    <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-brand-500 border border-brand-200">
                      Paused
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-brand-500">
                  {crawl
                    ? `Last audit completed ${crawl.finishedAt ? relativeTime(crawl.finishedAt) : "recently"} · ${crawl.pagesCrawled} pages mapped (${crawl.issuesFound} issues found)`
                    : "Runs scheduled technical sitemap spider, response speed audits, and Core Web Vitals checks"}
                </p>
              </div>
            </div>

            {/* Toggle Switch */}
            <div className="flex items-center gap-3 shrink-0 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => updateConfig("auditAgentEnabled", !config.auditAgentEnabled)}
                aria-label={config.auditAgentEnabled ? "Pause Continuous Audit Agent" : "Enable Continuous Audit Agent"}
                className={cn(
                  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer",
                  config.auditAgentEnabled ? "bg-signal-400" : "bg-brand-200",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-4 w-4 transform rounded-full bg-surface-1 transition shadow-sm",
                    config.auditAgentEnabled ? "translate-x-6" : "translate-x-1",
                  )}
                />
              </button>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-brand-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 font-medium text-brand-700">
                <Clock size={12} className="text-brand-400" />
                <span>Audit Schedule:</span>
                <select
                  value={config.auditFrequency}
                  onChange={(e) => updateConfig("auditFrequency", e.target.value as AgentConfig["auditFrequency"])}
                  className="rounded-lg border border-brand-200 bg-surface-2 px-2 py-1 text-xs text-brand-900 focus:outline-none"
                >
                  <option value="daily">Daily (00:00 UTC)</option>
                  <option value="weekly">Weekly (Monday 01:00 UTC)</option>
                  <option value="biweekly">Bi-weekly (1st &amp; 15th 02:00 UTC)</option>
                  <option value="monthly">Monthly (1st 02:00 UTC)</option>
                  <option value="manual">Manual On-Demand Only</option>
                </select>
              </label>
              {agentSettingsQuery.data?.nextScheduledRunAt && (
                <span className="text-[11px] text-brand-500">
                  Next server cron:{" "}
                  <strong className="font-mono text-brand-800">
                    {new Date(agentSettingsQuery.data.nextScheduledRunAt).toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </strong>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setExpandedAgent(expandedAgent === "audit_agent" ? null : "audit_agent")}
                className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-surface-3 transition cursor-pointer"
              >
                <span>Telemetry Details</span>
                {expandedAgent === "audit_agent" ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
              <button
                type="button"
                onClick={handleTriggerAudit}
                disabled={isCrawlRunning}
                className="inline-flex items-center gap-1 rounded-lg bg-signal-400 px-3 py-1 text-xs font-extrabold text-signal-ink shadow-xs hover:bg-signal-500 transition disabled:opacity-50 cursor-pointer"
              >
                {isCrawlRunning ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
                <span>{isCrawlRunning ? "Auditing…" : "Run Audit Now"}</span>
              </button>
            </div>
          </div>

          {/* Expandable Activity Drawer: Audit Diagnostics */}
          {expandedAgent === "audit_agent" && (
            <div className="mt-4 pt-4 border-t border-brand-200/80 space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-brand-500">
                Active Spider Telemetry &amp; Last Scan
              </h4>
              {crawl ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-brand-200 bg-surface-2 p-3">
                    <span className="text-[10px] uppercase font-bold text-brand-500">Pages Crawled</span>
                    <p className="mt-1 text-lg font-mono font-bold text-brand-950">{crawl.pagesCrawled}</p>
                  </div>
                  <div className="rounded-xl border border-brand-200 bg-surface-2 p-3">
                    <span className="text-[10px] uppercase font-bold text-brand-500">Issues Detected</span>
                    <p className="mt-1 text-lg font-mono font-bold text-brand-950">{crawl.issuesFound}</p>
                  </div>
                  <div className="rounded-xl border border-brand-200 bg-surface-2 p-3">
                    <span className="text-[10px] uppercase font-bold text-brand-500">Health Status</span>
                    <p className="mt-1 text-sm font-bold text-success-700">{crawl.status}</p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-brand-500 italic py-2">
                  No crawl recorded yet. Click &quot;Run Audit Now&quot; to start the technical spider.
                </p>
              )}
            </div>
          )}
        </div>

        {/* =========================================================================
            AGENT 3: AI VISIBILITY & BRAND MONITOR
            ========================================================================= */}
        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs transition hover:border-brand-300">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-signal-400 border border-brand-200">
                <Bot size={18} />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-brand-950">AI Visibility &amp; Brand Monitor</h3>
                  {config.aiMonitorEnabled ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-success-50 px-2.5 py-0.5 text-[11px] font-semibold text-success-700 border border-success-200">
                      <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
                      Active · Daily Sampling
                    </span>
                  ) : (
                    <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-brand-500 border border-brand-200">
                      Paused
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-brand-500">
                  {aiReport?.summary
                    ? `${aiReport.summary.citationSharePct}% citation share across ChatGPT, Perplexity, Gemini, and Claude`
                    : "Samples leading AI search engines daily to track citations and prompt recommendations"}
                </p>
              </div>
            </div>

            {/* Toggle Switch */}
            <div className="flex items-center gap-3 shrink-0 self-end sm:self-auto">
              <button
                type="button"
                onClick={() => updateConfig("aiMonitorEnabled", !config.aiMonitorEnabled)}
                aria-label={config.aiMonitorEnabled ? "Pause AI Monitor Agent" : "Enable AI Monitor Agent"}
                className={cn(
                  "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer",
                  config.aiMonitorEnabled ? "bg-signal-400" : "bg-brand-200",
                )}
              >
                <span
                  className={cn(
                    "inline-block h-4 w-4 transform rounded-full bg-surface-1 transition shadow-sm",
                    config.aiMonitorEnabled ? "translate-x-6" : "translate-x-1",
                  )}
                />
              </button>
            </div>
          </div>

          <div className="mt-4 pt-3.5 border-t border-brand-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 font-medium text-brand-700">
                <Clock size={12} className="text-brand-400" />
                <span>Sampling Cadence:</span>
                <select
                  value={config.aiMonitorCadence}
                  onChange={(e) => updateConfig("aiMonitorCadence", e.target.value as AgentConfig["aiMonitorCadence"])}
                  className="rounded-lg border border-brand-200 bg-surface-2 px-2 py-1 text-xs text-brand-900 focus:outline-none"
                >
                  <option value="daily">Daily Sampling (04:00 UTC)</option>
                  <option value="weekly">Weekly Sampling</option>
                  <option value="manual">On-Demand Only</option>
                </select>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setExpandedAgent(expandedAgent === "ai_monitor" ? null : "ai_monitor")}
                className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-surface-3 transition cursor-pointer"
              >
                <span>Engine Breakdown</span>
                {expandedAgent === "ai_monitor" ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
              <button
                type="button"
                onClick={() => router.push("/ai-visibility")}
                className="inline-flex items-center gap-1 rounded-lg bg-signal-400 px-3 py-1 text-xs font-extrabold text-signal-ink shadow-xs hover:bg-signal-500 transition cursor-pointer"
              >
                <span>Open AI Visibility</span>
                <ArrowRight size={12} />
              </button>
            </div>
          </div>

          {/* Expandable Activity Drawer: AI Engines Breakdown */}
          {expandedAgent === "ai_monitor" && (
            <div className="mt-4 pt-4 border-t border-brand-200/80 space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-brand-500">
                Active AI Assistants &amp; Coverage
              </h4>
              {aiReport?.byAssistant?.length ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {aiReport.byAssistant.map((a: { assistant: string; model?: string | null; checked: number; cited: number; citationSharePct: number }) => (
                    <div
                      key={a.assistant}
                      className="rounded-xl border border-brand-200 bg-surface-2 p-2.5 text-xs"
                    >
                      <span className="font-semibold text-brand-950 capitalize">{a.assistant}</span>
                      <p className="mt-1 font-mono text-sm font-bold text-brand-900">
                        {a.citationSharePct}% share
                      </p>
                      <p className="text-[10px] text-brand-500">{a.cited} of {a.checked} cited</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-brand-500 italic py-2">
                  No sampling runs recorded yet. Open AI Visibility to track your brand prompts across AI assistants.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

    </div>
  );
}

/* =========================================================================
   5. SKILLS & MCP VIEW
   ========================================================================= */

function SkillsMcpView() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-bold text-brand-950">Skills & MCP Connectors</h2>
        <p className="text-xs text-brand-500">Model Context Protocol tools and custom SEO intelligence skills</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
          <h3 className="font-bold text-brand-950">Crawler Core MCP</h3>
          <p className="mt-0.5 text-xs text-brand-500">Robots-aware, headless renderer and DOM extractor</p>
          <div className="mt-4 flex items-center justify-between border-t border-brand-200/80 pt-2 text-xs">
            <span className="text-success-700 font-medium">● Operational</span>
            <span className="text-brand-400">v3.2</span>
          </div>
        </div>

        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
          <h3 className="font-bold text-brand-950">Multi-AI Router MCP</h3>
          <p className="mt-0.5 text-xs text-brand-500">Queries Claude, OpenAI, and Sarvam with zero hallucination gates</p>
          <div className="mt-4 flex items-center justify-between border-t border-brand-200/80 pt-2 text-xs">
            <span className="text-success-700 font-medium">● Operational</span>
            <span className="text-brand-400">v2.8</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   6. TEAM SETTINGS VIEW
   ========================================================================= */

const ROLE_OPTIONS: Role[] = ["OWNER", "ADMIN", "MEMBER", "VIEWER"];

function TeamSettingsView() {
  const { orgId } = useWorkspace();
  const members = useMembers(orgId);
  const addMember = useAddMember(orgId);
  const updateRole = useUpdateMemberRole(orgId);
  const removeMember = useRemoveMember(orgId);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("MEMBER");
  const [error, setError] = useState("");

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setError("");
    try {
      await addMember.mutateAsync({ email: email.trim(), role });
      setEmail("");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-bold text-brand-950">Team & Permissions</h2>
        <p className="text-xs text-brand-500">Invite colleagues and manage role-based workspace permissions</p>
      </div>

      <div className="overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 p-6 shadow-2xs">
        <form onSubmit={handleInvite} className="flex flex-wrap gap-2">
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="colleague@yourbusiness.in"
            className="flex-1 rounded-xl border p-2.5 text-xs text-brand-900"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            className="rounded-xl border p-2.5 text-xs text-brand-900"
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={addMember.isPending || !email.trim()}
            className="rounded-xl bg-primary-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-primary-700 disabled:opacity-50"
          >
            {addMember.isPending ? "Inviting…" : "Invite Member"}
          </button>
        </form>
        {error && <p className="mt-2 text-xs text-error-600">{error}</p>}

        <div className="mt-6 divide-y border-t">
          {members.data?.map((m) => (
            <div key={m.id} className="flex items-center justify-between py-3">
              <div>
                <p className="text-xs font-bold text-brand-950">{m.email}</p>
                <p className="text-[11px] text-brand-400">Role: {m.role}</p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={m.role}
                  onChange={(e) => updateRole.mutate({ memberId: m.id, role: e.target.value as Role })}
                  className="rounded-lg border p-1 text-xs text-brand-700"
                >
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => removeMember.mutate(m.id)}
                  className="rounded-lg p-1 text-brand-400 hover:text-error-600"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   7. PERSONALIZATION VIEW
   ========================================================================= */

function PersonalizationView() {
  const [tone, setTone] = useState("Professional & Authoritative");
  const [market, setMarket] = useState("India (National)");

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-bold text-brand-950">Chat & Content Personalization</h2>
        <p className="text-xs text-brand-500">Fine-tune tone, editorial style, and audience positioning</p>
      </div>

      <div className="rounded-2xl border border-brand-200 bg-surface-1 p-6 shadow-2xs space-y-4">
        <div>
          <label className="block text-xs font-semibold text-brand-700 mb-1">Tone of Voice</label>
          <select
            value={tone}
            onChange={(e) => setTone(e.target.value)}
            className="w-full rounded-xl border p-2.5 text-xs text-brand-900"
          >
            <option>Professional & Authoritative</option>
            <option>Conversational & Direct</option>
            <option>Technical & Data-driven</option>
            <option>Approachable & Friendly</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-brand-700 mb-1">Primary Market</label>
          <input
            type="text"
            value={market}
            onChange={(e) => setMarket(e.target.value)}
            className="w-full rounded-xl border p-2.5 text-xs text-brand-900"
          />
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   8. ACCOUNT & SECURITY VIEW
   ========================================================================= */

function AccountSecurityView() {
  const profile = useProfile();
  const user = profile.data;
  const router = useRouter();
  const qc = useQueryClient();

  const handleLogout = async () => {
    await api.logout();
    qc.clear();
    router.replace("/login");
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-bold text-brand-950">Account & Security</h2>
        <p className="text-xs text-brand-500">Manage credentials, authentication methods, and security settings</p>
      </div>

      <div className="rounded-2xl border border-brand-200 bg-surface-1 p-6 shadow-2xs space-y-4">
        <div>
          <label className="block text-xs font-semibold text-brand-400 uppercase tracking-wider mb-1">Email</label>
          <input
            value={user?.email || "user@reigel.in"}
            disabled
            readOnly
            className="w-full rounded-xl border bg-brand-50/50 p-2.5 text-xs text-brand-900"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-brand-400 uppercase tracking-wider mb-1">Authentication</label>
          <p className="text-xs text-brand-700">
            {user?.googleId ? "Google OAuth 2.0 (Single Sign-On)" : "Standard Email & Password"}
          </p>
        </div>

        <div className="pt-4 border-t flex justify-between items-center">
          <div>
            <p className="text-xs font-semibold text-brand-950">Sign Out</p>
            <p className="text-[11px] text-brand-500">Log out of your current session on this browser</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-xl border border-error-200 px-3.5 py-1.5 text-xs font-semibold text-error-600 hover:bg-error-50"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   9. DEVICES VIEW
   ========================================================================= */

function detectCurrentDeviceLabel(): string {
  if (typeof navigator === "undefined") return "Current browser session";
  const ua = navigator.userAgent || "";
  const browser = /Edg\//.test(ua)
    ? "Microsoft Edge"
    : /Chrome\//.test(ua) && !/Edg\//.test(ua)
      ? "Chrome"
      : /Safari\//.test(ua) && !/Chrome\//.test(ua)
        ? "Safari"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : "Web Browser";
  const os = /Mac OS X|Macintosh/.test(ua)
    ? "macOS"
    : /Windows/.test(ua)
      ? "Windows"
      : /Android/.test(ua)
        ? "Android"
        : /iPhone|iPad|iPod/.test(ua)
          ? "iOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "Desktop";
  return `${browser} on ${os} (Current device)`;
}

function DevicesView() {
  const deviceLabel = detectCurrentDeviceLabel();
  const timeZone =
    typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-bold text-brand-950">Devices &amp; Active Sessions</h2>
        <p className="text-xs text-brand-500">
          Your current authenticated browser session for this workspace
        </p>
      </div>

      <div className="rounded-2xl border border-brand-200 bg-surface-1 p-6 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-3 py-2">
          <div className="flex items-center gap-3">
            <Smartphone size={18} className="text-brand-500 shrink-0" />
            <div>
              <p className="text-xs font-bold text-brand-950">{deviceLabel}</p>
              <p className="text-[11px] text-brand-400">
                Secured via HttpOnly session cookie{timeZone ? ` · ${timeZone}` : ""}
              </p>
            </div>
          </div>
          <span className="rounded-full bg-success-50 px-2 py-0.5 text-[10.5px] font-semibold text-success-700 shrink-0">
            Active Now
          </span>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
   10. SUBSCRIPTION VIEW (MINIMAL, LIKE CHATGPT & CLAUDE)
   ========================================================================= */

function SubscriptionView() {
  const queryClient = useQueryClient();
  const { orgId, organizations } = useWorkspace();
  const { subscription, plan, allPlans } = useSubscription(orgId);
  const activeOrg = organizations.find((o) => o.id === orgId);
  const planClaimLocked = Boolean(activeOrg?.planClaimLocked);

  const websiteCap = subscription ? subscription.limits.websites : DEFAULT_SUBSCRIPTION_LIMITS.websites;
  const crawlCap = subscription ? subscription.limits.crawlPages : DEFAULT_SUBSCRIPTION_LIMITS.crawlPages;
  const aiCyclesGranted = subscription ? subscription.limits.aiCycles : DEFAULT_SUBSCRIPTION_LIMITS.aiCycles;
  const competitorsCap = subscription ? subscription.limits.competitors : DEFAULT_SUBSCRIPTION_LIMITS.competitors;

  const [showPlans, setShowPlans] = useState(false);
  const [currency, setCurrency] = useState<Currency>(subscription?.currency ?? "INR");
  const [cycle, setCycle] = useState<BillingCycle>(subscription?.billingCycle ?? "monthly");
  const [switchingTierId, setSwitchingTierId] = useState<string | null>(null);
  const [switchSuccessNote, setSwitchSuccessNote] = useState<string | null>(null);
  const [switchErrorNote, setSwitchErrorNote] = useState<string | null>(null);

  const activePlanDef = plan ?? allPlans[0];

  const getTierPriceString = (tierId: SubscriptionTierId) => {
    if (isSelfServiceFreeTier(tierId)) {
      return currency === "INR" ? "₹0" : "$0";
    }
    return planPrice(tierId as PlanId, currency, cycle);
  };

  const handleSwitchPlan = async (tierId: SubscriptionTierId) => {
    if (!orgId) return;
    setSwitchingTierId(tierId);
    setSwitchSuccessNote(null);
    setSwitchErrorNote(null);
    try {
      // First-time free plan activation for non-admin accounts (founder_free / starter only, one-time per account)
      if (!planClaimLocked && isSelfServiceFreeTier(tierId)) {
        const res = await api.claimFreeSubscription(orgId, tierId);
        subscriptionEngine.syncFromServer(orgId, res.subscriptionTier, { cycle, currency, forceClaim: true });
      } else {
        // Locked/paid tiers or already-claimed accounts require platform admin entitlement
        await api.updateAdminTenant(orgId, { subscriptionTier: tierId });
        subscriptionEngine.syncFromServer(orgId, tierId, { cycle, currency, forceClaim: true });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["organizations"] }),
        queryClient.invalidateQueries({ queryKey: ["tokens"] }),
      ]);
      const targetPlan = allPlans.find((p) => p.id === tierId);
      const creditsText = targetPlan
        ? `, ${(targetPlan.creditsMonthly / 1000).toLocaleString()}K credits/mo`
        : "";
      setSwitchSuccessNote(
        `Switched to ${targetPlan?.name || "plan"} (${targetPlan?.websiteLimit ?? DEFAULT_SUBSCRIPTION_LIMITS.websites} ${targetPlan?.websiteLimit === 1 ? "website" : "websites"}${creditsText}). Server limits & tokens updated.`
      );
      setTimeout(() => setSwitchSuccessNote(null), 5000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (/403|forbidden|admin/i.test(msg)) {
        setSwitchErrorNote(
          tierId === "agency"
            ? "The Agency plan is currently locked. Contact support or your workspace admin to request access."
            : "Your plan is locked to this account and cannot be converted directly. Contact support to upgrade."
        );
      } else {
        setSwitchErrorNote(msg || "Could not update your workspace plan on the server.");
      }
    } finally {
      setSwitchingTierId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header */}
      <div>
        <h2 className="text-base font-bold text-brand-950">Subscription</h2>
        <p className="text-xs text-brand-500">
          Manage your workspace plan and feature limits
        </p>
      </div>

      {/* Switch Notification */}
      {switchSuccessNote && (
        <div className="rounded-xl border border-success-200 bg-success-50 p-3 text-xs text-success-800 flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 size={15} className="text-success-600 shrink-0" />
          <span className="font-semibold">{switchSuccessNote}</span>
        </div>
      )}
      {switchErrorNote && (
        <div className="rounded-xl border border-error-200 bg-error-50 p-3 text-xs text-error-700 flex items-center gap-2 animate-in fade-in">
          <AlertCircle size={15} className="text-error-600 shrink-0" />
          <span className="font-semibold">{switchErrorNote}</span>
        </div>
      )}

      {/* Current Plan Card (ChatGPT / Claude Style) */}
      <div className="rounded-2xl border border-brand-200 bg-surface-1 p-6 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-brand-400">
                Current Plan
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[11px] font-semibold text-success-700 border border-success-200">
                <span className="h-1.5 w-1.5 rounded-full bg-success-600" />
                Active
              </span>
            </div>
            <h3 className="mt-1 text-2xl font-black text-brand-950">{activePlanDef.name}</h3>
            <p className="mt-0.5 text-sm font-semibold text-brand-700">
              {getTierPriceString(activePlanDef.id)}
              <span className="text-xs font-normal text-brand-500 ml-1">
                {activePlanDef.id === "founder_free" ? "· Complimentary access through 2026" : `/ month (${cycle})`}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowPlans(!showPlans)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-signal-400 px-4 py-2 text-xs font-extrabold text-signal-ink hover:bg-signal-500 transition cursor-pointer self-start sm:self-auto shadow-2xs"
          >
            <span>{showPlans ? "Hide Plans" : "Change Plan"}</span>
            <ArrowRight size={13} />
          </button>
        </div>

        {/* Minimal Quota Summary Strip */}
        <div className="mt-5 pt-4 border-t border-brand-200/70 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-2.5">
            <span className="text-brand-500 text-[11px] block">Monitored Sites</span>
            <span className="font-mono font-bold text-sm text-brand-950">{websiteCap}</span>
          </div>
          <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-2.5">
            <span className="text-brand-500 text-[11px] block">Crawl Capacity</span>
            <span className="font-mono font-bold text-sm text-brand-950">{crawlCap.toLocaleString()} URLs</span>
          </div>
          <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-2.5">
            <span className="text-brand-500 text-[11px] block">AI Visibility</span>
            <span className="font-mono font-bold text-sm text-brand-950">{aiCyclesGranted} audits / mo</span>
          </div>
          <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-2.5">
            <span className="text-brand-500 text-[11px] block">Competitors Tracked</span>
            <span className="font-mono font-bold text-sm text-brand-950">{competitorsCap} rivals</span>
          </div>
        </div>
      </div>

      {/* Plan Options (Minimal Claude / ChatGPT 4-card comparison) */}
      {showPlans && (
        <div className="space-y-4 pt-2 animate-in fade-in duration-150">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-brand-950">Available Plans</h3>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-brand-200 bg-surface-2 p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setCurrency("INR")}
                  className={cn(
                    "rounded-md px-2.5 py-1 transition cursor-pointer",
                    currency === "INR" ? "bg-surface-1 text-brand-950 shadow-xs" : "text-brand-500"
                  )}
                >
                  ₹ INR
                </button>
                <button
                  type="button"
                  onClick={() => setCurrency("USD")}
                  className={cn(
                    "rounded-md px-2.5 py-1 transition cursor-pointer",
                    currency === "USD" ? "bg-surface-1 text-brand-950 shadow-xs" : "text-brand-500"
                  )}
                >
                  $ USD
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-brand-200 bg-surface-2 p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setCycle("monthly")}
                  className={cn(
                    "rounded-md px-2.5 py-1 transition cursor-pointer",
                    cycle === "monthly" ? "bg-surface-1 text-brand-950 shadow-xs" : "text-brand-500"
                  )}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setCycle("yearly")}
                  className={cn(
                    "rounded-md px-2.5 py-1 transition cursor-pointer",
                    cycle === "yearly" ? "bg-surface-1 text-brand-950 shadow-xs" : "text-brand-500"
                  )}
                >
                  Yearly (-20%)
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {allPlans.map((p) => {
              const isCurrent = subscription?.tierId === p.id;
              const isSwitching = switchingTierId === p.id;
              const isAgency = p.id === "agency";
              const isFreeTier = isSelfServiceFreeTier(p.id);
              const isLockedForSelfService = !isCurrent && (isAgency || !isFreeTier || planClaimLocked);
              const priceDisplay = getTierPriceString(p.id);

              return (
                <div
                  key={p.id}
                  className={cn(
                    "rounded-2xl border p-4 flex flex-col justify-between transition-all",
                    isCurrent
                      ? "border-primary-500 bg-surface-1 ring-2 ring-primary-500/20 shadow-xs"
                      : isAgency
                        ? "border-brand-200/70 bg-surface-2/50 opacity-75"
                        : "border-brand-200 bg-surface-1 hover:border-brand-300"
                  )}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                        {isFreeTier ? "Free Access" : isAgency ? "Blocked" : p.badge}
                      </span>
                      {isCurrent && (
                        <span className="rounded-full bg-primary-100 px-2 py-0.5 text-[10px] font-bold text-primary-800">
                          Current
                        </span>
                      )}
                    </div>

                    <div>
                      <h4 className="font-bold text-sm text-brand-950">{p.name}</h4>
                      <div className="mt-1 flex items-baseline gap-1">
                        <span className="text-xl font-black text-brand-950">{priceDisplay}</span>
                        <span className="text-[11px] text-brand-500">
                          {isFreeTier ? "free" : "/mo"}
                        </span>
                      </div>
                    </div>

                    <ul className="space-y-1.5 pt-2 border-t border-brand-200/70 text-xs text-brand-700">
                      <li className="flex items-center gap-1.5">
                        <Check size={12} className="text-success-600 shrink-0" />
                        <span>{p.websiteLimit} {p.websiteLimit === 1 ? "website" : "websites"}</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check size={12} className="text-success-600 shrink-0" />
                        <span>{p.crawlPageLimit.toLocaleString()} crawl pages</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check size={12} className="text-success-600 shrink-0" />
                        <span>{(p.creditsMonthly / 1_000).toLocaleString()}K credits / mo</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check size={12} className="text-success-600 shrink-0" />
                        <span>{p.competitorsLimit} rivals tracked</span>
                      </li>
                    </ul>
                  </div>

                  <div className="pt-4 mt-3 border-t border-brand-200/70">
                    {isCurrent ? (
                      <div className="flex items-center justify-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 py-1.5 text-xs font-semibold text-brand-600">
                        <CheckCircle2 size={13} className="text-success-600" />
                        <span>Current Plan</span>
                      </div>
                    ) : isLockedForSelfService ? (
                      <div className="flex items-center justify-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 py-1.5 text-xs font-semibold text-brand-500">
                        <Lock size={12} />
                        <span>{isAgency ? "Agency Blocked" : planClaimLocked ? "Locked to Account" : "Admin Only"}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(switchingTierId)}
                        onClick={() => handleSwitchPlan(p.id)}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-signal-400 py-1.5 text-xs font-bold text-signal-ink hover:bg-signal-500 transition cursor-pointer disabled:opacity-50 shadow-2xs"
                      >
                        {isSwitching ? (
                          <>
                            <Loader2 size={12} className="animate-spin" />
                            <span>Updating…</span>
                          </>
                        ) : (
                          <span>Activate Free Plan</span>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
