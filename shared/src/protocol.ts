export type BrainMode = 'gemini' | 'demo';

export type VoiceState = 'idle' | 'connecting' | 'listening' | 'speaking' | 'error';

export type PcCommandName =
  | 'system_info'
  | 'ping'
  | 'open_app'
  | 'open_url'
  | 'list_desktop'
  | 'search_files'
  | 'read_file'
  | 'create_note_file';

export type DocCategory = 'proyecto' | 'personal' | 'documento' | 'nota';

export type EccSkillId = 'general' | 'planner' | 'business' | 'researcher' | 'coder';

export interface EccRule {
  id: string;
  text: string;
  enabled: boolean;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  source: 'chat' | 'voice' | 'ui' | 'learning';
  action: string;
  status: 'allowed' | 'blocked' | 'learned';
  detail: string;
}

export interface EccState {
  activeSkill: EccSkillId;
  continuousLearning: boolean;
  agentShield: boolean;
  rules: EccRule[];
  auditLog: AuditEntry[];
}

export interface WebSource {
  title: string;
  url: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'kimo' | 'system';
  text: string;
  timestamp: string;
  sources?: WebSource[];
}

export interface MemoryItem {
  id: string;
  note: string;
  createdAt: string;
}

export interface TaskItem {
  id: string;
  title: string;
  dueTime?: string;
  done: boolean;
  createdAt: string;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  category: DocCategory;
  content: string;
  fileName?: string;
  updatedAt: string;
}

export interface WeatherInfo {
  city: string;
  tempC: number;
  condition: string;
  windKmh: number;
  updatedAt: string;
}

export interface SystemStatus {
  brainMode: BrainMode;
  voiceReady: boolean;
  pcConnected: boolean;
  pcName: string | null;
}

// --- Mensajes Cliente (PWA) -> Cerebro (Server) ---
export type ClientToServerMessage =
  | { type: 'auth'; token: string; clientName?: string }
  | { type: 'chat_text'; text: string }
  | { type: 'voice_start' }
  | { type: 'voice_audio'; mimeType: string; data: string }
  | { type: 'voice_stop' }
  | { type: 'pc_command'; command: PcCommandName; payload?: Record<string, unknown> }
  | { type: 'memory_add'; note: string }
  | { type: 'memory_delete'; id: string }
  | { type: 'memory_list' }
  | { type: 'task_add'; title: string; dueTime?: string }
  | { type: 'task_toggle'; id: string }
  | { type: 'task_delete'; id: string }
  | { type: 'doc_add'; title: string; category: DocCategory; content: string; fileName?: string }
  | { type: 'doc_delete'; id: string }
  | { type: 'weather_refresh'; city?: string }
  | { type: 'ecc_set_skill'; skill: EccSkillId }
  | { type: 'ecc_set_flags'; continuousLearning?: boolean; agentShield?: boolean }
  | { type: 'ecc_rule_add'; text: string }
  | { type: 'ecc_rule_toggle'; id: string }
  | { type: 'ecc_rule_delete'; id: string };

// --- Mensajes Cerebro (Server) -> Cliente (PWA) ---
export type ServerToClientMessage =
  | { type: 'auth_ok'; status: SystemStatus }
  | { type: 'auth_error'; reason: string }
  | { type: 'status'; status: SystemStatus }
  | { type: 'history_sync'; messages: ChatMessage[] }
  | { type: 'chat_message'; message: ChatMessage }
  | { type: 'voice_state'; state: VoiceState; detail?: string }
  | { type: 'voice_audio_out'; mimeType: string; data: string }
  | { type: 'voice_interrupted' }
  | { type: 'memory_data'; items: MemoryItem[] }
  | { type: 'tasks_data'; items: TaskItem[] }
  | { type: 'docs_data'; items: KnowledgeDoc[] }
  | { type: 'weather_data'; weather: WeatherInfo | null }
  | { type: 'ecc_data'; ecc: EccState }
  | { type: 'pc_result'; ok: boolean; command: PcCommandName; summary: string; data?: unknown };

// --- Mensajes Agente PC <-> Cerebro (Server) ---
export type PcToServerMessage =
  | { type: 'pc_hello'; token: string; pcName: string; platform: string }
  | { type: 'pc_heartbeat'; timestamp: string }
  | { type: 'pc_exec_result'; requestId: string; ok: boolean; summary: string; data?: unknown };

export type ServerToPcMessage =
  | { type: 'pc_auth_ok' }
  | { type: 'pc_auth_error'; reason: string }
  | { type: 'pc_exec'; requestId: string; command: PcCommandName; payload?: Record<string, unknown> };
