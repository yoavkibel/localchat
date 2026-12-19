// Types shared by server and web. Pure types only: no runtime imports.

export type Role = 'user' | 'assistant' | 'system';

export interface Attachment {
  name: string;
  kind: 'text' | 'image';
  /** extracted text (kind=text) */
  text?: string;
  /** base64 image data without data: prefix (kind=image) */
  data?: string;
  mime?: string;
}

export interface SourceRef {
  fileId: string;
  fileName: string;
  /** 'full' = whole file in context, otherwise chunk excerpts */
  mode: 'full' | 'chunk';
  chunks: { index: number; score?: number; text: string }[];
}

export interface MessageStats {
  promptTokens?: number;
  completionTokens?: number;
  tokensPerSec?: number;
  durationMs?: number;
  trimmed?: number; // turns dropped from the prompt to fit context
  stopped?: boolean;
}

export interface Message {
  id: string;
  chatId: string;
  role: Role;
  content: string;
  thinking: string;
  model: string | null;
  attachments: Attachment[];
  sources: SourceRef[];
  stats: MessageStats | null;
  error: string | null;
  createdAt: number;
}

export interface Chat {
  id: string;
  projectId: string | null;
  title: string;
  titleManual: boolean;
  model: string | null;
  pinned: boolean;
  systemPrompt: string;
  temperature: number | null;
  numCtx: number | null;
  summary: string;
  summaryUptoSeq: number;
  createdAt: number;
  updatedAt: number;
}

export interface ChatWithMessages extends Chat {
  messages: Message[];
}

export interface Project {
  id: string;
  name: string;
  instructions: string;
  defaultModel: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectFile {
  id: string;
  projectId: string;
  name: string;
  mime: string;
  size: number;
  tokens: number;
  createdAt: number;
}

export type FitLabel = 'great' | 'tight' | 'too_large';

export interface InstalledModel {
  name: string;
  digest: string;
  size: number;
  parameterSize: string;
  quantization: string;
  family: string;
  modifiedAt: string;
  capabilities: string[];
  contextLength: number | null;
  fit: FitLabel;
  fitDetail: { modelBytes: number; kvBytes: number; budgetBytes: number };
  isDefault: boolean;
  loaded: boolean;
  loadedSize: number | null;
  isEmbedding: boolean;
}

export interface CatalogEntry {
  tag: string;
  family: string;
  title: string;
  category: 'general' | 'coding' | 'reasoning' | 'vision' | 'small' | 'embedding';
  description: string;
  sizeGB: number;
  contextK: number;
  kvKBPerToken: number;
  capabilities: string[];
  rank: number; // higher = better general quality among fit-able models
  recommended?: boolean;
}

export interface CatalogItem extends CatalogEntry {
  fit: FitLabel;
  installed: boolean;
  isDefault: boolean;
  updateAvailable: boolean;
}

export interface UpdateSuggestion {
  kind: 'update' | 'new';
  tag: string; // tag to pull
  family: string;
  reason: string;
  sizeGB: number | null;
  fit: FitLabel | null;
  capabilities: string[];
}

export interface UpdateCheckResult {
  checkedAt: number | null;
  online: boolean;
  error?: string;
  suggestions: UpdateSuggestion[];
}

export interface HealthStatus {
  ollama: 'running' | 'not_running' | 'not_installed';
  ollamaVersion?: string;
  modelCount: number;
  defaultModel: string | null;
  totalRamBytes: number;
  platform: string;
  dataDir: string;
}

export interface PullProgress {
  status: string;
  digest?: string;
  total?: number;
  completed?: number;
  done?: boolean;
  error?: string;
}

export interface SearchHit {
  chatId: string;
  title: string;
  snippet: string;
  messageId: string | null;
}

export interface AppSettings {
  defaultModel: string | null;
  defaultTemperature: number;
  defaultNumCtx: number;
  globalSystemPrompt: string;
  theme: 'system' | 'light' | 'dark';
  /** after writing a page, have the model re-check it for stubs and bugs before showing the result */
  artifactReview: boolean;
}
