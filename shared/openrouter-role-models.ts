export interface OpenRouterModelFacts {
  promptUsdPerMillion: number;
  completionUsdPerMillion: number;
  reasoning: boolean;
}

interface RoleModelOption {
  id: string;
  label: string;
  contextWindow?: number;
  orgBlocked?: true;
  openRouter?: OpenRouterModelFacts;
}

export function recommendOpenRouterModel(role: string, models: readonly RoleModelOption[]) {
  const reasoningRole = role === "coder" || role === "research";
  const candidates = models.flatMap((model) => {
    const facts = model.openRouter;
    if (!facts || model.orgBlocked || (reasoningRole && !facts.reasoning)) return [];
    return [{ ...model, openRouter: facts }];
  });
  // USD per million tokens at a 4:1 input-to-output ratio.
  const cost = (model: (typeof candidates)[number]) =>
    0.8 * model.openRouter.promptUsdPerMillion + 0.2 * model.openRouter.completionUsdPerMillion;
  return candidates.sort((a, b) =>
    cost(a) - cost(b) ||
    Number(a.openRouter.reasoning) - Number(b.openRouter.reasoning) ||
    (b.contextWindow ?? 0) - (a.contextWindow ?? 0) ||
    a.id.localeCompare(b.id)
  )[0];
}
