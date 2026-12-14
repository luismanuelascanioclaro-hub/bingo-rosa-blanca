import { config, isGeminiEnabled } from './config.js';
import type { ChatMessage, WebSource } from '@kimo/shared';
import {
  KIMO_FUNCTION_DECLARATIONS,
  runKimoTool,
  type ToolExecutionContext,
} from './tools.js';

interface GroundingChunk {
  web?: {
    uri?: string;
    title?: string;
  };
}

interface GeminiPart {
  text?: string;
  functionCall?: {
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      role?: string;
      parts?: GeminiPart[];
    };
    groundingMetadata?: {
      groundingChunks?: GroundingChunk[];
    };
  }>;
  error?: { message?: string };
}

export interface KimoReplyResult {
  text: string;
  sources: WebSource[];
}

export async function generateKimoTextReply(params: {
  userText: string;
  systemPrompt: string;
  recentMessages: ChatMessage[];
  pcConnected: boolean;
  pcName: string | null;
  toolCtx: ToolExecutionContext;
}): Promise<KimoReplyResult> {
  const { userText, systemPrompt, recentMessages, pcConnected, pcName, toolCtx } = params;

  if (!isGeminiEnabled()) {
    return {
      text: `Modo demo local (sin GEMINI_API_KEY). Mensaje recibido: "${userText}".`,
      sources: [],
    };
  }

  const contents: Array<{ role: string; parts: GeminiPart[] }> = recentMessages
    .filter((m) => m.role === 'user' || m.role === 'kimo')
    .slice(-12)
    .map((m) => ({
      role: m.role === 'kimo' ? 'model' : 'user',
      parts: [{ text: m.text }],
    }));

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiTextModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const systemInstruction = {
    parts: [
      {
        text: `${systemPrompt}\n\nEstado actual del PC del usuario: ${
          pcConnected ? `EN LÍNEA (${pcName ?? 'Windows'})` : 'DESCONECTADO'
        }. Si el usuario te pide abrir una app/web, buscar/leer/crear archivos en su PC, revisar el estado de su PC, o agregar tareas/recuerdos, USA las herramientas disponibles.`,
      },
    ],
  };

  // Detecta si la petición parece acción de PC/Agenda/Memoria vs consulta general web
  const actionIntent =
    /\b(abre|abrir|busca|buscar|archivo|carpeta|escritorio|nota|pc|computador|computadora|agenda|tarea|recordatorio|recuerda|recuerdame|ram|cpu|excel|word|chrome|youtube|whatsapp|spotify|calculadora|bloc|modo|skill|ecc|planificador|negocios|investigador|arquitecto)\b/i.test(
      userText
    );

  const callGemini = async (
    currentContents: Array<{ role: string; parts: GeminiPart[] }>,
    mode: 'functions' | 'search' | 'none'
  ): Promise<GeminiResponse> => {
    const body: Record<string, unknown> = {
      system_instruction: systemInstruction,
      contents: currentContents,
    };
    if (mode === 'functions') {
      body.tools = [{ function_declarations: KIMO_FUNCTION_DECLARATIONS }];
    } else if (mode === 'search') {
      body.tools = [{ google_search: {} }];
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = (await res.json()) as GeminiResponse;
    if (!res.ok || data.error) {
      throw new Error(data.error?.message || `Error HTTP ${res.status} de Gemini`);
    }
    return data;
  };

  let data: GeminiResponse;
  const primaryMode = actionIntent ? 'functions' : 'search';

  try {
    data = await callGemini(contents, primaryMode);
  } catch (err) {
    console.warn(`[KIMO Text] Fallback desde ${primaryMode}:`, err instanceof Error ? err.message : err);
    data = await callGemini(contents, 'none');
  }

  // Loop de Function Calling (hasta 3 pasos encadenados)
  for (let round = 0; round < 3; round++) {
    const modelParts = data.candidates?.[0]?.content?.parts ?? [];
    const fnCalls = modelParts.filter((p) => p.functionCall);
    if (fnCalls.length === 0) break;

    contents.push({ role: 'model', parts: modelParts });

    const responseParts: GeminiPart[] = [];
    for (const part of fnCalls) {
      const call = part.functionCall!;
      console.log(`[KIMO Tool/Chat] Ejecutando ${call.name}`, call.args ?? {});
      const result = await runKimoTool(call.name, call.args ?? {}, toolCtx);
      responseParts.push({
        functionResponse: {
          name: call.name,
          response: result,
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
    data = await callGemini(contents, 'functions');
  }

  const candidate = data.candidates?.[0];
  const reply = candidate?.content?.parts
    ?.map((p) => p.text ?? '')
    .join('')
    .trim();

  const seenUrls = new Set<string>();
  const sources: WebSource[] = [];
  for (const chunk of candidate?.groundingMetadata?.groundingChunks ?? []) {
    const uri = chunk.web?.uri?.trim();
    if (!uri || seenUrls.has(uri)) continue;
    seenUrls.add(uri);
    sources.push({
      title: chunk.web?.title?.trim() || uri,
      url: uri,
    });
    if (sources.length >= 5) break;
  }

  return {
    text: reply || 'Acción completada.',
    sources,
  };
}
