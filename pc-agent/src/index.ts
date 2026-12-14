import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import WebSocket from 'ws';
import type { PcCommandName, PcToServerMessage, ServerToPcMessage } from '@kimo/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const SERVER_WS_URL = process.env.KIMO_SERVER_WS_URL || 'ws://localhost:8787/ws/pc';
const AUTH_TOKEN = process.env.KIMO_AUTH_TOKEN || 'kimo-dev-token';
const PC_NAME = process.env.KIMO_PC_NAME || os.hostname();

// Mapeo seguro de aplicaciones comunes en Windows
const APP_MAP: Record<string, { target: string; label: string }> = {
  chrome: { target: 'chrome', label: 'Google Chrome' },
  'google chrome': { target: 'chrome', label: 'Google Chrome' },
  navegador: { target: 'chrome', label: 'Google Chrome' },
  edge: { target: 'msedge', label: 'Microsoft Edge' },
  calculadora: { target: 'calc', label: 'Calculadora' },
  calc: { target: 'calc', label: 'Calculadora' },
  'bloc de notas': { target: 'notepad', label: 'Bloc de notas' },
  notepad: { target: 'notepad', label: 'Bloc de notas' },
  word: { target: 'winword', label: 'Microsoft Word' },
  excel: { target: 'excel', label: 'Microsoft Excel' },
  powerpoint: { target: 'powerpnt', label: 'Microsoft PowerPoint' },
  explorador: { target: 'explorer', label: 'Explorador de archivos' },
  archivos: { target: 'explorer', label: 'Explorador de archivos' },
  explorer: { target: 'explorer', label: 'Explorador de archivos' },
  vscode: { target: 'code', label: 'Visual Studio Code' },
  'vs code': { target: 'code', label: 'Visual Studio Code' },
  whatsapp: { target: 'whatsapp:', label: 'WhatsApp' },
  spotify: { target: 'spotify:', label: 'Spotify' },
  terminal: { target: 'wt', label: 'Terminal de Windows' },
  paint: { target: 'mspaint', label: 'Paint' },
};

function getDesktopDir(): string {
  const oneDriveDesktop = path.join(os.homedir(), 'OneDrive', 'Desktop');
  if (fs.existsSync(oneDriveDesktop)) return oneDriveDesktop;
  return path.join(os.homedir(), 'Desktop');
}

function getAllowedRoots(): string[] {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'OneDrive', 'Desktop'),
    path.join(home, 'Desktop'),
    path.join(home, 'OneDrive', 'Documents'),
    path.join(home, 'Documents'),
    path.join(home, 'Downloads'),
  ];
  return Array.from(new Set(candidates.filter((p) => fs.existsSync(p))));
}

function isPathInsideAllowedRoots(targetPath: string): boolean {
  const resolved = path.resolve(targetPath).toLowerCase();
  return getAllowedRoots().some((root) => {
    const r = path.resolve(root).toLowerCase();
    return resolved === r || resolved.startsWith(r + path.sep);
  });
}

