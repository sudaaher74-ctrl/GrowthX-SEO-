"use client";

import { useState } from "react";
import { Check, Copy, Search } from "lucide-react";
import { ActionButton, Panel, Pill } from "@/components/ui/console";
import { AlmostWinningPanel, MeasuredBadge, SearchConnectNote } from "@/components/content/search-numbers";
import type { ContentIdeas } from "@/lib/api-client";
import { keywordsText } from "@/lib/content-ideas";

/**
 * "Words your customers search for", the part of a report that shows the real
 * phrases customers type into Google and which page to use them on.
 *
 * Where a phrase is one of the searches the site already appears in, it carries
 * Google's own numbers from Search Console; every other phrase is labelled a
 * suggestion. The searches the site almost wins are listed first.
 */
export function ContentIdeasPanels({
  ideas,
  error,
}: {
  projectId?: string;
  /** Undefined on a report written before suggestions existed. */
  ideas: ContentIdeas | null | undefined;
  error?: string | null;
}) {
  const [copied, setCopied] = useState(false);

  if (ideas === undefined) {
    return (
      <Panel title="Words your customers search for" padded>
        <p className="text-[12.5px] text-brand-600">
          Create a new report to get the words your customers search for, grounded in your website and Search Console.
        </p>
      </Panel>
    );
  }
  if (!ideas || !ideas.keywords.length) {
    return (
      <Panel title="Words your customers search for" padded>
        <p className="text-[12.5px] text-brand-600">{error ?? "No keyword suggestions this time. Create the report again to retry."}</p>
      </Panel>
    );
  }

  const search = ideas.search;
  const measuredOn = search?.status === "OK";
  const anyMeasured = ideas.keywords.some((k) => k.measured);
  const copyKeywords = async () => {
    try {
      await navigator.clipboard.writeText(keywordsText(ideas));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard blocked: the phrases are on screen to select by hand.
    }
  };

  return (
    <>
      <SearchConnectNote status={search?.status} />

      {measuredOn && search && <AlmostWinningPanel searches={search.almostWinning} days={search.days} />}

      {ideas.keywords.length > 0 && (
        <Panel
          title="Words your customers search for"
          subtitle={
            anyMeasured
              ? `Use these phrases in your page titles, headings and text. Green numbers come directly from your Google Search Console${search ? ` (last ${search.days} days)` : ""}; the rest are ideas grounded in your website pages.`
              : "Use these phrases in your page titles, headings and text so Google shows you when people search for them. Grounded in your website pages."
          }
          actions={
            <ActionButton icon={copied ? <Check size={12} className="text-success-600" /> : <Copy size={12} />} onClick={copyKeywords}>
              {copied ? "Copied" : "Copy all"}
            </ActionButton>
          }
        >
          <ul className="divide-y">
            {ideas.keywords.map((k) => (
              <li key={k.phrase} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
                <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-semibold text-brand-950 sm:w-64">
                  <Search size={13} className="shrink-0 text-primary-600" />
                  {k.phrase}
                </span>
                <span className="min-w-0 flex-1 text-[12.5px] text-brand-600">
                  {k.why}
                  {measuredOn && (
                    <span className="mt-1 block">
                      <MeasuredBadge measured={k.measured} days={search?.days} />
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-[11.5px]">
                  {k.usePage ? (
                    <span className="text-brand-500">
                      Use on <span className="font-medium text-brand-800">{k.usePage}</span>
                    </span>
                  ) : (
                    <Pill tone="info">Needs a new page</Pill>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
