export type ApiProtocol = 'openai' | 'anthropic';

export type ModelTier = 'cheap' | 'expensive';

export type ProviderId =
  | 'deepseek'
  | 'siliconflow'
  | 'gemini'
  | 'openrouter'
  | 'ollama'
  | 'openai'
  | 'anthropic'
  | 'custom';

export interface ProviderPreset {
  id: ProviderId;
  name: string;
  protocol: ApiProtocol;
  baseUrl: string;
  recommendedTier: ModelTier | 'both';
  defaultModels: {
    id: string;
    label: string;
    tier: ModelTier;
    inputPricePer1M: number; // USD
    outputPricePer1M: number; // USD
  }[];
  requiresApiKey: boolean;
  note: string;
}

export interface ModelConfig {
  providerId: ProviderId;
  protocol: ApiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  inputPricePer1M: number;
  outputPricePer1M: number;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type Decision = 'auto' | 'locked' | 'excluded' | 'undecided';
export interface Clarification {
  question: string;
  options: string[];
  multiple: boolean;
  status: 'pending' | 'answered' | 'skipped';
  answer?: string;
}

export interface MapSource {
  title: string;
  text: string;
  url?: string;
}
export type Evidence = { title: string; quote: string; url?: string };

export interface FeatureNode {
  /** Local marker for the initial two-node purpose picker, never read from model JSON. */
  openingQuestion?: boolean;
  /** A draft on the canvas. Selecting an ancestor never accepts this node. */
  confirmedIdea?: boolean;
  /** Exact prompt that already incorporates the user's translated clarification. */
  translatedAnswerPrompt?: string;
  pendingIdea?: 'suggestion' | 'question';
  suggestionReason?: string;
  evidence?: Evidence;
  /** Current user-facing thought. Older sessions display prompt when absent. */
  idea?: string;
  /** First recorded wording, independent of the prompt revision history. */
  originalIdea?: string;
  /** Last user instruction accepted for this node, never sourced from a model reply. */
  lastInstruction?: string;
  clarification?: Clarification;
  sourceState?: 'new' | 'changed' | 'missing' | 'review';
  sourceDescription?: string;
  decision?: Decision;
  quality?: import('./optimizer.js').Review;
  changeRequest?: string;
  criteria?: string[];
  files?: string[];

  originalPrompt?: string;
  id: string;
  label: string;
  note?: string;
  /** Dedicated, editable prompt specification for this specific module/feature node */
  prompt: string;
  checked: boolean;
  expanded: boolean;
  children: FeatureNode[];
}

export type BuiltInRelationType = 'depends' | 'dataflow' | 'conflict' | 'sync';
export type RelationType = BuiltInRelationType | (string & {});

export interface NodeRelation {
  id: string;
  fromId: string;
  toId: string;
  type: RelationType;
  label?: string;
}

export interface TreeDecomposeResult {
  mapTitle?: string;
  directions?: import('./exploration.js').Direction[];
  intent?: import('./intent.js').Intent;
  thinking: string;
  nodes: FeatureNode[];
  relations: NodeRelation[];
}

export interface NodeExpandResult {
  thinking: string;
  children: FeatureNode[];
}

export interface PromptVersion {
  id: string;
  createdAt: number;
  label: string;
  content: string;
  source: 'composed' | 'refined' | 'manual';
}

export interface WorkspaceFileSummary {
  revision?: string;
  path: string;
  size: number;
  included: boolean;
  content?: string;
  isKeyFile?: boolean;
}

export interface WorkspaceContext {
  rootPath: string;
  name: string;
  detectedStack: string[];
  treeText: string;
  files: WorkspaceFileSummary[];
  totalFilesScanned: number;
  scannedAt: number;
}

export type PromptTemplateId =
  | 'feature'
  | 'bugfix'
  | 'refactor'
  | 'ui'
  | 'review'
  | 'general';

export interface PromptTemplate {
  id: PromptTemplateId;
  name: string;
  shortDesc: string;
  targetOutputGuide: string;
  exampleInput: string;
}

export interface ProjectLink {
  root: string;
  mode: 'local' | 'model';
  modelRevision?: string;
  stack?: string[];
  revisions: Record<string, string>;
  syncedAt: number;
  paused?: boolean;
  changes?: string[];
}

export interface SessionRecord {
  mapTitle?: string;
  /** Original purpose clarification, kept outside generated fragments for remapping. */
  intake?: {question:string;answer:string};
  outputLanguage?: import('./output-language.js').OutputLanguage;
  directions?: import('./exploration.js').Direction[];
  intent?: import('./intent.js').Intent;
  dismissedIdeas?: string[];
  mapNotice?: string;
  mapSources?: {title:string;url?:string}[];
  project?: ProjectLink;
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  templateId: PromptTemplateId;
  rawInput: string;
  thinkingLog: string;
  tree: FeatureNode[];
  relations: NodeRelation[];
  treeDirty: boolean;
  versions: PromptVersion[];
  activeVersionId: string;
  finalPrompt: string;
  scenario?: 'idea' | 'rewrite' | 'project';
  layout?: 'map' | 'tree';
  impactModelRevision?: string;
  quality?: import('./optimizer.js').Review;
  language?: 'en' | 'zh';
  cheapInputTokens: number;
  cheapOutputTokens: number;

}

export type BuiltInExportFormat =
  | 'markdown'
  | 'json';

export type ExportFormat = BuiltInExportFormat | (string & {});

export interface ExportPromptPayload {
  title: string;
  rawInput: string;
  finalPrompt: string;
  tree: FeatureNode[];
  relations: NodeRelation[];
}

export interface ExportPromptOutput {
  filename: string;
  mime: string;
  content: string;
}

export interface ExportAdapter {
  id: string;
  label: string;
  description: string;
  render: (payload: ExportPromptPayload) => ExportPromptOutput;
}

export interface SavedTemplate {
  mapTitle?: string;
  intake?: SessionRecord['intake'];
  outputLanguage?: import('./output-language.js').OutputLanguage;
  intent?: import('./intent.js').Intent;
  scenario?: SessionRecord['scenario'];
  layout?: SessionRecord['layout'];
  id: string;
  name: string;
  createdAt: number;
  rawInput: string;
  tree: FeatureNode[];
  relations: NodeRelation[];
  finalPrompt: string;
}

export interface DecomposeLimits {
  enabled: boolean;
  maxTopModules: number | null;
  maxChildrenPerNode: number | null;
  promptStyle: 'unlimited' | 'concise' | 'detailed';
  customRules: string;
}

export interface HttpProxyRequest {
  url: string;
  method: 'POST' | 'GET';
  headers: Record<string, string>;
  body?: string;
}

export interface StreamHandlers {
  onFinishReason?: (reason:string) => void;
  jsonObject?: boolean;
  onChunk: (delta: string) => void;
  onDone?: (fullText: string) => void;
  onError?: (error: Error) => void;
  signal?: AbortSignal;
}

export interface LlmTransport {
  requestJson: (req: HttpProxyRequest, signal?: AbortSignal) => Promise<{
    status: number;
    text: string;
  }>;
  requestStream: (
    req: HttpProxyRequest,
    onDataLine: (line: string) => void,
    signal?: AbortSignal
  ) => Promise<void>;
}
