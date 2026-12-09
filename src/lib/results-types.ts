// Shape of results/latest.json (written by eval/aggregate.ts).
export type Label = "correct" | "wrong" | "missing" | "competitor";
export type CondId = "A" | "B" | "C";

export type ConditionResult = {
  id: CondId; label: string; description: string; n: number;
  counts: Record<Label, number>;
  accuracy: number; accuracyCI: [number, number]; accuracyCIMethod: string;
  wrongRate: number; wrongCI: [number, number]; wrongCIMethod: string;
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
  staleClaimOn: "brand" | "third_party"; brandPage: "stale" | "silent" | "current"; brandPageNote: string;
  byCondition: Partial<Record<CondId, number>>; nonAnswersByCondition: Partial<Record<CondId, number>>; questions: string[];
  staleSourceRetrievedInWrongAnswers: number | null;
  seenInB: number; correctWhenSeenB: number; flaggedInB: number;
  status: "caused_wrong" | "caused_non_answers" | "caught" | "not_surfaced";
  nonAnswerExample: { questionId: string; condition: CondId; label: Label; rationale: string } | null;
  example: { questionId: string; condition: CondId; falseClaims: string[]; answer: string } | null;
};

export type BrandGroup = { errors: string[]; wrong: number; nonAnswers: number; flagged: number; seen: number };
export type BrandContent = {
  nonCorrectB: number; attributedB: number;
  stale: BrandGroup; silent: BrandGroup; current: BrandGroup;
  thirdPartyClaims: { errors: string[]; wrongB: number }; brandClaims: { errors: string[]; wrongB: number };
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
  brandContent: BrandContent;
  unexplainedWrong: Partial<Record<CondId, number>>;
  shareOfVoice: Partial<Record<CondId, Sov>>;
  entities: { id: string; name: string; isBrand: boolean }[];
  audit: {
    n: number; agreement: number | null; kappa: number | null;
    byCondition: Partial<Record<CondId, { n: number; agree: number }>>;
    transitions: { judgeToHuman: string; count: number; keys: string[] }[];
  } | null;
};
