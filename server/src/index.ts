import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  ClientToServerMessage,
  DocCategory,
  EccSkillId,
  PcCommandName,
  PcToServerMessage,
  ServerToClientMessage,
  ServerToPcMessage,
  SystemStatus,
} from '@kimo/shared';
import { config, isGeminiEnabled } from './config.js';
import { MemoryStore } from './memoryStore.js';
import { generateKimoTextReply } from './geminiText.js';
import { GeminiLiveSession } from './geminiLive.js';
import { getCachedWeather, getWeather } from './weather.js';
import { extractDocumentText } from './docParser.js';
import { extractContinuousLearning } from './eccEngine.js';
import type { ToolExecutionContext } from './tools.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

const memoryStore = new MemoryStore();

interface ClientSession {
  ws: WebSocket;
  authenticated: boolean;
  clientName: string;
  liveSession: GeminiLiveSession | null;
}
const clients = new Set<ClientSession>();

interface PcAgentState {
  ws: WebSocket;
  pcName: string;
  platform: string;
  lastHeartbeat: number;
}
let pcAgent: PcAgentState | null = null;

interface PcExecOutcome {
  ok: boolean;
  summary: string;
  data?: unknown;
}

const pendingPcRequests = new Map<
  string,
  {
    command: PcCommandName;
    resolve: (outcome: PcExecOutcome) => void;
    timer: NodeJS.Timeout;
  }
>();

function getSystemStatus(): SystemStatus {
  return {
    brainMode: isGeminiEnabled() ? 'gemini' : 'demo',
    voiceReady: isGeminiEnabled(),
    pcConnected: pcAgent !== null && pcAgent.ws.readyState === WebSocket.OPEN,
    pcName: pcAgent?.pcName ?? null,
  };
}

function sendToClient(ws: WebSocket, msg: ServerToClientMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastToClients(msg: ServerToClientMessage): void {
  for (const client of clients) {
    if (client.authenticated) {
      sendToClient(client.ws, msg);
    }
  }
}

function sendToPc(msg: ServerToPcMessage): boolean {
  if (!pcAgent || pcAgent.ws.readyState !== WebSocket.OPEN) {
    return false;
  }
  pcAgent.ws.send(JSON.stringify(msg));
  return true;
}

function execPcCommand(
  command: PcCommandName,
  payload?: Record<string, unknown>
): Promise<PcExecOutcome> {
  if (!pcAgent || pcAgent.ws.readyState !== WebSocket.OPEN) {
    return Promise.resolve({
      ok: false,
      summary: 'Tu PC no está conectado en este momento.',
    });
  }

  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    const timer = setTimeout(() => {
      pendingPcRequests.delete(requestId);
      resolve({
        ok: false,
        summary: 'El agente de PC no respondió a tiempo.',
      });
    }, 12_000);

    pendingPcRequests.set(requestId, { command, resolve, timer });
    sendToPc({
      type: 'pc_exec',
      requestId,
      command,
      payload,
    });
  });
}

function createToolCtx(source: 'chat' | 'voice'): ToolExecutionContext {
  return {
    source,
    isAgentShieldEnabled: () => memoryStore.getEcc().agentShield,
    recordAudit: (action, status, detail) => {
      memoryStore.addAuditEntry({ source, action, status, detail });
      broadcastToClients({ type: 'ecc_data', ecc: memoryStore.getEcc() });
    },
    execPc: execPcCommand,
    addTask: (title, dueTime) => {
      memoryStore.addTask(title, dueTime);
      broadcastToClients({ type: 'tasks_data', items: memoryStore.getTasks() });
    },
    addMemory: (note) => {
      memoryStore.addMemory(note);
      broadcastToClients({ type: 'memory_data', items: memoryStore.getMemories() });
    },
    setEccSkill: (skill: EccSkillId) => {
      memoryStore.setEccSkill(skill);
      broadcastToClients({ type: 'ecc_data', ecc: memoryStore.getEcc() });
    },
  };
}

