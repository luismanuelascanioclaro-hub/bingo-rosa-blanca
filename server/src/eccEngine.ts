import type { EccSkillId, MemoryItem } from '@kimo/shared';

export interface EccSkillDefinition {
  id: EccSkillId;
  name: string;
  tagline: string;
  prompt: string;
}

export const ECC_SKILLS: Record<EccSkillId, EccSkillDefinition> = {
  general: {
    id: 'general',
    name: 'Núcleo Jarvis',
    tagline: 'Equilibrado, rápido y proactivo',
    prompt:
      'Modo ECC activo: NÚCLEO JARVIS. Sé natural, ágil, práctico y directo; combina tus herramientas de PC, Agenda, Bóveda y Web según convenga.',
  },
  planner: {
    id: 'planner',
    name: 'Planificador ECC',
    tagline: 'Plan → Ejecución → Verificación',
    prompt:
      'Modo ECC activo: PLANIFICADOR. Estructura toda respuesta compleja en fases claras (1. Objetivo, 2. Plan paso a paso, 3. Riesgos/bloqueos, 4. Siguiente acción inmediata). Propón guardar hitos clave en la Agenda cuando ayude.',
  },
  business: {
    id: 'business',
    name: 'Estratega Negocios',
    tagline: 'Finanzas, operación y proyectos',
    prompt:
      'Modo ECC activo: ESTRATEGA DE NEGOCIOS. Piensa como asesor ejecutivo y financiero para los proyectos del usuario (Alfa Transportes, Hacaritama/Coomicrocaña y emprendimientos). Prioriza rentabilidad, flujo de caja, riesgos legales/operativos y decisiones claras.',
  },
  researcher: {
    id: 'researcher',
    name: 'Investigador Web',
    tagline: 'Datos en vivo, comparativas y fuentes',
    prompt:
      'Modo ECC activo: INVESTIGADOR WEB. Busca datos actualizados, compara alternativas con pros/contras, cita cifras concretas y presenta conclusiones verificables y ordenadas.',
  },
  coder: {
    id: 'coder',
    name: 'Arquitecto Tech',
    tagline: 'Código limpio, depuración y automatización',
    prompt:
      'Modo ECC activo: ARQUITECTO TECH. Aplica disciplina de ingeniería (plan → prueba → implementación → verificación), evita soluciones frágiles y explica pasos técnicos con precisión.',
  },
};

const SENSITIVE_FILE_PATTERN =
  /(^|[\\/])(\.env(\.|$)|id_rsa|id_ed25519|credentials|secrets?|passwords?|\.npmrc|\.git-credentials)|(\.(pem|key|pfx|p12|kdbx)$)/i;

const DANGEROUS_EXT_PATTERN = /\.(exe|bat|cmd|ps1|vbs|js|msi|scr|com)$/i;

export function evaluateAgentShield(
  toolName: string,
  args: Record<string, unknown>,
  enabled: boolean
): { allowed: boolean; reason?: string } {
  if (!enabled) return { allowed: true };

  if (toolName === 'pc_read_file') {
    const target = String(args.path ?? '');
    if (target.includes('..')) {
      return {
        allowed: false,
        reason: 'AgentShield bloqueó una ruta con salto de directorio ("..").',
      };
    }
    if (SENSITIVE_FILE_PATTERN.test(target)) {
      return {
        allowed: false,
        reason: `AgentShield bloqueó la lectura del archivo sensible "${target}".`,
      };
    }
  }

  if (toolName === 'pc_create_note') {
    const fileName = String(args.fileName ?? '');
    if (DANGEROUS_EXT_PATTERN.test(fileName)) {
      return {
        allowed: false,
        reason: `AgentShield bloqueó la creación de archivo ejecutable "${fileName}". Solo se permiten notas (.txt / .md).`,
      };
    }
  }

  if (toolName === 'pc_open_url') {
    const rawUrl = String(args.url ?? '').trim();
    if (/^(javascript|file|data|vbscript|cmd|powershell):/i.test(rawUrl)) {
      return {
        allowed: false,
        reason: `AgentShield bloqueó el protocolo inseguro en "${rawUrl}".`,
      };
    }
  }

  return { allowed: true };
}

const LEARNING_PATTERNS: Array<{ regex: RegExp; prefix: string }> = [
  { regex: /\b(me llamo|mi nombre es)\s+([a-záéíóúñ\s]{2,40})/i, prefix: 'Nombre del usuario: ' },
  { regex: /\b(trabajo en|soy dueño de|manejo|dirijo)\s+([^.!?\n]{3,80})/i, prefix: 'Trabajo/Proyecto: ' },
  { regex: /\b(vivo en|estoy en|soy de)\s+([a-záéíóúñ,\s]{3,50})/i, prefix: 'Ubicación: ' },
  { regex: /\b(prefiero que|me gusta que siempre|siempre respóndeme|háblame)\s+([^.!?\n]{4,90})/i, prefix: 'Preferencia: ' },
];

export function extractContinuousLearning(
  userText: string,
  existingMemories: MemoryItem[]
): string | null {
  const trimmed = userText.trim();
  if (trimmed.length < 8 || trimmed.length > 260) return null;

  for (const rule of LEARNING_PATTERNS) {
    const match = trimmed.match(rule.regex);
    if (!match) continue;
    const captured = (match[2] ?? '').trim().replace(/[.,;:]+$/, '');
    if (captured.length < 3) continue;

    const candidate = `[ECC] ${rule.prefix}${captured}`;
    const normCandidate = candidate.toLowerCase();
    const alreadyExists = existingMemories.some(
      (m) =>
        m.note.toLowerCase() === normCandidate ||
        m.note.toLowerCase().includes(captured.toLowerCase())
    );
    if (!alreadyExists) {
      return candidate;
    }
  }

  return null;
}
