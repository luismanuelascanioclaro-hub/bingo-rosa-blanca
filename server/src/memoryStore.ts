import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AuditEntry,
  ChatMessage,
  DocCategory,
  EccRule,
  EccSkillId,
  EccState,
  KnowledgeDoc,
  MemoryItem,
  TaskItem,
  WeatherInfo,
  WebSource,
} from '@kimo/shared';
import { config } from './config.js';
import { ECC_SKILLS } from './eccEngine.js';

interface PersistedState {
  messages: ChatMessage[];
  memories: MemoryItem[];
  tasks: TaskItem[];
  docs: KnowledgeDoc[];
  ecc: EccState;
}

const MAX_MESSAGES = 100;
const MAX_AUDIT = 40;
const MAX_DOCS_CONTEXT_CHARS = 18_000;

function createStarterDocs(): KnowledgeDoc[] {
  const now = new Date().toISOString();
  return [
    {
      id: crypto.randomUUID(),
      title: 'Perfil y Proyectos Activos',
      category: 'proyecto',
      content:
        'Proyectos principales del usuario:\n' +
        '1. KIMO: Asistente personal inteligente estilo Jarvis (PC Windows + Android PWA + Cerebro 24/7 + ECC).\n' +
        '2. Alfa Transportes (Ocaña): Sistema de gestión y parque automotor / auto-despacho de automóviles.\n' +
        '3. Cooperativa Hacaritama / Coomicrocaña: Proyecto de escisión y documentación financiera/legal.\n\n' +
        'Puedes editar o reemplazar esta ficha, o subir tus propios archivos PDF, Word, Excel o notas desde la pestaña Bóveda.',
      updatedAt: now,
    },
  ];
}

function createDefaultEcc(): EccState {
  return {
    activeSkill: 'general',
    continuousLearning: true,
    agentShield: true,
    rules: [
      {
        id: crypto.randomUUID(),
        text: 'Responde en español claro, directo y sin rodeos innecesarios.',
        enabled: true,
      },
      {
        id: crypto.randomUUID(),
        text: 'Antes de proponer planes largos, sugiere el siguiente paso práctico inmediato.',
        enabled: true,
      },
    ],
    auditLog: [],
  };
}

export class MemoryStore {
  private filePath: string;
  private state: PersistedState = {
    messages: [],
    memories: [],
    tasks: [],
    docs: [],
    ecc: createDefaultEcc(),
  };

