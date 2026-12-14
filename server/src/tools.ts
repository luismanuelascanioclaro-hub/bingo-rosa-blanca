import type { EccSkillId, PcCommandName } from '@kimo/shared';
import { ECC_SKILLS, evaluateAgentShield } from './eccEngine.js';

export interface ToolExecutionContext {
  source: 'chat' | 'voice';
  isAgentShieldEnabled: () => boolean;
  recordAudit: (action: string, status: 'allowed' | 'blocked', detail: string) => void;
  execPc: (
    command: PcCommandName,
    payload?: Record<string, unknown>
  ) => Promise<{ ok: boolean; summary: string; data?: unknown }>;
  addTask: (title: string, dueTime?: string) => void;
  addMemory: (note: string) => void;
  setEccSkill: (skill: EccSkillId) => void;
}

export const KIMO_FUNCTION_DECLARATIONS = [
  {
    name: 'pc_open_app',
    description:
      'Abre una aplicación en el computador Windows del usuario (chrome, edge, word, excel, powerpoint, calculadora, bloc de notas, explorador, whatsapp, spotify, terminal, vscode, paint).',
    parameters: {
      type: 'OBJECT',
      properties: {
        app: {
          type: 'STRING',
          description: 'Nombre de la aplicación en español o inglés (ej. "excel", "chrome", "calculadora").',
        },
      },
      required: ['app'],
    },
  },
  {
    name: 'pc_open_url',
    description: 'Abre una página web o enlace en el navegador del computador Windows del usuario.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: {
          type: 'STRING',
          description: 'URL completa o dominio (ej. "https://youtube.com", "https://gmail.com").',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'pc_list_desktop',
    description: 'Lista los archivos y carpetas visibles en el Escritorio del computador Windows del usuario.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'pc_search_files',
    description:
      'Busca archivos o carpetas por nombre en el Escritorio, Documentos y Descargas del computador Windows.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description: 'Palabra clave o parte del nombre del archivo o carpeta a buscar.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'pc_read_file',
    description: 'Lee el contenido de un archivo de texto, Markdown o CSV en el computador Windows.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: {
          type: 'STRING',
          description: 'Ruta completa o nombre del archivo a leer.',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'pc_create_note',
    description: 'Crea un archivo de nota (.txt o .md) en el Escritorio del computador Windows.',
    parameters: {
      type: 'OBJECT',
      properties: {
        fileName: {
          type: 'STRING',
          description: 'Nombre del archivo (ej. "pendientes-hoy.txt").',
        },
        content: {
          type: 'STRING',
          description: 'Contenido de texto que se guardará dentro de la nota.',
        },
      },
      required: ['fileName', 'content'],
    },
  },
  {
    name: 'pc_system_info',
    description: 'Consulta el estado actual del computador Windows (RAM usada, núcleos de CPU, horas encendido).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'add_task',
    description: 'Agrega una tarea o recordatorio nuevo a la Agenda de KIMO del usuario.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: {
          type: 'STRING',
          description: 'Descripción breve de la tarea o recordatorio.',
        },
        dueTime: {
          type: 'STRING',
          description: 'Hora o momento opcional (ej. "3:00 pm", "mañana").',
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'add_memory',
    description: 'Guarda un dato o preferencia personal importante en la Memoria persistente de KIMO.',
    parameters: {
      type: 'OBJECT',
      properties: {
        note: {
          type: 'STRING',
          description: 'El dato o recuerdo a guardar.',
        },
      },
      required: ['note'],
    },
  },
  {
    name: 'ecc_switch_mode',
    description:
      'Cambia el modo/skill ECC activo de KIMO: "general" (Núcleo Jarvis), "planner" (Planificador), "business" (Estratega Negocios), "researcher" (Investigador Web), "coder" (Arquitecto Tech).',
    parameters: {
      type: 'OBJECT',
      properties: {
        skill: {
          type: 'STRING',
          description: 'ID del modo ECC: general, planner, business, researcher o coder.',
        },
      },
      required: ['skill'],
    },
  },
];

export async function runKimoTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<Record<string, unknown>> {
  // Pre-Tool Hook: ECC AgentShield
  const shield = evaluateAgentShield(name, args, ctx.isAgentShieldEnabled());
  if (!shield.allowed) {
    const reason = shield.reason || 'Acción bloqueada por ECC AgentShield.';
    ctx.recordAudit(name, 'blocked', reason);
    return { ok: false, result: reason };
  }

  let outcome: { ok: boolean; result: string };

  switch (name) {
    case 'pc_open_app': {
      const res = await ctx.execPc('open_app', { app: args.app });
      outcome = { ok: res.ok, result: res.summary };
      break;
    }
    case 'pc_open_url': {
      const res = await ctx.execPc('open_url', { url: args.url });
      outcome = { ok: res.ok, result: res.summary };
      break;
    }
    case 'pc_list_desktop': {
      const res = await ctx.execPc('list_desktop');
      outcome = { ok: res.ok, result: res.summary };
      break;
    }
    case 'pc_search_files': {
      const res = await ctx.execPc('search_files', { query: args.query });
      outcome = { ok: res.ok, result: res.summary };
      break;
    }
    case 'pc_read_file': {
      const res = await ctx.execPc('read_file', { path: args.path });
      outcome = { ok: res.ok, result: res.summary };
      break;
    }
    case 'pc_create_note': {
      const res = await ctx.execPc('create_note_file', {
        fileName: args.fileName,
        content: args.content,
      });
      outcome = { ok: res.ok, result: res.summary };
      break;
    }
    case 'pc_system_info': {
      const res = await ctx.execPc('system_info');
      outcome = { ok: res.ok, result: res.summary };
      break;
    }
    case 'add_task': {
      const title = String(args.title ?? '').trim();
      const dueTime = args.dueTime ? String(args.dueTime) : undefined;
      if (!title) {
        outcome = { ok: false, result: 'Falta el título de la tarea.' };
      } else {
        ctx.addTask(title, dueTime);
        outcome = {
          ok: true,
          result: `Tarea agregada a la Agenda: "${title}"${dueTime ? ` (${dueTime})` : ''}.`,
        };
      }
      break;
    }
    case 'add_memory': {
      const note = String(args.note ?? '').trim();
      if (!note) {
        outcome = { ok: false, result: 'Falta el contenido del recuerdo.' };
      } else {
        ctx.addMemory(note);
        outcome = { ok: true, result: `Guardado en Memoria: "${note}".` };
      }
      break;
    }
    case 'ecc_switch_mode': {
      const skill = String(args.skill ?? '').trim().toLowerCase() as EccSkillId;
      const def = ECC_SKILLS[skill];
      if (!def) {
        outcome = {
          ok: false,
          result: 'Modo no válido. Usa: general, planner, business, researcher o coder.',
        };
      } else {
        ctx.setEccSkill(skill);
        outcome = {
          ok: true,
          result: `Modo ECC cambiado a ${def.name} (${def.tagline}).`,
        };
      }
      break;
    }
    default:
      outcome = { ok: false, result: `Herramienta desconocida: ${name}` };
  }

  ctx.recordAudit(name, 'allowed', outcome.result.slice(0, 140));
  return outcome;
}