app.get('/health', (_req, res) => {
  res.json({
    service: 'kimo-brain',
    status: 'ok',
    phase: '2+ECC',
    eccSkill: memoryStore.getEcc().activeSkill,
    ...getSystemStatus(),
    connectedClients: clients.size,
    docsCount: memoryStore.getDocs().length,
    tasksCount: memoryStore.getTasks().length,
  });
});

app.post('/api/docs/upload', async (req, res) => {
  const token = String(req.headers['x-kimo-token'] ?? '');
  if (token !== config.authToken) {
    res.status(401).json({ error: 'Token de acceso inválido.' });
    return;
  }

  const { fileName, title, category, base64Data } = req.body as {
    fileName?: string;
    title?: string;
    category?: DocCategory;
    base64Data?: string;
  };

  if (!fileName || !base64Data) {
    res.status(400).json({ error: 'Falta fileName o base64Data.' });
    return;
  }

  try {
    const buffer = Buffer.from(base64Data, 'base64');
    const extracted = await extractDocumentText(fileName, buffer);
    const validCategory: DocCategory =
      category && ['proyecto', 'personal', 'documento', 'nota'].includes(category)
        ? category
        : 'documento';

    const doc = memoryStore.addDoc({
      title: title?.trim() || fileName.replace(/\.[^.]+$/, ''),
      category: validCategory,
      content: extracted,
      fileName,
    });

    broadcastToClients({ type: 'docs_data', items: memoryStore.getDocs() });
    res.json({ ok: true, doc });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error procesando el archivo.';
    res.status(400).json({ error: message });
  }
});

const webDistDir = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

