import type { Page } from "@playwright/test";

// These journeys exercise an existing subscriber who has finished onboarding.
export async function seedSubscribedWorkspace(page: Page, organizationId = "org_test", tierId: "growth" | "agency" = "growth") {
  await page.addInitScript(({id, tierId}) => {
    localStorage.setItem("reigel_tour_completed", "true");
    localStorage.setItem("growthx_subscription_claim_" + id, JSON.stringify({
      tierId, tierName: tierId === "agency" ? "Agency" : "Growth", status: "active", billingCycle: "monthly", currency: "INR",
    }));
  }, {id: organizationId, tierId});
}
