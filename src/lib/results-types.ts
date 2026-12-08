// Shape of results/latest.json (written by eval/aggregate.ts).
export type Label = "correct" | "wrong" | "missing" | "competitor";
export type CondId = "A" | "B" | "C";

export type ConditionResult = {
  id: CondId; label: string; description: string; n: number;
  counts: Record<Label, number>;
  accuracy: number; accuracyCI: [number, number];
  wrongRate: number; wrongCI: [number, number];
  brandToolUseRate: number; avgToolCalls: number; medianLatencyMs: number; costUSD: number;
  mcpMode: string | null;
};

export type Trial = {
  trial: number; label: Label; answer: string; rationale: string; falseClaims: string[]; seededErrorIds: string[];
  toolCalls: { server: "web" | "brand"; name: string; input: unknown }[];
  sourcesRetrieved: string[];
};

export type QuestionResult = {
  id: string; category: string; text: string; gold: string; discovery: boolean;
  cells: Partial<Record<CondId, { counts: Record<Label, number>; majority: Label; n: number; trials: Trial[] }>>;
};

export type RootCause = {
  id: string; kind: string; summary: string; truth: string; sources: string[];
  byCondition: Partial<Record<CondId, number>>; questions: string[];
  staleSourceRetrievedInWrongAnswers: number | null;
  example: { questionId: string; condition: CondId; falseClaims: string[]; answer: string } | null;
};

export type Sov = { answers: number; share: Record<string, number>; mentionedIn: Record<string, number>; recommendedFirst: Record<string, number> };

export type Results = {
  status?: "pending";
  generatedAt: string; runId: string;
  config: { model: string; effort: string; trials: number; mcp: string };
  disclaimer: string;
  totals: { answers: number; costUSD: number };
  conditions: ConditionResult[];
  questions: QuestionResult[];
  rootCauses: RootCause[];
  unexplainedWrong: Partial<Record<CondId, number>>;
  shareOfVoice: Partial<Record<CondId, Sov>>;
  entities: { id: string; name: string; isBrand: boolean }[];
  audit: { n: number; agreement: number | null; kappa: number | null } | null;
};
