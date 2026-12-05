import { acquireSameOriginBridgeToken, getApiBase } from "@/lib/api-client";

function isCrossHostApi(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URL(getApiBase()).hostname !== window.location.hostname;
  } catch {
    return false;
  }
}

/** Creates the server-bound OAuth transaction and returns GitHub's authorize URL. */
export async function getGitHubAuthorizationUrl(projectId: string): Promise<string> {
  const send = async (bearerToken: string | null) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    return fetch("/api/github/oauth", {
      method: "POST",
      credentials: "same-origin",
      headers,
      body: JSON.stringify({ action: "init_web_oauth", projectId }),
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
  };

  let token = isCrossHostApi() ? await acquireSameOriginBridgeToken(false) : null;
  let response = await send(token);
  if (response.status === 401) {
    const freshToken = await acquireSameOriginBridgeToken(true);
    if (freshToken) {
      token = freshToken;
      response = await send(token);
    }
  }

  const data = (await response.json().catch(() => ({}))) as {
    authorizeUrl?: string;
    error?: string;
  };
  if (!response.ok || !data.authorizeUrl) {
    throw new Error(data.error || "Could not start GitHub authorization. Please try again.");
  }
  return data.authorizeUrl;
}