  constructor() {
    fs.mkdirSync(config.dataDir, { recursive: true });
    this.filePath = path.join(config.dataDir, 'kimo-memory.json');
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedState>;
        const defaultEcc = createDefaultEcc();
        this.state = {
          messages: Array.isArray(parsed.messages) ? parsed.messages : [],
          memories: Array.isArray(parsed.memories) ? parsed.memories : [],
          tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
          docs: Array.isArray(parsed.docs) && parsed.docs.length > 0 ? parsed.docs : createStarterDocs(),
          ecc: {
            activeSkill: parsed.ecc?.activeSkill ?? defaultEcc.activeSkill,
            continuousLearning: parsed.ecc?.continuousLearning ?? defaultEcc.continuousLearning,
            agentShield: parsed.ecc?.agentShield ?? defaultEcc.agentShield,
            rules: Array.isArray(parsed.ecc?.rules) ? parsed.ecc.rules : defaultEcc.rules,
            auditLog: Array.isArray(parsed.ecc?.auditLog) ? parsed.ecc.auditLog : [],
          },
        };
      } else {
        this.state.docs = createStarterDocs();
        this.state.ecc = createDefaultEcc();
        this.save();
      }
    } catch (err) {
      console.error('[KIMO Memory] Error leyendo memoria, iniciando limpia:', err);
      this.state = {
        messages: [],
        memories: [],
        tasks: [],
        docs: createStarterDocs(),
        ecc: createDefaultEcc(),
      };
    }
  }

  private save(): void {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf-8');
    } catch (err) {
      console.error('[KIMO Memory] Error guardando memoria:', err);
    }
  }

  // --- Mensajes ---
  getMessages(): ChatMessage[] {
    return this.state.messages;
  }

  addMessage(role: ChatMessage['role'], text: string, sources?: WebSource[]): ChatMessage {
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      role,
      text,
      timestamp: new Date().toISOString(),
      ...(sources && sources.length > 0 ? { sources } : {}),
    };
    this.state.messages.push(msg);
    if (this.state.messages.length > MAX_MESSAGES) {
      this.state.messages = this.state.messages.slice(-MAX_MESSAGES);
    }
    this.save();
    return msg;
  }

  // --- Memoria ---
  getMemories(): MemoryItem[] {
    return this.state.memories;
  }

  addMemory(note: string): MemoryItem {
    const item: MemoryItem = {
      id: crypto.randomUUID(),
      note: note.trim(),
      createdAt: new Date().toISOString(),
    };
    this.state.memories.push(item);
    this.save();
    return item;
  }

  deleteMemory(id: string): void {
    this.state.memories = this.state.memories.filter((m) => m.id !== id);
    this.save();
  }

  // --- Tareas / Recordatorios ---
  getTasks(): TaskItem[] {
    return this.state.tasks;
  }

  addTask(title: string, dueTime?: string): TaskItem {
    const item: TaskItem = {
      id: crypto.randomUUID(),
      title: title.trim(),
      ...(dueTime?.trim() ? { dueTime: dueTime.trim() } : {}),
      done: false,
      createdAt: new Date().toISOString(),
    };
    this.state.tasks.unshift(item);
    this.save();
    return item;
  }

  toggleTask(id: string): void {
    const target = this.state.tasks.find((t) => t.id === id);
    if (target) {
      target.done = !target.done;
      this.save();
    }
  }

  deleteTask(id: string): void {
    this.state.tasks = this.state.tasks.filter((t) => t.id !== id);
    this.save();
  }

  // --- Bóveda de Conocimiento (Docs) ---
  getDocs(): KnowledgeDoc[] {
    return this.state.docs;
  }

  addDoc(params: {
    title: string;
    category: DocCategory;
    content: string;
    fileName?: string;
  }): KnowledgeDoc {
    const doc: KnowledgeDoc = {
      id: crypto.randomUUID(),
      title: params.title.trim() || params.fileName || 'Documento sin título',
      category: params.category,
      content: params.content.trim(),
      ...(params.fileName ? { fileName: params.fileName } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.state.docs.unshift(doc);
    this.save();
    return doc;
  }

  deleteDoc(id: string): void {
    this.state.docs = this.state.docs.filter((d) => d.id !== id);
    this.save();
  }

  // --- ECC (Skills, Reglas, Flags, Auditoría) ---
  getEcc(): EccState {
    return this.state.ecc;
  }

  setEccSkill(skill: EccSkillId): EccState {
    if (ECC_SKILLS[skill]) {
      this.state.ecc.activeSkill = skill;
      this.save();
    }
    return this.state.ecc;
  }

  setEccFlags(flags: { continuousLearning?: boolean; agentShield?: boolean }): EccState {
    if (typeof flags.continuousLearning === 'boolean') {
      this.state.ecc.continuousLearning = flags.continuousLearning;
    }
    if (typeof flags.agentShield === 'boolean') {
      this.state.ecc.agentShield = flags.agentShield;
    }
    this.save();
    return this.state.ecc;
  }

  addEccRule(text: string): EccRule {
    const rule: EccRule = {
      id: crypto.randomUUID(),
      text: text.trim(),
      enabled: true,
    };
    this.state.ecc.rules.push(rule);
    this.save();
    return rule;
  }

  toggleEccRule(id: string): void {
    const rule = this.state.ecc.rules.find((r) => r.id === id);
    if (rule) {
      rule.enabled = !rule.enabled;
      this.save();
    }
  }

  deleteEccRule(id: string): void {
    this.state.ecc.rules = this.state.ecc.rules.filter((r) => r.id !== id);
    this.save();
  }

  addAuditEntry(entry: Omit<AuditEntry, 'id' | 'timestamp'>): AuditEntry {
    const full: AuditEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.state.ecc.auditLog.unshift(full);
    if (this.state.ecc.auditLog.length > MAX_AUDIT) {
      this.state.ecc.auditLog = this.state.ecc.auditLog.slice(0, MAX_AUDIT);
    }
    this.save();
    return full;
  }

  // --- Prompt maestro para Chat y Voz Live ---
  buildSystemPrompt(weather?: WeatherInfo | null): string {
    const nowText = new Intl.DateTimeFormat('es-CO', {
      dateStyle: 'full',
      timeStyle: 'short',
      timeZone: 'America/Bogota',
    }).format(new Date());

    const weatherLine = weather
      ? `\nClima actual en ${weather.city}: ${weather.tempC}°C, ${weather.condition}, viento ${weather.windKmh} km/h.`
      : '';

    const activeSkill = ECC_SKILLS[this.state.ecc.activeSkill] ?? ECC_SKILLS.general;
    const enabledRules = this.state.ecc.rules.filter((r) => r.enabled);
    const rulesBlock =
      enabledRules.length > 0
        ? `\n\nReglas ECC del usuario (cumplir siempre):\n${enabledRules
            .map((r) => `- ${r.text}`)
            .join('\n')}`
        : '';

    const pendingTasks = this.state.tasks.filter((t) => !t.done);
    const tasksBlock =
      pendingTasks.length > 0
        ? `\n\nTareas y recordatorios pendientes del usuario:\n${pendingTasks
            .map((t) => `- ${t.title}${t.dueTime ? ` (${t.dueTime})` : ''}`)
            .join('\n')}`
        : '';

    const memoryBlock =
      this.state.memories.length > 0
        ? `\n\nMemoria personal del usuario:\n${this.state.memories
            .map((m) => `- ${m.note}`)
            .join('\n')}`
        : '';

    let docsBlock = '';
    if (this.state.docs.length > 0) {
      let used = 0;
      const parts: string[] = [];
      for (const doc of this.state.docs) {
        const header = `\n### [${doc.category.toUpperCase()}] ${doc.title}${
          doc.fileName ? ` (${doc.fileName})` : ''
        }\n`;
        const remaining = MAX_DOCS_CONTEXT_CHARS - used - header.length;
        if (remaining <= 100) break;
        const snippet =
          doc.content.length > remaining
            ? `${doc.content.slice(0, remaining)}...`
            : doc.content;
        parts.push(header + snippet);
        used += header.length + snippet.length;
      }
      if (parts.length > 0) {
        docsBlock = `\n\nBase de conocimiento y documentos cargados por el usuario:${parts.join('\n')}`;
      }
    }

    return (
      'Eres KIMO, el asistente personal inteligente estilo Jarvis del usuario, potenciado con arquitectura ECC (Skills, Reglas, Memoria Continua y AgentShield). ' +
      'Vives en la nube 24/7, en su celular Android y en su computadora Windows. ' +
      `${activeSkill.prompt}\n` +
      `Fecha y hora actual (Colombia): ${nowText}.${weatherLine}` +
      rulesBlock +
      tasksBlock +
      memoryBlock +
      docsBlock
    );
  }
}