const server = http.createServer(app);
const clientWss = new WebSocketServer({ noServer: true });
const pcWss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host}`);

  if (url.pathname === '/ws/client') {
    clientWss.handleUpgrade(request, socket, head, (ws) => {
      clientWss.emit('connection', ws, request);
    });
  } else if (url.pathname === '/ws/pc') {
    pcWss.handleUpgrade(request, socket, head, (ws) => {
      pcWss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

clientWss.on('connection', (ws) => {
  const session: ClientSession = {
    ws,
    authenticated: false,
    clientName: 'Dispositivo',
    liveSession: null,
  };
  clients.add(session);

  ws.on('message', async (raw) => {
    let msg: ClientToServerMessage;
    try {
      msg = JSON.parse(raw.toString('utf-8')) as ClientToServerMessage;
    } catch {
      return;
    }

    if (msg.type === 'auth') {
      if (msg.token !== config.authToken) {
        sendToClient(ws, { type: 'auth_error', reason: 'Token de acceso inválido.' });
        return;
      }
      session.authenticated = true;
      session.clientName = msg.clientName || 'Dispositivo';
      sendToClient(ws, { type: 'auth_ok', status: getSystemStatus() });
      sendToClient(ws, { type: 'history_sync', messages: memoryStore.getMessages() });
      sendToClient(ws, { type: 'memory_data', items: memoryStore.getMemories() });
      sendToClient(ws, { type: 'tasks_data', items: memoryStore.getTasks() });
      sendToClient(ws, { type: 'docs_data', items: memoryStore.getDocs() });
      sendToClient(ws, { type: 'ecc_data', ecc: memoryStore.getEcc() });

      void getWeather().then((weather) => {
        sendToClient(ws, { type: 'weather_data', weather });
      });
      return;
    }

    if (!session.authenticated) {
      sendToClient(ws, { type: 'auth_error', reason: 'Debes autenticarte primero.' });
      return;
    }

    switch (msg.type) {
      case 'chat_text': {
        const text = msg.text.trim();
        if (!text) return;

        const userMsg = memoryStore.addMessage('user', text);
        broadcastToClients({ type: 'chat_message', message: userMsg });

        // Hook ECC: Aprendizaje continuo automático
        if (memoryStore.getEcc().continuousLearning) {
          const learned = extractContinuousLearning(text, memoryStore.getMemories());
          if (learned) {
            memoryStore.addMemory(learned);
            memoryStore.addAuditEntry({
              source: 'learning',
              action: 'continuous_learning',
              status: 'learned',
              detail: learned,
            });
            broadcastToClients({ type: 'memory_data', items: memoryStore.getMemories() });
            broadcastToClients({ type: 'ecc_data', ecc: memoryStore.getEcc() });
          }
        }

        try {
          const reply = await generateKimoTextReply({
            userText: text,
            systemPrompt: memoryStore.buildSystemPrompt(getCachedWeather()),
            recentMessages: memoryStore.getMessages(),
            pcConnected: getSystemStatus().pcConnected,
            pcName: getSystemStatus().pcName,
            toolCtx: createToolCtx('chat'),
          });
          const kimoMsg = memoryStore.addMessage('kimo', reply.text, reply.sources);
          broadcastToClients({ type: 'chat_message', message: kimoMsg });
        } catch (err) {
          const errText = err instanceof Error ? err.message : 'Error desconocido';
          const sysMsg = memoryStore.addMessage('system', `Error generando respuesta: ${errText}`);
          broadcastToClients({ type: 'chat_message', message: sysMsg });
        }
        break;
      }

      case 'voice_start': {
        session.liveSession?.stop();
        const live = new GeminiLiveSession(
          memoryStore.buildSystemPrompt(getCachedWeather()),
          {
            onState: (state, detail) => {
              sendToClient(ws, { type: 'voice_state', state, detail });
            },
            onAudioOut: (mimeType, data) => {
              sendToClient(ws, { type: 'voice_audio_out', mimeType, data });
            },
            onInterrupted: () => {
              sendToClient(ws, { type: 'voice_interrupted' });
            },
          },
          createToolCtx('voice')
        );
        session.liveSession = live;
        live.start();
        break;
      }

      case 'voice_audio': {
        session.liveSession?.sendAudioChunk(msg.mimeType, msg.data);
        break;
      }

      case 'voice_stop': {
        session.liveSession?.stop();
        session.liveSession = null;
        break;
      }

      case 'memory_add': {
        if (!msg.note.trim()) return;
        memoryStore.addMemory(msg.note);
        broadcastToClients({ type: 'memory_data', items: memoryStore.getMemories() });
        break;
      }

      case 'memory_delete': {
        memoryStore.deleteMemory(msg.id);
        broadcastToClients({ type: 'memory_data', items: memoryStore.getMemories() });
        break;
      }

      case 'memory_list': {
        sendToClient(ws, { type: 'memory_data', items: memoryStore.getMemories() });
        break;
      }

      case 'task_add': {
        if (!msg.title.trim()) return;
        memoryStore.addTask(msg.title, msg.dueTime);
        broadcastToClients({ type: 'tasks_data', items: memoryStore.getTasks() });
        break;
      }

      case 'task_toggle': {
        memoryStore.toggleTask(msg.id);
        broadcastToClients({ type: 'tasks_data', items: memoryStore.getTasks() });
        break;
      }

      case 'task_delete': {
        memoryStore.deleteTask(msg.id);
        broadcastToClients({ type: 'tasks_data', items: memoryStore.getTasks() });
        break;
      }

      case 'doc_add': {
        if (!msg.content.trim()) return;
        memoryStore.addDoc({
          title: msg.title,
          category: msg.category,
          content: msg.content,
          fileName: msg.fileName,
        });
        broadcastToClients({ type: 'docs_data', items: memoryStore.getDocs() });
        break;
      }

      case 'doc_delete': {
        memoryStore.deleteDoc(msg.id);
        broadcastToClients({ type: 'docs_data', items: memoryStore.getDocs() });
        break;
      }

      case 'weather_refresh': {
        const weather = await getWeather(msg.city, true);
        broadcastToClients({ type: 'weather_data', weather });
        break;
      }

      case 'ecc_set_skill': {
        memoryStore.setEccSkill(msg.skill);
        broadcastToClients({ type: 'ecc_data', ecc: memoryStore.getEcc() });
        break;
      }

      case 'ecc_set_flags': {
        memoryStore.setEccFlags({
          continuousLearning: msg.continuousLearning,
          agentShield: msg.agentShield,
        });
        broadcastToClients({ type: 'ecc_data', ecc: memoryStore.getEcc() });
        break;
      }

      case 'ecc_rule_add': {
        if (!msg.text.trim()) return;
        memoryStore.addEccRule(msg.text);
        broadcastToClients({ type: 'ecc_data', ecc: memoryStore.getEcc() });
        break;
      }

      case 'ecc_rule_toggle': {
        memoryStore.toggleEccRule(msg.id);
        broadcastToClients({ type: 'ecc_data', ecc: memoryStore.getEcc() });
        break;
      }

      case 'ecc_rule_delete': {
        memoryStore.deleteEccRule(msg.id);
        broadcastToClients({ type: 'ecc_data', ecc: memoryStore.getEcc() });
        break;
      }

      case 'pc_command': {
        const outcome = await execPcCommand(msg.command, msg.payload);
        memoryStore.addAuditEntry({
          source: 'ui',
          action: msg.command,
          status: outcome.ok ? 'allowed' : 'blocked',
          detail: outcome.summary.slice(0, 140),
        });
        broadcastToClients({ type: 'ecc_data', ecc: memoryStore.getEcc() });
        sendToClient(ws, {
          type: 'pc_result',
          ok: outcome.ok,
          command: msg.command,
          summary: outcome.summary,
          data: outcome.data,
        });
        break;
      }
    }
  });

  ws.on('close', () => {
    session.liveSession?.stop();
    clients.delete(session);
  });
});

pcWss.on('connection', (ws) => {
  let authed = false;

  ws.on('message', (raw) => {
    let msg: PcToServerMessage;
    try {
      msg = JSON.parse(raw.toString('utf-8')) as PcToServerMessage;
    } catch {
      return;
    }

    if (msg.type === 'pc_hello') {
      if (msg.token !== config.authToken) {
        const errMsg: ServerToPcMessage = {
          type: 'pc_auth_error',
          reason: 'Token de agente PC inválido.',
        };
        ws.send(JSON.stringify(errMsg));
        ws.close();
        return;
      }

      authed = true;
      pcAgent = {
        ws,
        pcName: msg.pcName || 'PC-Windows',
        platform: msg.platform || 'win32',
        lastHeartbeat: Date.now(),
      };
      ws.send(JSON.stringify({ type: 'pc_auth_ok' } satisfies ServerToPcMessage));
      console.log(`[KIMO Brain] Agente PC conectado: ${pcAgent.pcName} (${pcAgent.platform})`);
      broadcastToClients({ type: 'status', status: getSystemStatus() });
      return;
    }

    if (!authed) return;

    if (msg.type === 'pc_heartbeat' && pcAgent && pcAgent.ws === ws) {
      pcAgent.lastHeartbeat = Date.now();
      return;
    }

    if (msg.type === 'pc_exec_result') {
      const pending = pendingPcRequests.get(msg.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingPcRequests.delete(msg.requestId);
        pending.resolve({
          ok: msg.ok,
          summary: msg.summary,
          data: msg.data,
        });
      }
    }
  });

  ws.on('close', () => {
    if (pcAgent && pcAgent.ws === ws) {
      console.log(`[KIMO Brain] Agente PC desconectado: ${pcAgent.pcName}`);
      pcAgent = null;
      broadcastToClients({ type: 'status', status: getSystemStatus() });
    }
  });
});

void getWeather();

server.listen(config.port, () => {
  console.log(`\n🧠 KIMO Brain Fase 2 + ECC escuchando en http://localhost:${config.port}`);
  console.log(
    `   Modo IA: ${
      isGeminiEnabled()
        ? 'GEMINI ACTIVO (Texto + Live Voz + Google Search + Manos PC + ECC)'
        : 'DEMO LOCAL (agrega GEMINI_API_KEY en .env)'
    }`
  );
  console.log(`   ECC Skill: ${memoryStore.getEcc().activeSkill} | Bóveda: ${memoryStore.getDocs().length} doc(s)`);
  console.log(`   WS Clientes: ws://localhost:${config.port}/ws/client`);
  console.log(`   WS Agente PC: ws://localhost:${config.port}/ws/pc\n`);
});