function launchTarget(target: string): void {
  const child = spawn('cmd.exe', ['/c', 'start', '', target], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

function formatGb(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function getSystemSummary() {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  const cpus = os.cpus();
  const uptimeHours = (os.uptime() / 3600).toFixed(1);

  return {
    summary: `${PC_NAME} activo — RAM usada ${formatGb(usedMem)} / ${formatGb(totalMem)}, ${cpus.length} núcleos (${cpus[0]?.model ?? 'CPU'}), encendido hace ${uptimeHours} h.`,
    data: {
      hostname: os.hostname(),
      platform: os.platform(),
      release: os.release(),
      cpuCount: cpus.length,
      totalMemGb: Number((totalMem / 1024 ** 3).toFixed(2)),
      freeMemGb: Number((freeMem / 1024 ** 3).toFixed(2)),
      uptimeHours: Number(uptimeHours),
    },
  };
}

function listDesktopFiles() {
  const desktop = getDesktopDir();
  const entries = fs.readdirSync(desktop, { withFileTypes: true });
  const items = entries
    .filter((e) => !e.name.startsWith('.'))
    .slice(0, 30)
    .map((e) => ({
      name: e.name,
      type: e.isDirectory() ? 'carpeta' : 'archivo',
      path: path.join(desktop, e.name),
    }));

  const names = items.map((i) => `${i.type === 'carpeta' ? '[Carpeta]' : '[Archivo]'} ${i.name}`);
  return {
    summary:
      items.length > 0
        ? `Encontré ${items.length} elementos en tu Escritorio:\n${names.join('\n')}`
        : 'Tu Escritorio está vacío.',
    data: { desktop, items },
  };
}

function searchUserFiles(query: string) {
  const q = query.trim().toLowerCase();
  if (!q) {
    return { ok: false, summary: 'Indica un nombre o palabra clave para buscar.' };
  }

  const results: Array<{ name: string; path: string; type: string }> = [];
  const skipDirs = new Set(['node_modules', '.git', 'dist', '.next', '.cache', '__pycache__']);
  const maxResults = 20;

  function walk(dir: string, depth: number): void {
    if (depth > 3 || results.length >= maxResults) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (results.length >= maxResults) return;
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(dir, entry.name);

      if (entry.name.toLowerCase().includes(q)) {
        results.push({
          name: entry.name,
          path: fullPath,
          type: entry.isDirectory() ? 'carpeta' : 'archivo',
        });
      }

      if (entry.isDirectory() && !skipDirs.has(entry.name)) {
        walk(fullPath, depth + 1);
      }
    }
  }

  for (const root of getAllowedRoots()) {
    walk(root, 0);
  }

  if (results.length === 0) {
    return {
      ok: true,
      summary: `No encontré archivos ni carpetas con "${query}" en Escritorio, Documentos o Descargas.`,
      data: { results: [] },
    };
  }

  const lines = results.map((r) => `- [${r.type}] ${r.name} (${r.path})`);
  return {
    ok: true,
    summary: `Encontré ${results.length} resultado(s) para "${query}":\n${lines.join('\n')}`,
    data: { results },
  };
}

function readUserFile(filePath: string) {
  const trimmed = filePath.trim();
  if (!trimmed) {
    return { ok: false, summary: 'Falta la ruta del archivo a leer.' };
  }

  // Si solo pasan un nombre de archivo, buscarlo primero en el Escritorio
  let resolved = path.isAbsolute(trimmed) ? trimmed : path.join(getDesktopDir(), trimmed);
  if (!fs.existsSync(resolved)) {
    const search = searchUserFiles(trimmed);
    const first = (search.data as { results?: Array<{ path: string; type: string }> } | undefined)
      ?.results?.find((r) => r.type === 'archivo');
    if (first) resolved = first.path;
  }

  if (!fs.existsSync(resolved)) {
    return { ok: false, summary: `No encontré el archivo "${trimmed}".` };
  }
  if (!isPathInsideAllowedRoots(resolved)) {
    return {
      ok: false,
      summary: 'Por seguridad, solo puedo leer archivos dentro de Escritorio, Documentos o Descargas.',
    };
  }

  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    return { ok: false, summary: `"${resolved}" es una carpeta, no un archivo.` };
  }

  const content = fs.readFileSync(resolved, 'utf-8').slice(0, 6000);
  return {
    ok: true,
    summary: `Contenido de ${path.basename(resolved)}:\n\n${content}`,
    data: { path: resolved, length: stat.size },
  };
}

function createDesktopNote(fileName: string, content: string) {
  const safeBase = (fileName || 'nota-kimo')
    .replace(/[<>:"/\\|?*]/g, '-')
    .trim();
  const finalName = /\.(txt|md)$/i.test(safeBase) ? safeBase : `${safeBase}.txt`;
  const targetPath = path.join(getDesktopDir(), finalName);

  fs.writeFileSync(targetPath, content, 'utf-8');
  return {
    ok: true,
    summary: `Nota guardada en tu Escritorio: ${finalName}`,
    data: { path: targetPath },
  };
}

function executeCommand(
  command: PcCommandName,
  payload?: Record<string, unknown>
): { ok: boolean; summary: string; data?: unknown } {
  try {
    switch (command) {
      case 'ping':
        return {
          ok: true,
          summary: `Pong desde ${PC_NAME} (${new Date().toLocaleTimeString()}).`,
        };

      case 'system_info': {
        const info = getSystemSummary();
        return { ok: true, summary: info.summary, data: info.data };
      }

      case 'open_app': {
        const rawApp = String(payload?.app ?? '').trim().toLowerCase();
        if (!rawApp) {
          return { ok: false, summary: 'Indica qué aplicación quieres abrir.' };
        }
        const entry = APP_MAP[rawApp];
        if (!entry) {
          const supported = Object.keys(APP_MAP).slice(0, 10).join(', ');
          return {
            ok: false,
            summary: `Aplicación "${rawApp}" no está en la lista segura. Puedo abrir: ${supported}, WhatsApp, Spotify, Terminal.`,
          };
        }
        launchTarget(entry.target);
        return { ok: true, summary: `Abrí ${entry.label} en ${PC_NAME}.` };
      }

      case 'open_url': {
        let rawUrl = String(payload?.url ?? '').trim();
        if (!rawUrl) {
          return { ok: false, summary: 'Falta la dirección web (URL) para abrir.' };
        }
        if (!/^https?:\/\//i.test(rawUrl)) {
          rawUrl = `https://${rawUrl}`;
        }
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return { ok: false, summary: 'Solo se permiten direcciones http:// o https://.' };
        }
        launchTarget(parsed.toString());
        return { ok: true, summary: `Abrí ${parsed.toString()} en el navegador de ${PC_NAME}.` };
      }

      case 'list_desktop': {
        const res = listDesktopFiles();
        return { ok: true, summary: res.summary, data: res.data };
      }

      case 'search_files': {
        const query = String(payload?.query ?? '').trim();
        return searchUserFiles(query);
      }

      case 'read_file': {
        const filePath = String(payload?.path ?? '').trim();
        return readUserFile(filePath);
      }

      case 'create_note_file': {
        const fileName = String(payload?.fileName ?? 'nota-kimo.txt').trim();
        const content = String(payload?.content ?? '').trim();
        if (!content) {
          return { ok: false, summary: 'Falta el contenido de la nota.' };
        }
        return createDesktopNote(fileName, content);
      }

      default:
        return { ok: false, summary: `Comando "${String(command)}" no reconocido.` };
    }
  } catch (err) {
    return {
      ok: false,
      summary: `Error ejecutando ${command}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function connect(): void {
  console.log(`[KIMO PC Agent] Conectando a ${SERVER_WS_URL} como "${PC_NAME}"...`);
  const ws = new WebSocket(SERVER_WS_URL);
  let heartbeatTimer: NodeJS.Timeout | null = null;

  const send = (msg: PcToServerMessage) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  };

  ws.on('open', () => {
    send({
      type: 'pc_hello',
      token: AUTH_TOKEN,
      pcName: PC_NAME,
      platform: `${os.platform()} ${os.release()}`,
    });
  });

  ws.on('message', (raw) => {
    let msg: ServerToPcMessage;
    try {
      msg = JSON.parse(raw.toString('utf-8')) as ServerToPcMessage;
    } catch {
      return;
    }

    if (msg.type === 'pc_auth_ok') {
      console.log(`[KIMO PC Agent] Conectado y autenticado con el Cerebro de KIMO (Fase 2 activa).`);
      heartbeatTimer = setInterval(() => {
        send({ type: 'pc_heartbeat', timestamp: new Date().toISOString() });
      }, 30_000);
      return;
    }

    if (msg.type === 'pc_auth_error') {
      console.error(`[KIMO PC Agent] Error de autenticación: ${msg.reason}`);
      return;
    }

    if (msg.type === 'pc_exec') {
      console.log(`[KIMO PC Agent] Ejecutando comando: ${msg.command}`, msg.payload ?? '');
      const result = executeCommand(msg.command, msg.payload);
      send({
        type: 'pc_exec_result',
        requestId: msg.requestId,
        ok: result.ok,
        summary: result.summary,
        data: result.data,
      });
    }
  });

  ws.on('close', () => {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    console.log('[KIMO PC Agent] Desconectado. Reintentando en 5 segundos...');
    setTimeout(connect, 5_000);
  });

  ws.on('error', (err) => {
    console.error(`[KIMO PC Agent] Error de conexión: ${err.message}`);
  });
}

connect();
