import { describe, expect, it } from "vitest";
import { openRouterModelFacts } from "../server/drivers/openrouter-free.ts";
import { recommendOpenRouterModel } from "./openrouter-role-models.ts";

function catalogModel(id: string, prompt: string, completion: string, parameters: string[], freeTier = false) {
  return {
    id,
    label: id,
    openRouter: openRouterModelFacts({
      id,
      pricing: { prompt, completion, request: "0" },
      supported_parameters: parameters,
    }, freeTier),
  };
}

describe("OpenRouter role recommendations", () => {
  const free = catalogModel("vendor/routine:free", "0", "0", ["tools"]);
  const reasoning = catalogModel("vendor/reasoning", "0.000001", "0.000002", ["tools", "reasoning"]);
  const expensive = catalogModel("vendor/expensive", "0.000008", "0.00001", ["tools", "reasoning"]);
  const blocked = {
    ...catalogModel("vendor/blocked:free", "0", "0", ["tools", "reasoning"]),
    orgBlocked: true as const,
  };
  const noTools = catalogModel("vendor/chat:free", "0", "0", ["reasoning"]);

  it("chooses by role capability and price and excludes blocked and tool-less models", () => {
    const options = [expensive, free, reasoning, blocked, noTools];
    expect(recommendOpenRouterModel("inbox", options)?.id).toBe(free.id);
    expect(recommendOpenRouterModel("coder", options)?.id).toBe(reasoning.id);
    expect(recommendOpenRouterModel("research", options)?.openRouter).toEqual({
      promptUsdPerMillion: 1, completionUsdPerMillion: 2, reasoning: true,
    });
    expect(recommendOpenRouterModel("research", [free, blocked, noTools])).toBeUndefined();
  });

  it("excludes paid models and unpriced routers for free-tier keys", () => {
    const paid = catalogModel("vendor/paid", "0.000001", "0.000002", ["tools", "reasoning"], true);
    const router = catalogModel("openrouter/free", "0", "0", ["tools"], true);
    const freeTier = catalogModel(free.id, "0", "0", ["tools"], true);
    expect(paid.openRouter).toBeUndefined();
    expect(router.openRouter).toBeUndefined();
    expect(recommendOpenRouterModel("ops", [paid, router, freeTier])?.id).toBe(free.id);
  });
});
