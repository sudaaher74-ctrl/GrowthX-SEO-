/**
 * Executive Boardroom Printable / PDF HTML Renderer for Traffic & Area Growth Blueprints.
 *
 * Uses strictly print-safe high-contrast `rgb()` ink colours on crisp white paper
 * (never dark-mode CSS variables) and embedded vector SVG charts so exports look
 * boardroom-ready in both Print-to-PDF and client preview.
 */
import type {
  AreaGrowthBlueprint,
  GoogleReport,
  GoogleReportFacts,
  WhiteLabelSettings,
} from "@/lib/api-types";

const KNOWN_DC_CITY_SET = new Set([
  "council bluffs",
  "ashburn",
  "boardman",
  "the dalles",
  "des moines",
  "flint hill",
  "lenoir",
  "boydton",
  "quincy",
  "forest city",
  "pryor",
  "coffeyville",
  "santa clara",
  "moncks corner",
  "north charleston",
  "papillion",
  "altoona",
  "new albany",
  "hillsboro",
  "prineville",
]);

function esc(v: string | number | null | undefined): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtNum(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return Math.round(v).toLocaleString("en-US");
}

function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}

function safeAccent(raw?: string | null): string {
  const c = (raw || "").trim();
  if (/^rgb\(\s*\d+,\s*\d+,\s*\d+\s*\)$/.test(c)) return c;
  if (/^#[0-9a-fA-F]{6}$/.test(c)) return c;
  return "rgb(163, 230, 53)";
}

/** Rejects raw homepage hero slogans from older cached snapshots when rendering. */
function isCleanOffering(raw: string): boolean {
  const s = (raw || "").trim();
  if (!s || s.length < 3 || s.length > 64) return false;
  if (/[.!?]/.test(s)) return false;
  if (s.split(/\s+/).length > 7) return false;
  if (/\b(you|your|yours|we|our|what's|don't|didn't|won't|can't)\b/i.test(s)) return false;
  if (/^(security\s+architecture|privacy\s+policy|terms\s+of\s+service)/i.test(s)) return false;
  return true;
}

function computeTrafficGrade(facts: GoogleReportFacts): { grade: string; label: string } {
  if (!facts.searchConsole.hasData && !facts.analytics.hasData) {
    return { grade: "—", label: "Not Measured" };
  }
  let score = 70;
  const diag = facts.diagnostics;
  if (diag) {
    if (diag.conversionTracking.status === "ACTIVE") score += 15;
    else score -= 18;
    if (diag.botAndNoise.noiseShare >= 0.25) score -= 14;
    else if (diag.botAndNoise.noiseShare >= 0.1) score -= 7;
    if (diag.attributionHealth.status === "DARK_TRAFFIC_HIGH") score -= 10;
    else if (diag.attributionHealth.status === "HEALTHY") score += 8;
    if ((diag.searchOpportunity.indexableButNotIndexed ?? 0) >= 5) score -= 10;
    if (diag.aiVisibility && diag.aiVisibility.mentionRate >= 0.2) score += 8;
  }
  const activeGaps = (facts.locationGaps ?? []).filter((g) => g.status === "ACTIVE").length;
  if (activeGaps > 0) score += 7;
  score = Math.max(25, Math.min(98, score));
  if (score >= 82) return { grade: "A", label: "Strong Foundation" };
  if (score >= 68) return { grade: "B", label: "Growing · Gaps to Close" };
  if (score >= 52) return { grade: "C", label: "Attribution & Local Gaps" };
  return { grade: "D", label: "Critical Tracking & Index Fixes" };
}

function renderBotSplitSvg(facts: GoogleReportFacts): string {
  const t = facts.traffic;
  const diag = facts.diagnostics;
  if (!t || !diag || t.sessions <= 0) return "";
  const total = t.sessions;
  const bot = Math.min(total, diag.botAndNoise.suspectedBotSessions);
  const notSet = Math.min(Math.max(0, total - bot), diag.botAndNoise.notSetCitySessions);
  const human = Math.max(0, total - bot - notSet);
  const w = 520;
  const humanW = Math.round((human / total) * w);
  const notSetW = Math.round((notSet / total) * w);
  const botW = Math.max(0, w - humanW - notSetW);

  return `
  <div class="chart-card">
    <div class="chart-title">Traffic Quality Split — Human vs. Datacenter Noise</div>
    <div class="chart-sub">Total GA4 sessions (${fmtNum(total)}) segmented by non-datacenter cities (estimated) vs. known cloud/bot hubs</div>
    <svg viewBox="0 0 520 34" width="100%" height="34" xmlns="http://www.w3.org/2000/svg" style="display:block;margin:10px 0 8px;">
      <rect x="0" y="6" width="${w}" height="20" rx="6" fill="rgb(241,245,249)"/>
      ${humanW > 0 ? `<rect x="0" y="6" width="${humanW}" height="20" rx="6" fill="rgb(16,185,129)"/>` : ""}
      ${notSetW > 0 ? `<rect x="${humanW}" y="6" width="${notSetW}" height="20" fill="rgb(148,163,184)"/>` : ""}
      ${botW > 0 ? `<rect x="${humanW + notSetW}" y="6" width="${botW}" height="20" rx="4" fill="rgb(245,158,11)"/>` : ""}
    </svg>
    <div class="legend-row">
      <span><i class="dot" style="background:rgb(16,185,129)"></i>Estimated Human: <strong>${fmtNum(human)}</strong> (${fmtPct(human / total)})</span>
      ${notSet > 0 ? `<span><i class="dot" style="background:rgb(148,163,184)"></i>(not set) City: <strong>${fmtNum(notSet)}</strong> (${fmtPct(notSet / total)})</span>` : ""}
      <span><i class="dot" style="background:rgb(245,158,11)"></i>Datacenter / Bot Hubs: <strong>${fmtNum(bot)}</strong> (${fmtPct(bot / total)})</span>
    </div>
  </div>`;
}

function renderChannelBarsSvg(facts: GoogleReportFacts): string {
  const channels = (facts.traffic?.channels ?? []).slice(0, 6);
  if (channels.length === 0) return "";
  const maxSessions = Math.max(...channels.map((c) => c.sessions), 1);
  const rowH = 30;
  const h = channels.length * rowH + 8;

  const rows = channels
    .map((c, idx) => {
      const y = idx * rowH + 4;
      const barW = Math.max(4, Math.round((c.sessions / maxSessions) * 235));
      const color = c.channel.toLowerCase().includes("organic search")
        ? "rgb(16,185,129)"
        : c.channel.toLowerCase() === "direct"
          ? "rgb(59,130,246)"
          : c.channel.toLowerCase().includes("social")
            ? "rgb(139,92,246)"
            : "rgb(100,116,139)";
      const engLabel = c.engagementRate != null ? `${fmtPct(c.engagementRate)} eng` : "";
      return `
      <g transform="translate(0,${y})">
        <text x="0" y="15" font-size="11" font-weight="600" fill="rgb(15,23,42)">${esc(c.channel.slice(0, 20))}</text>
        <rect x="132" y="4" width="235" height="14" rx="4" fill="rgb(241,245,249)"/>
        <rect x="132" y="4" width="${barW}" height="14" rx="4" fill="${color}"/>
        <text x="376" y="15" font-size="10.5" font-weight="600" fill="rgb(30,41,59)">${esc(fmtNum(c.sessions))} (${esc(fmtPct(c.share))})</text>
        ${engLabel ? `<text x="515" y="15" text-anchor="end" font-size="10" fill="rgb(71,85,105)">${esc(engLabel)}</text>` : ""}
      </g>`;
    })
    .join("");

  return `
  <div class="chart-card">
    <div class="chart-title">Acquisition Channel Mix &amp; Engagement</div>
    <div class="chart-sub">Sessions, traffic share %, and GA4 engagement rate per channel</div>
    <svg viewBox="0 0 520 ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;margin-top:8px;">
      ${rows}
    </svg>
  </div>`;
}

function renderTopCitiesSvg(facts: GoogleReportFacts): string {
  const cities = (facts.traffic?.cities ?? []).filter((c) => c.city && c.city !== "(not set)").slice(0, 8);
  if (cities.length === 0) return "";
  const maxSessions = Math.max(...cities.map((c) => c.sessions), 1);
  const targetLower = new Set((facts.business?.targetCities ?? []).map((x) => x.toLowerCase()));
  const rowH = 27;
  const h = cities.length * rowH + 8;

  const rows = cities
    .map((c, idx) => {
      const y = idx * rowH + 4;
      const barW = Math.max(4, Math.round((c.sessions / maxSessions) * 230));
      const isTarget = targetLower.has(c.city.toLowerCase());
      const isBot = !isTarget && KNOWN_DC_CITY_SET.has(c.city.toLowerCase());
      const fill = isBot ? "rgb(245,158,11)" : isTarget ? "rgb(16,185,129)" : "rgb(59,130,246)";
      const badge = isBot ? "BOT HUB" : isTarget ? "TARGET" : c.country.slice(0, 12);
      const badgeColor = isBot ? "rgb(180,83,9)" : isTarget ? "rgb(4,120,87)" : "rgb(100,116,139)";
      return `
      <g transform="translate(0,${y})">
        <text x="0" y="14" font-size="10.5" font-weight="600" fill="rgb(15,23,42)">${esc(c.city.slice(0, 19))}</text>
        <rect x="132" y="3" width="230" height="13" rx="4" fill="rgb(241,245,249)"/>
        <rect x="132" y="3" width="${barW}" height="13" rx="4" fill="${fill}"/>
        <text x="372" y="14" font-size="10.5" font-weight="600" fill="rgb(30,41,59)">${esc(fmtNum(c.sessions))}</text>
        <text x="515" y="14" text-anchor="end" font-size="9.5" font-weight="700" fill="${badgeColor}">${esc(badge)}</text>
      </g>`;
    })
    .join("");

  return `
  <div class="chart-card">
    <div class="chart-title">Top Visitor Cities — Target Demand vs. Cloud Bot Hubs</div>
    <div class="chart-sub">Amber bars mark known US cloud/datacenter cities; emerald bars mark your target markets</div>
    <svg viewBox="0 0 520 ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;margin-top:8px;">
      ${rows}
    </svg>
  </div>`;
}

function renderAreaCard(bp: AreaGrowthBlueprint): string {
  const tierClass = bp.tier === "DEFEND" ? "badge-emerald" : bp.tier === "EXPAND" ? "badge-indigo" : "badge-amber";
  return `
  <div class="card">
    <div class="card-head">
      <div>
        <div class="card-title">${esc(bp.area)}</div>
        <div class="card-sub">${esc(bp.currentSignal)}</div>
      </div>
      <span class="badge ${tierClass}">${esc(bp.tier)}</span>
    </div>
    ${bp.businessFit ? `<p class="body-p">${esc(bp.businessFit)}</p>` : ""}
    ${
      bp.microLocalities.length > 0
        ? `<div class="chip-group"><span class="chip-label">Priority Micro-Localities / Hubs:</span>${bp.microLocalities.map((m) => `<span class="chip chip-geo">${esc(m)}</span>`).join("")}</div>`
        : ""
    }
    ${
      bp.targetKeywords.length > 0
        ? `<div class="chip-group"><span class="chip-label">High-Intent Local Keywords:</span>${bp.targetKeywords.map((k) => `<span class="chip chip-kw">${esc(k)}</span>`).join("")}</div>`
        : ""
    }
    <div class="spec-box">
      <div class="spec-title">Ready-to-Publish Local Landing Page Spec</div>
      <div class="spec-grid">
        <div><span class="k">URL Slug:</span> <code>${esc(bp.landingPageBlueprint.urlSlug)}</code></div>
        ${bp.landingPageBlueprint.h1 ? `<div><span class="k">H1:</span> ${esc(bp.landingPageBlueprint.h1)}</div>` : ""}
        ${bp.landingPageBlueprint.titleTag ? `<div><span class="k">SEO Title:</span> ${esc(bp.landingPageBlueprint.titleTag)}</div>` : ""}
        ${bp.landingPageBlueprint.metaDescription ? `<div><span class="k">Meta Description:</span> ${esc(bp.landingPageBlueprint.metaDescription)}</div>` : ""}
      </div>
      ${
        bp.landingPageBlueprint.mustIncludeProof.length > 0
          ? `<ul class="compact-list">${bp.landingPageBlueprint.mustIncludeProof.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`
          : ""
      }
    </div>
    <div class="area-footer">
      ${bp.acquisitionChannels.length > 0 ? `<div><strong>Acquisition Mix:</strong> ${esc(bp.acquisitionChannels.join(" · "))}</div>` : ""}
      ${bp.firstActionThisWeek ? `<div class="first-action"><strong>Ship This Week:</strong> ${esc(bp.firstActionThisWeek)}</div>` : ""}
    </div>
  </div>`;
}

export function renderTrafficExecutivePrintHtml(
  report: GoogleReport,
  whiteLabel?: WhiteLabelSettings | null,
): string {
  const { facts, analysis: a } = report;
  const isWl = Boolean(whiteLabel?.whiteLabelEnabled && whiteLabel?.agencyName);
  const brandName = isWl ? whiteLabel!.agencyName! : "Reigel AI SEO";
  const accent = safeAccent(isWl ? whiteLabel?.brandColor : null);
  const site = facts.site || facts.business?.businessName || "Website";
  const dateLabel = report.generatedAt.slice(0, 10);
  const grade = computeTrafficGrade(facts);

  const diag = facts.diagnostics;
  const clicksKpi = facts.kpis.find((k) => k.source === "GSC" && k.label.toLowerCase().includes("click"));
  const impKpi = facts.kpis.find((k) => k.source === "GSC" && k.label.toLowerCase().includes("impression"));
  const posKpi = facts.kpis.find((k) => k.source === "GSC" && k.label.toLowerCase().includes("position"));
  const engKpi = facts.kpis.find((k) => k.source === "GA4" && k.label.toLowerCase().includes("engagement"));

  const totalSessions = facts.traffic?.sessions ?? null;
  const humanSessions = diag ? diag.botAndNoise.estimatedHumanSessions : totalSessions;
  const keyEvents = facts.traffic?.keyEvents ?? null;
  const aiVis = diag?.aiVisibility;

  const rawOfferings = a?.businessStrategy?.cleanOfferings?.length
    ? a.businessStrategy.cleanOfferings
    : (facts.business?.offerings ?? []).filter(isCleanOffering);
  const offerings = rawOfferings.length
    ? rawOfferings.slice(0, 6)
    : facts.business?.industry
      ? [facts.business.industry]
      : [];

  const areaBlueprints = a?.areaGrowthBlueprints ?? [];
  const priorities = a?.priorities ?? [];
  const channels = a?.marketingStrategy?.channels ?? [];
  const plan = a?.plan ?? [];
  const playbook = a?.playbook;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Traffic &amp; Area Growth Blueprint — ${esc(site)}</title>
<style>
@page { size: A4; margin: 13mm 12mm 15mm 12mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body {
  margin: 0;
  padding: 18px;
  background: rgb(255, 255, 255);
  color: rgb(15, 23, 42);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 11.5px;
  line-height: 1.52;
}
.page-wrap { max-width: 820px; margin: 0 auto; }
@media print { body { padding: 0; } .page-wrap { max-width: none; } }

.masthead {
  background: rgb(15, 23, 42);
  color: rgb(248, 250, 252);
  border-radius: 12px;
  padding: 20px 22px 18px;
  border-top: 4px solid ${accent};
  margin-bottom: 16px;
}
.masthead-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
.brand-eyebrow {
  display: inline-flex; align-items: center; gap: 8px;
  font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em;
  color: ${accent};
}
.brand-logo { height: 24px; max-width: 110px; object-fit: contain; border-radius: 4px; background: rgb(255,255,255); padding: 2px 5px; }
.masthead h1 { margin: 6px 0 4px; font-size: 21px; line-height: 1.2; font-weight: 800; color: rgb(255,255,255); }
.masthead-meta { font-size: 11px; color: rgb(203, 213, 225); }
.grade-box {
  min-width: 118px; text-align: center;
  background: rgba(255,255,255,0.08);
  border: 1px solid rgba(255,255,255,0.16);
  border-radius: 10px; padding: 8px 12px;
}
.grade-letter { font-size: 24px; font-weight: 900; line-height: 1.1; color: ${accent}; }
.grade-lbl { font-size: 9.5px; color: rgb(226,232,240); margin-top: 2px; font-weight: 600; }

h2.sec-title {
  font-size: 14px; font-weight: 800; color: rgb(15, 23, 42);
  margin: 20px 0 10px; padding-bottom: 5px;
  border-bottom: 2px solid rgb(226, 232, 240);
  display: flex; align-items: center; justify-content: space-between;
  break-after: avoid;
}
.sec-tag { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: rgb(100, 116, 139); }

.exec-box {
  background: rgb(248, 250, 252);
  border: 1px solid rgb(226, 232, 240);
  border-left: 4px solid rgb(15, 23, 42);
  border-radius: 8px;
  padding: 12px 15px;
  margin-bottom: 14px;
  break-inside: avoid;
}
.exec-box h3 { margin: 0 0 4px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.07em; color: rgb(71, 85, 105); }
.exec-box p { margin: 0; font-size: 12px; color: rgb(15, 23, 42); }

.kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
.kpi-card {
  background: rgb(255,255,255);
  border: 1px solid rgb(226, 232, 240);
  border-radius: 9px;
  padding: 10px 12px;
  break-inside: avoid;
}
.kpi-card.alert { border-color: rgb(252, 165, 165); background: rgb(254, 242, 242); }
.kpi-label { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: rgb(100, 116, 139); }
.kpi-val { font-size: 20px; font-weight: 800; color: rgb(15, 23, 42); margin: 3px 0 2px; line-height: 1.15; }
.kpi-sub { font-size: 10px; color: rgb(71, 85, 105); }

.chart-card {
  background: rgb(255,255,255);
  border: 1px solid rgb(226, 232, 240);
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 12px;
  break-inside: avoid;
}
.chart-title { font-size: 12px; font-weight: 700; color: rgb(15, 23, 42); }
.chart-sub { font-size: 10px; color: rgb(100, 116, 139); margin-top: 1px; }
.legend-row { display: flex; flex-wrap: wrap; gap: 14px; font-size: 10.5px; color: rgb(51, 65, 85); }
.dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; vertical-align: middle; }

.card {
  background: rgb(255,255,255);
  border: 1px solid rgb(226, 232, 240);
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 10px;
  break-inside: avoid;
}
.card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; margin-bottom: 6px; }
.card-title { font-size: 13px; font-weight: 800; color: rgb(15, 23, 42); }
.card-sub { font-size: 10.5px; color: rgb(71, 85, 105); margin-top: 1px; }
.body-p { margin: 4px 0 8px; color: rgb(30, 41, 59); }

.badge {
  display: inline-block; padding: 2px 8px; border-radius: 999px;
  font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; white-space: nowrap;
}
.badge-emerald { background: rgb(209, 250, 229); color: rgb(6, 95, 70); }
.badge-amber { background: rgb(254, 243, 199); color: rgb(146, 64, 14); }
.badge-rose { background: rgb(254, 226, 226); color: rgb(153, 27, 27); }
.badge-indigo { background: rgb(224, 231, 255); color: rgb(55, 48, 163); }
.badge-slate { background: rgb(241, 245, 249); color: rgb(51, 65, 85); }

.chip-group { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin: 6px 0; }
.chip-label { font-size: 10px; font-weight: 700; color: rgb(71, 85, 105); margin-right: 3px; }
.chip { display: inline-block; padding: 2px 7px; border-radius: 5px; font-size: 10px; font-weight: 600; }
.chip-geo { background: rgb(236, 253, 245); color: rgb(6, 95, 70); border: 1px solid rgb(167, 243, 208); }
.chip-kw { background: rgb(248, 250, 252); color: rgb(30, 41, 59); border: 1px solid rgb(203, 213, 225); }

.spec-box {
  background: rgb(248, 250, 252);
  border: 1px solid rgb(226, 232, 240);
  border-radius: 8px;
  padding: 9px 11px;
  margin-top: 8px;
}
.spec-title { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: rgb(71, 85, 105); margin-bottom: 5px; }
.spec-grid { display: grid; gap: 3px; font-size: 11px; color: rgb(15, 23, 42); }
.spec-grid .k { font-weight: 700; color: rgb(51, 65, 85); }
.area-footer { margin-top: 8px; padding-top: 7px; border-top: 1px dashed rgb(226, 232, 240); font-size: 10.5px; color: rgb(51, 65, 85); display: grid; gap: 3px; }
.first-action { color: rgb(15, 23, 42); }

.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }

code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 10px;
  background: rgb(241, 245, 249);
  color: rgb(15, 23, 42);
  padding: 1px 5px;
  border-radius: 4px;
  word-break: break-all;
}
pre.asset-code {
  margin: 6px 0 0;
  padding: 9px 11px;
  background: rgb(15, 23, 42);
  color: rgb(241, 245, 249);
  border-radius: 7px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  line-height: 1.48;
  white-space: pre-wrap;
  word-break: break-word;
}
table.data-table { width: 100%; border-collapse: collapse; font-size: 10.5px; margin: 8px 0 12px; }
table.data-table th {
  background: rgb(241, 245, 249);
  color: rgb(30, 41, 59);
  text-align: left;
  padding: 6px 8px;
  font-weight: 700;
  border-bottom: 1.5px solid rgb(203, 213, 225);
}
table.data-table td {
  padding: 6px 8px;
  border-bottom: 1px solid rgb(226, 232, 240);
  color: rgb(15, 23, 42);
  vertical-align: top;
}
table.data-table td.num, table.data-table th.num { text-align: right; white-space: nowrap; }

ul.compact-list, ol.compact-list { margin: 5px 0 0; padding-left: 17px; color: rgb(30, 41, 59); }
ul.compact-list li, ol.compact-list li { margin-bottom: 3px; }

.evidence-strip {
  background: rgb(248, 250, 252);
  border-left: 3px solid rgb(100, 116, 139);
  padding: 5px 9px;
  font-size: 10.5px;
  color: rgb(51, 65, 85);
  margin: 6px 0;
  border-radius: 0 5px 5px 0;
}
.measure-strip { margin-top: 6px; font-size: 10.5px; color: rgb(4, 120, 87); font-weight: 600; }

.doc-footer {
  margin-top: 22px;
  padding-top: 10px;
  border-top: 1.5px solid rgb(226, 232, 240);
  display: flex;
  justify-content: space-between;
  font-size: 9.5px;
  color: rgb(100, 116, 139);
}
</style>
</head>
<body>
<div class="page-wrap">

  <div class="masthead">
    <div class="masthead-top">
      <div>
        <div class="brand-eyebrow">
          ${isWl && whiteLabel?.logoUrl ? `<img class="brand-logo" src="${esc(whiteLabel.logoUrl)}" alt="${esc(brandName)}" />` : ""}
          <span>${esc(brandName)} · Growth Intelligence Blueprint</span>
        </div>
        <h1>Traffic &amp; Area Growth Blueprint: ${esc(site)}</h1>
        <div class="masthead-meta">
          Last ${facts.days} days · Generated ${esc(dateLabel)}
          ${facts.business?.industry ? ` · ${esc(facts.business.industry)}` : ""}
          ${facts.business?.targetCities?.length ? ` · Target Markets: ${esc(facts.business.targetCities.join(", "))}` : ""}
        </div>
        ${isWl && whiteLabel?.contactLine ? `<div class="masthead-meta" style="margin-top:3px;">${esc(whiteLabel.contactLine)}</div>` : ""}
      </div>
      <div class="grade-box">
        <div class="grade-letter">${esc(grade.grade)}</div>
        <div class="grade-lbl">${esc(grade.label)}</div>
      </div>
    </div>
  </div>

  ${
    a?.executiveSummary
      ? `<div class="exec-box">
          <h3>Executive Verdict</h3>
          <p>${esc(a.executiveSummary)}</p>
        </div>`
      : ""
  }

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="kpi-label">Est. Human Sessions</div>
      <div class="kpi-val">${esc(fmtNum(humanSessions))}</div>
      <div class="kpi-sub">${
        totalSessions != null && diag && diag.botAndNoise.suspectedBotSessions > 0
          ? `${fmtNum(totalSessions)} raw · ${fmtPct(diag.botAndNoise.noiseShare)} bot noise`
          : `Total GA4 sessions (${facts.days}d)`
      }</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Google Search Clicks</div>
      <div class="kpi-val">${esc(clicksKpi ? fmtNum(clicksKpi.value) : "—")}</div>
      <div class="kpi-sub">${esc(clicksKpi?.change ? `${clicksKpi.change} vs prior ${facts.days}d` : "Search Console organic")}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Impressions &amp; Avg Pos</div>
      <div class="kpi-val">${esc(impKpi ? fmtNum(impKpi.value) : "—")}</div>
      <div class="kpi-sub">Avg rank: ${posKpi?.value != null ? `#${posKpi.value.toFixed(1)}` : "not measured"}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Engagement Rate</div>
      <div class="kpi-val">${esc(engKpi?.value != null ? fmtPct(engKpi.value) : fmtPct(facts.traffic?.engagementRate))}</div>
      <div class="kpi-sub">GA4 engaged sessions share</div>
    </div>
    <div class="kpi-card${keyEvents == null || keyEvents === 0 ? " alert" : ""}">
      <div class="kpi-label">Conversions (Key Events)</div>
      <div class="kpi-val">${keyEvents == null ? "Not Set" : esc(fmtNum(keyEvents))}</div>
      <div class="kpi-sub">${keyEvents == null || keyEvents === 0 ? "Action needed: tracking blind spot" : "Measured GA4 conversions"}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">AI Search Citations</div>
      <div class="kpi-val">${aiVis ? esc(fmtPct(aiVis.mentionRate)) : "—"}</div>
      <div class="kpi-sub">${aiVis ? `${aiVis.brandMentions} of ${aiVis.answersMeasured} AI answers` : "Run AI Visibility scan"}</div>
    </div>
  </div>

  ${renderBotSplitSvg(facts)}
  ${renderChannelBarsSvg(facts)}
  ${renderTopCitiesSvg(facts)}

  ${
    a?.businessStrategy
      ? `<h2 class="sec-title">Business-Tailored Growth Strategy <span class="sec-tag">${esc(a.businessStrategy.businessType)}</span></h2>
        <div class="card">
          ${
            offerings.length > 0
              ? `<div class="chip-group" style="margin-top:0;"><span class="chip-label">Core Commercial Offerings:</span>${offerings.map((o) => `<span class="chip chip-geo">${esc(o)}</span>`).join("")}</div>`
              : ""
          }
          <div class="grid-2" style="margin-top:8px;">
            <div>
              <div class="spec-title">Ideal Customer Profile</div>
              <p class="body-p">${esc(a.businessStrategy.idealCustomerProfile)}</p>
            </div>
            <div>
              <div class="spec-title">North Star Metric &amp; Unfair Advantage</div>
              <p class="body-p"><strong>North Star:</strong> ${esc(a.businessStrategy.northStarMetric)}</p>
              <p class="body-p" style="margin-bottom:0;">${esc(a.businessStrategy.unfairAdvantage)}</p>
            </div>
          </div>
          ${
            a.businessStrategy.revenueLevers.length > 0
              ? `<div class="grid-3" style="margin-top:10px;">
                  ${a.businessStrategy.revenueLevers
                    .map(
                      (l) => `<div class="spec-box" style="margin-top:0;">
                        <div style="display:flex;justify-content:space-between;gap:6px;align-items:center;">
                          <strong style="font-size:11px;color:rgb(15,23,42);">${esc(l.lever)}</strong>
                          <span class="badge badge-slate">${esc(l.timeframe)}</span>
                        </div>
                        <p class="body-p" style="font-size:10.5px;margin:4px 0 0;">${esc(l.mechanism)}</p>
                      </div>`,
                    )
                    .join("")}
                </div>`
              : ""
          }
        </div>`
      : ""
  }

  ${
    areaBlueprints.length > 0
      ? `<h2 class="sec-title">Area &amp; Geography Growth Blueprints <span class="sec-tag">${areaBlueprints.length} Target &amp; Expansion Markets</span></h2>
        ${areaBlueprints.map(renderAreaCard).join("")}`
      : facts.locationGaps && facts.locationGaps.length > 0
        ? `<h2 class="sec-title">Target City &amp; Market Traffic Plan <span class="sec-tag">${facts.locationGaps.length} Markets</span></h2>
          ${facts.locationGaps
            .map(
              (g) => `<div class="card">
                <div class="card-head">
                  <div>
                    <div class="card-title">${esc(g.location)}</div>
                    <div class="card-sub">${fmtNum(g.searchClicks)} search clicks · ${fmtNum(g.searchImpressions)} impressions · ${fmtNum(g.sessions)} GA4 sessions</div>
                  </div>
                  <span class="badge ${g.status === "ACTIVE" ? "badge-emerald" : "badge-amber"}">${esc(g.status.replace(/_/g, " "))}</span>
                </div>
                <p class="body-p">${esc(g.finding)}</p>
                <p class="body-p"><strong>Plan:</strong> ${esc(g.plan)}</p>
                ${g.recommendedSteps.length ? `<ol class="compact-list">${g.recommendedSteps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
              </div>`,
            )
            .join("")}`
        : ""
  }

  ${
    diag
      ? `<h2 class="sec-title">Traffic Quality, Bot Audit &amp; Ready-to-Use UTMs <span class="sec-tag">Attribution Hygiene</span></h2>
        <div class="grid-3" style="margin-bottom:10px;">
          <div class="card" style="margin-bottom:0;">
            <div class="spec-title">Datacenter / Bot Noise</div>
            <p class="body-p" style="font-size:10.5px;margin-bottom:0;">${esc(diag.botAndNoise.diagnosis)}</p>
          </div>
          <div class="card" style="margin-bottom:0;">
            <div class="spec-title">Conversion Tracking</div>
            <p class="body-p" style="font-size:10.5px;margin-bottom:0;">${esc(diag.conversionTracking.diagnosis)}</p>
          </div>
          <div class="card" style="margin-bottom:0;">
            <div class="spec-title">Channel Attribution</div>
            <p class="body-p" style="font-size:10.5px;margin-bottom:0;">${esc(diag.attributionHealth.diagnosis)}</p>
          </div>
        </div>
        ${
          diag.attributionHealth.utmTemplates.length > 0
            ? `<div class="card">
                <div class="spec-title">Copy-Ready UTM Links (Underscores Preserved)</div>
                <table class="data-table" style="margin-bottom:0;">
                  <thead><tr><th>Placement</th><th>Channel</th><th>Tracked URL</th></tr></thead>
                  <tbody>
                    ${diag.attributionHealth.utmTemplates
                      .map((u) => `<tr><td><strong>${esc(u.label)}</strong></td><td>${esc(u.channel)}</td><td><code>${esc(u.url)}</code></td></tr>`)
                      .join("")}
                  </tbody>
                </table>
              </div>`
            : ""
        }`
      : ""
  }

  ${
    channels.length > 0
      ? `<h2 class="sec-title">Marketing Strategy by Channel <span class="sec-tag">Acquisition Diversification</span></h2>
        ${a?.marketingStrategy?.summary ? `<p class="body-p">${esc(a.marketingStrategy.summary)}</p>` : ""}
        <div class="grid-2">
          ${channels
            .map((c) => {
              const cls = c.verdict === "fix" ? "badge-rose" : c.verdict === "grow" ? "badge-emerald" : c.verdict === "start" ? "badge-indigo" : "badge-slate";
              return `<div class="card" style="margin-bottom:0;">
                <div class="card-head">
                  <div><div class="card-title">${esc(c.channel)}</div><div class="card-sub">Share: ${esc(c.share)}</div></div>
                  <span class="badge ${cls}">${esc(c.verdict)}</span>
                </div>
                ${c.whatWeSee ? `<p class="body-p" style="font-size:10.5px;"><strong>What we see:</strong> ${esc(c.whatWeSee)}</p>` : ""}
                ${c.strategy ? `<p class="body-p" style="font-size:10.5px;"><strong>Strategy:</strong> ${esc(c.strategy)}</p>` : ""}
                ${c.actions.length ? `<ol class="compact-list">${c.actions.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : ""}
              </div>`;
            })
            .join("")}
        </div>`
      : ""
  }

  ${
    priorities.length > 0
      ? `<h2 class="sec-title">Priority Execution Queue <span class="sec-tag">Ranked by Impact &amp; Speed</span></h2>
        ${priorities
          .map((p) => {
            const pCls = p.priority === "high" ? "badge-rose" : p.priority === "medium" ? "badge-amber" : "badge-slate";
            const eCls = p.effort === "low" ? "badge-emerald" : p.effort === "medium" ? "badge-amber" : "badge-slate";
            return `<div class="card">
              <div class="card-head">
                <div class="card-title">${p.rank}. ${esc(p.title)}</div>
                <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
                  <span class="badge badge-slate">${esc(p.platform)}</span>
                  <span class="badge ${pCls}">${esc(p.priority)} priority</span>
                  <span class="badge ${eCls}">${esc(p.effort)} effort</span>
                </div>
              </div>
              ${p.evidence ? `<div class="evidence-strip"><strong>Evidence:</strong> ${esc(p.evidence)}</div>` : ""}
              ${p.whyItMatters ? `<p class="body-p">${esc(p.whyItMatters)}</p>` : ""}
              ${p.steps.length ? `<ol class="compact-list">${p.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
              ${p.measureBy ? `<div class="measure-strip">Measure success by: ${esc(p.measureBy)}</div>` : ""}
            </div>`;
          })
          .join("")}`
      : ""
  }

  ${
    facts.strikingDistance.length > 0
      ? `<h2 class="sec-title">Striking-Distance Search Opportunities <span class="sec-tag">Positions 4–20</span></h2>
        <table class="data-table">
          <thead><tr><th>Query</th><th class="num">Position</th><th class="num">Impressions</th><th class="num">Clicks</th><th class="num">CTR</th></tr></thead>
          <tbody>
            ${facts.strikingDistance
              .slice(0, 12)
              .map(
                (q) =>
                  `<tr><td><strong>${esc(q.key)}</strong></td><td class="num">#${q.position.toFixed(1)}</td><td class="num">${fmtNum(q.impressions)}</td><td class="num">${fmtNum(q.clicks)}</td><td class="num">${fmtPct(q.ctr)}</td></tr>`,
              )
              .join("")}
          </tbody>
        </table>`
      : ""
  }

  ${
    plan.length > 0
      ? `<h2 class="sec-title">4-Week Execution Sprint <span class="sec-tag">Week-by-Week Action Plan</span></h2>
        <div class="grid-2">
          ${plan
            .map(
              (w) => `<div class="card" style="margin-bottom:0;">
                <div class="card-title" style="font-size:12px;">${esc(w.week)}</div>
                <ul class="compact-list">${w.actions.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
              </div>`,
            )
            .join("")}
        </div>`
      : ""
  }

  ${
    playbook?.possibilities?.length
      ? `<h2 class="sec-title">Modeled 30 / 60 / 90-Day Growth Scenarios <span class="sec-tag">Directional · Grounded in Baseline</span></h2>
        <div class="grid-3">
          ${playbook.possibilities
            .map((sc) => {
              const cls = sc.tier === "aggressive" ? "badge-indigo" : sc.tier === "realistic" ? "badge-emerald" : "badge-slate";
              return `<div class="card" style="margin-bottom:0;">
                <div class="card-head">
                  <span class="badge ${cls}">${esc(sc.tier)} · ${esc(sc.timeframe)}</span>
                </div>
                <div class="card-title" style="font-size:12px;margin-bottom:4px;">${esc(sc.headline)}</div>
                <p class="body-p" style="font-size:10.5px;">${esc(sc.expectedOutcome)}</p>
                ${sc.unlocksBy.length ? `<div class="spec-title" style="margin-top:6px;">Unlocked By</div><ul class="compact-list">${sc.unlocksBy.map((u) => `<li>${esc(u)}</li>`).join("")}</ul>` : ""}
              </div>`;
            })
            .join("")}
        </div>`
      : ""
  }

  ${
    playbook?.roadmap90Day?.length
      ? `<h2 class="sec-title">90-Day Growth Roadmap — Owner vs. Developer Split <span class="sec-tag">Execution Accountability</span></h2>
        ${playbook.roadmap90Day
          .map(
            (m) => `<div class="card">
              <div class="card-head">
                <div class="card-title">${esc(m.phase)}</div>
              </div>
              ${m.goal ? `<p class="body-p"><strong>Milestone Goal:</strong> ${esc(m.goal)}</p>` : ""}
              <div class="grid-2">
                <div class="spec-box" style="margin-top:0;">
                  <div class="spec-title">Business Owner / Marketing Tasks</div>
                  <ul class="compact-list">${m.ownerTasks.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
                </div>
                <div class="spec-box" style="margin-top:0;">
                  <div class="spec-title">Developer / Fix Engine Tasks</div>
                  <ul class="compact-list">${m.developerTasks.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
                </div>
              </div>
              ${m.kpiTarget ? `<div class="measure-strip">Checkpoint KPI: ${esc(m.kpiTarget)}</div>` : ""}
            </div>`,
          )
          .join("")}`
      : ""
  }

  ${
    playbook?.readyToUseAssets?.length
      ? `<h2 class="sec-title">Copy-Paste Growth Kit <span class="sec-tag">Ready to Publish Today</span></h2>
        ${playbook.readyToUseAssets
          .map(
            (asset) => `<div class="card">
              <div class="card-head">
                <div>
                  <div class="card-title" style="font-size:12px;">${esc(asset.title)}</div>
                  <div class="card-sub">Target: ${esc(asset.targetUrlOrChannel)}</div>
                </div>
                <span class="badge badge-indigo">${esc(asset.kind.replace(/_/g, " "))}</span>
              </div>
              <pre class="asset-code">${esc(asset.copyText)}</pre>
              ${asset.usageNote ? `<p class="body-p" style="font-size:10px;color:rgb(71,85,105);margin:6px 0 0;"><strong>How to deploy:</strong> ${esc(asset.usageNote)}</p>` : ""}
            </div>`,
          )
          .join("")}`
      : ""
  }

  <div class="grid-2" style="margin-top:12px;">
    ${
      a?.quickWins?.length
        ? `<div class="card" style="margin-bottom:0;">
            <div class="spec-title">Quick Wins (Under 1 Hour)</div>
            <ul class="compact-list">${a.quickWins.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>
          </div>`
        : ""
    }
    ${
      a?.dataGaps?.length
        ? `<div class="card" style="margin-bottom:0;">
            <div class="spec-title">Measurement Gaps to Unlock</div>
            <ul class="compact-list">${a.dataGaps.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>
          </div>`
        : ""
    }
  </div>

  <div class="doc-footer">
    <div>${esc(isWl && whiteLabel?.footerText ? whiteLabel.footerText : `${brandName} · Confidential Traffic & Area Growth Blueprint for ${site}`)}</div>
    <div>Generated ${esc(dateLabel)}</div>
  </div>

</div>
</body>
</html>`;
}
