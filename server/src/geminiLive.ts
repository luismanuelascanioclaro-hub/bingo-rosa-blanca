import WebSocket from 'ws';
import type { VoiceState } from '@kimo/shared';
import { config, isGeminiEnabled } from './config.js';
import {
  KIMO_FUNCTION_DECLARATIONS,
  runKimoTool,
  type ToolExecutionContext,
} from './tools.js';

export interface GeminiLiveCallbacks {
  onState: (state: VoiceState, detail?: string) => void;
  onAudioOut: (mimeType: string, base64Data: string) => void;
  onTextOut?: (text: string) => void;
  onInterrupted: () => void;
}

interface LiveFunctionCall {
  id: string;
  name: string;
  args?: Record<string, unknown>;
}

interface GeminiServerMessage {
  setupComplete?: Record<string, unknown>;
  toolCall?: {
    functionCalls?: LiveFunctionCall[];
  };
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    modelTurn?: {
      parts?: Array<{
        text?: string;
        inlineData?: { mimeType?: string; data?: string };
      }>;
    };
  };
}

export class GeminiLiveSession {
  private ws: WebSocket | null = null;
  private ready = false;
  private closed = false;

  constructor(
    private systemPrompt: string,
    private callbacks: GeminiLiveCallbacks,
    private toolCtx: ToolExecutionContext
  ) {}

  start(): void {
    if (!isGeminiEnabled()) {
      this.callbacks.onState(
        'error',
        'Falta GEMINI_API_KEY en .env para activar la voz en tiempo real de KIMO.'
      );
      return;
    }

    this.callbacks.onState('connecting', 'Conectando con Gemini Live API...');

    const endpoint =
      `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent` +
      `?key=${encodeURIComponent(config.geminiApiKey)}`;

    const ws = new WebSocket(endpoint);
    this.ws = ws;

    ws.on('open', () => {
      const setupPayload = {
        setup: {
          model: `models/${config.geminiLiveModel}`,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: 'Aoede',
                },
              },
            },
          },
          systemInstruction: {
            parts: [{ text: this.systemPrompt }],
          },
          tools: [
            { googleSearch: {} },
            { functionDeclarations: KIMO_FUNCTION_DECLARATIONS },
          ],
        },
      };
      ws.send(JSON.stringify(setupPayload));
    });

    ws.on('message', async (raw) => {
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf-8');
        const msg = JSON.parse(text) as GeminiServerMessage;

        if (msg.setupComplete) {
          this.ready = true;
          this.callbacks.onState('listening', 'KIMO te escucha en tiempo real');
          return;
        }

        // Ejecución de herramientas pedidas por voz en vivo (Fase 2)
        if (msg.toolCall?.functionCalls && msg.toolCall.functionCalls.length > 0) {
          const functionResponses: Array<{
            id: string;
            name: string;
            response: Record<string, unknown>;
          }> = [];

          for (const call of msg.toolCall.functionCalls) {
            console.log(`[KIMO Tool/Live] Ejecutando ${call.name}`, call.args ?? {});
            this.callbacks.onState('connecting', `Ejecutando ${call.name}...`);
            const result = await runKimoTool(call.name, call.args ?? {}, this.toolCtx);
            functionResponses.push({
              id: call.id,
              name: call.name,
              response: result,
            });
          }

          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(
              JSON.stringify({
                toolResponse: {
                  functionResponses,
                },
              })
            );
          }
          return;
        }

        if (msg.serverContent?.interrupted) {
          this.callbacks.onInterrupted();
          this.callbacks.onState('listening', 'Interrupción detectada — escuchando');
          return;
        }

        const parts = msg.serverContent?.modelTurn?.parts;
        if (parts && parts.length > 0) {
          for (const part of parts) {
            if (part.inlineData?.data) {
              this.callbacks.onState('speaking', 'KIMO hablando...');
              this.callbacks.onAudioOut(
                part.inlineData.mimeType || 'audio/pcm;rate=24000',
                part.inlineData.data
              );
            }
            if (part.text && this.callbacks.onTextOut) {
              this.callbacks.onTextOut(part.text);
            }
          }
        }

        if (msg.serverContent?.turnComplete) {
          this.callbacks.onState('listening', 'KIMO te escucha en tiempo real');
        }
      } catch (err) {
        console.error('[GeminiLive] Error procesando mensaje:', err);
      }
    });

    ws.on('error', (err) => {
      console.error('[GeminiLive] Error WS:', err);
      if (!this.closed) {
        this.callbacks.onState('error', `Error de conexión de voz: ${err.message}`);
      }
    });

    ws.on('close', (code, reason) => {
      this.ready = false;
      this.ws = null;
      if (!this.closed) {
        const why = reason.toString('utf-8') || `código ${code}`;
        this.callbacks.onState('idle', `Sesión de voz cerrada (${why})`);
      }
    });
  }

  sendAudioChunk(mimeType: string, base64Data: string): void {
    if (!this.ws || !this.ready || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          mediaChunks: [
            {
              mimeType,
              data: base64Data,
            },
          ],
        },
      })
    );
  }

  stop(): void {
    this.closed = true;
    this.ready = false;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignorar error al cerrar
      }
      this.ws = null;
    }
    this.callbacks.onState('idle', 'Voz en reposo');
  }
}
