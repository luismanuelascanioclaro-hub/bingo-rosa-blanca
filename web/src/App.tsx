import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  CheckCircle2,
  Circle,
  Clock,
  CloudSun,
  Cpu,
  ExternalLink,
  FileText,
  Globe,
  ListTodo,
  Mic,
  MicOff,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import type {
  ChatMessage,
  ClientToServerMessage,
  DocCategory,
  EccSkillId,
  EccState,
  KnowledgeDoc,
  MemoryItem,
  ServerToClientMessage,
  SystemStatus,
  TaskItem,
  VoiceState,
  WeatherInfo,
} from '@kimo/shared';
import { KimoAudioEngine } from './lib/audio';

type ActiveTab = 'core' | 'tasks' | 'vault' | 'ecc' | 'memory';

const ECC_SKILL_LIST: Array<{ id: EccSkillId; name: string; desc: string }> = [
  { id: 'general', name: 'Núcleo Jarvis', desc: 'Equilibrado, ágil y proactivo' },
  { id: 'planner', name: 'Planificador ECC', desc: 'Fases: Plan → Ejecución → Verificación' },
  { id: 'business', name: 'Estratega Negocios', desc: 'Alfa Transportes, finanzas y operación' },
  { id: 'researcher', name: 'Investigador Web', desc: 'Datos en vivo, comparativas y fuentes' },
  { id: 'coder', name: 'Arquitecto Tech', desc: 'Código limpio, depuración y automatización' },
];

function getDefaultWsUrl(): string {
  const saved = localStorage.getItem('kimo_ws_url');
  if (saved) return saved;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (window.location.port === '5173') {
    return `${proto}//${window.location.hostname}:8787/ws/client`;
  }
  return `${proto}//${window.location.host}/ws/client`;
}

function getHttpBaseFromWs(wsUrl: string): string {
  try {
    const u = new URL(wsUrl);
    u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
    u.pathname = '';
    u.search = '';
    return u.toString().replace(/\/$/, '');
  } catch {
    return window.location.origin;
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

export function App() {
  const [wsUrl, setWsUrl] = useState<string>(getDefaultWsUrl);
  const [token, setToken] = useState<string>(
    () => localStorage.getItem('kimo_token') || 'cambia-este-token-secreto'
  );
  const [connected, setConnected] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [status, setStatus] = useState<SystemStatus>({
    brainMode: 'demo',
    voiceReady: false,
    pcConnected: false,
    pcName: null,
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('core');
  const [now, setNow] = useState<Date>(() => new Date());
  const [weather, setWeather] = useState<WeatherInfo | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [ecc, setEcc] = useState<EccState>({
    activeSkill: 'general',
    continuousLearning: true,
    agentShield: true,
    rules: [],
    auditLog: [],
  });

  const [input, setInput] = useState('');
  const [memoryInput, setMemoryInput] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskTime, setTaskTime] = useState('');
  const [ruleInput, setRuleInput] = useState('');

  // Bóveda de documentos
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<DocCategory>('proyecto');
  const [docContent, setDocContent] = useState('');
  const [showNewDocForm, setShowNewDocForm] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);

  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [voiceDetail, setVoiceDetail] = useState('Toca el núcleo de KIMO para hablar');
  const [audioLevel, setAudioLevel] = useState(0);
  const [showSettings, setShowSettings] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const audioRef = useRef<KimoAudioEngine | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sendWs = (msg: ClientToServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  };

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    audioRef.current = new KimoAudioEngine();
    return () => {
      audioRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (activeTab === 'core') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, activeTab]);

  const connectBrain = (targetUrl: string, targetToken: string) => {
    wsRef.current?.close();
    setAuthError(null);

    const ws = new WebSocket(targetUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'auth',
          token: targetToken,
          clientName: /Android/i.test(navigator.userAgent) ? 'Android-PWA' : 'Escritorio-PWA',
        } satisfies ClientToServerMessage)
      );
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as ServerToClientMessage;
        switch (msg.type) {
          case 'auth_ok':
            setConnected(true);
            setAuthError(null);
            setStatus(msg.status);
            break;
          case 'auth_error':
            setConnected(false);
            setAuthError(msg.reason);
            break;
          case 'status':
            setStatus(msg.status);
            break;
          case 'history_sync':
            setMessages(msg.messages);
            break;
          case 'chat_message':
            setMessages((prev) => [...prev, msg.message]);
            break;
          case 'memory_data':
            setMemories(msg.items);
            break;
          case 'tasks_data':
            setTasks(msg.items);
            break;
          case 'docs_data':
            setDocs(msg.items);
            break;
          case 'weather_data':
            setWeather(msg.weather);
            break;
          case 'ecc_data':
            setEcc(msg.ecc);
            break;
          case 'voice_state':
            setVoiceState(msg.state);
            if (msg.detail) setVoiceDetail(msg.detail);
            if (msg.state === 'idle' || msg.state === 'error') {
              audioRef.current?.stopCapture();
              setAudioLevel(0);
            }
            break;
          case 'voice_audio_out':
            audioRef.current?.playPcmChunk(msg.data, 24000);
            break;
          case 'voice_interrupted':
            audioRef.current?.interruptPlayback();
            break;
          case 'pc_result':
            setMessages((prev) => [
              ...prev,
              {
                id: crypto.randomUUID(),
                role: 'system',
                text: `[PC ${msg.command}] ${msg.summary}`,
                timestamp: new Date().toISOString(),
              },
            ]);
            break;
        }
      } catch {
        // ignorar JSON malformado
      }
    };

    ws.onclose = () => {
      setConnected(false);
      setVoiceState('idle');
      audioRef.current?.stopCapture();
      setAudioLevel(0);
    };
  };

  useEffect(() => {
    connectBrain(wsUrl, token);
    return () => {
      wsRef.current?.close();
    };
  }, []);

  const toggleVoice = async () => {
    if (!connected) {
      setVoiceDetail('Primero conecta con el Cerebro de KIMO.');
      return;
    }

    if (voiceState === 'listening' || voiceState === 'speaking' || voiceState === 'connecting') {
      audioRef.current?.stopCapture();
      audioRef.current?.interruptPlayback();
      sendWs({ type: 'voice_stop' });
      setVoiceState('idle');
      setVoiceDetail('Toca el núcleo de KIMO para hablar');
      setAudioLevel(0);
      return;
    }

    try {
      setVoiceState('connecting');
      setVoiceDetail('Activando micrófono y conectando con KIMO...');
      sendWs({ type: 'voice_start' });

      await audioRef.current?.startCapture(
        (mimeType, data) => {
          sendWs({ type: 'voice_audio', mimeType, data });
        },
        (level) => setAudioLevel(level)
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo acceder al micrófono.';
      setVoiceState('error');
      setVoiceDetail(msg);
      sendWs({ type: 'voice_stop' });
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || !connected) return;
    sendWs({ type: 'chat_text', text: trimmed });
    setInput('');
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    localStorage.setItem('kimo_ws_url', wsUrl.trim());
    localStorage.setItem('kimo_token', token.trim());
    setShowSettings(false);
    connectBrain(wsUrl.trim(), token.trim());
  };

  const handleAddMemory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memoryInput.trim()) return;
    sendWs({ type: 'memory_add', note: memoryInput.trim() });
    setMemoryInput('');
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    sendWs({ type: 'task_add', title: taskTitle.trim(), dueTime: taskTime.trim() || undefined });
    setTaskTitle('');
    setTaskTime('');
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleInput.trim()) return;
    sendWs({ type: 'ecc_rule_add', text: ruleInput.trim() });
    setRuleInput('');
  };

  const handleAddManualDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim() || !docContent.trim()) return;
    sendWs({
      type: 'doc_add',
      title: docTitle.trim(),
      category: docCategory,
      content: docContent.trim(),
    });
    setDocTitle('');
    setDocContent('');
    setShowNewDocForm(false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadStatus(`Procesando ${file.name}...`);

    try {
      const base64Data = await fileToBase64(file);
      const baseUrl = getHttpBaseFromWs(wsUrl);
      const res = await fetch(`${baseUrl}/api/docs/upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-kimo-token': token,
        },
        body: JSON.stringify({
          fileName: file.name,
          category: 'documento',
          base64Data,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || data.error) {
        setUploadStatus(`Error: ${data.error || 'No se pudo cargar el archivo.'}`);
      } else {
        setUploadStatus(`"${file.name}" cargado en la Bóveda de KIMO.`);
      }
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : 'Error subiendo archivo.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const pendingTasksCount = tasks.filter((t) => !t.done).length;
  const activeSkillObj =
    ECC_SKILL_LIST.find((s) => s.id === ecc.activeSkill) ?? ECC_SKILL_LIST[0];
  const orbScale = 1 + audioLevel * 0.16;

  const timeStr = now.toLocaleTimeString('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const dateStr = now.toLocaleDateString('es-CO', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  return (
    <div className="app-shell">
      <header className="hud-header">
        <div className="brand">
          <span className="brand-dot" />
          <h1>KIMO</h1>
          <span className="ecc-chip" onClick={() => setActiveTab('ecc')} title="Modo ECC activo">
            <Zap size={11} /> {activeSkillObj.name}
          </span>
        </div>

        <div className="status-pills">
          <span className={`pill ${connected ? 'ok' : 'warn'}`}>
            {connected ? <Wifi size={13} /> : <WifiOff size={13} />}
            {connected ? (status.brainMode === 'gemini' ? 'Gemini + ECC' : 'Demo') : 'Offline'}
          </span>

          <span className={`pill ${status.pcConnected ? 'ok' : ''}`}>
            <Cpu size={13} />
            {status.pcConnected ? status.pcName || 'PC Online' : 'PC Offline'}
          </span>

          <button className="icon-btn" onClick={() => setShowSettings(true)} title="Configuración">
            <Settings size={15} />
          </button>
        </div>
      </header>

      {/* Panel HUD en vivo */}
      <section className="hud-strip">
        <div className="hud-card">
          <div className="hud-card-label">
            <Clock size={12} /> HORA LOCAL
          </div>
          <div className="hud-card-value">{timeStr}</div>
          <div className="hud-card-sub">{dateStr}</div>
        </div>

        <div
          className="hud-card clickable"
          onClick={() => sendWs({ type: 'weather_refresh' })}
          title="Toca para actualizar clima"
        >
          <div className="hud-card-label">
            <CloudSun size={12} /> CLIMA <RefreshCw size={10} style={{ marginLeft: 'auto' }} />
          </div>
          <div className="hud-card-value">{weather ? `${weather.tempC}°C` : '--°C'}</div>
          <div className="hud-card-sub">
            {weather ? `${weather.condition} · ${weather.city.split(',')[0]}` : 'Cargando...'}
          </div>
        </div>

        <div className="hud-card clickable" onClick={() => setActiveTab('tasks')}>
          <div className="hud-card-label">
            <ListTodo size={12} /> AGENDA
          </div>
          <div className="hud-card-value">{pendingTasksCount}</div>
          <div className="hud-card-sub">
            {pendingTasksCount === 1 ? 'tarea pendiente' : 'tareas pendientes'}
          </div>
        </div>

        <div className="hud-card clickable" onClick={() => setActiveTab('vault')}>
          <div className="hud-card-label">
            <BookOpen size={12} /> BÓVEDA
          </div>
          <div className="hud-card-value">{docs.length}</div>
          <div className="hud-card-sub">
            {docs.length === 1 ? 'documento activo' : 'documentos activos'}
          </div>
        </div>
      </section>

      {/* Navegación principal */}
      <nav className="tab-bar tab-bar-5">
        <button
          className={`tab-btn ${activeTab === 'core' ? 'active' : ''}`}
          onClick={() => setActiveTab('core')}
        >
          <Sparkles size={14} /> Núcleo
        </button>
        <button
          className={`tab-btn ${activeTab === 'tasks' ? 'active' : ''}`}
          onClick={() => setActiveTab('tasks')}
        >
          <ListTodo size={14} /> Agenda {pendingTasksCount > 0 ? `(${pendingTasksCount})` : ''}
        </button>
        <button
          className={`tab-btn ${activeTab === 'vault' ? 'active' : ''}`}
          onClick={() => setActiveTab('vault')}
        >
          <BookOpen size={14} /> Bóveda
        </button>
        <button
          className={`tab-btn ${activeTab === 'ecc' ? 'active' : ''}`}
          onClick={() => setActiveTab('ecc')}
        >
          <Shield size={14} /> ECC
        </button>
        <button
          className={`tab-btn ${activeTab === 'memory' ? 'active' : ''}`}
          onClick={() => setActiveTab('memory')}
        >
          <Brain size={14} /> Memoria
        </button>
      </nav>

      {/* TAB 1: NÚCLEO (VOZ + CHAT) */}
      {activeTab === 'core' && (
        <>
          <section className="orb-stage compact">
            <button
              className={`orb-button ${voiceState}`}
              style={{ transform: `scale(${orbScale.toFixed(3)})` }}
              onClick={toggleVoice}
              aria-label="Activar o desactivar voz de KIMO"
            >
              {voiceState === 'listening' || voiceState === 'speaking' ? (
                <Mic size={34} />
              ) : (
                <MicOff size={32} />
              )}
            </button>

            <div className="orb-info">
              <p className="orb-caption">
                {authError ? `Error de acceso: ${authError}` : voiceDetail}
              </p>
              <div className="quick-actions">
                <button
                  className="icon-btn"
                  disabled={!connected || !status.pcConnected}
                  onClick={() => sendWs({ type: 'pc_command', command: 'system_info' })}
                >
                  <Cpu size={13} /> Estado PC
                </button>
                <button
                  className="icon-btn"
                  disabled={!connected || !status.pcConnected}
                  onClick={() => sendWs({ type: 'pc_command', command: 'list_desktop' })}
                >
                  <FileText size={13} /> Escritorio
                </button>
                <button
                  className="icon-btn"
                  disabled={!connected || !status.pcConnected}
                  onClick={() =>
                    sendWs({ type: 'pc_command', command: 'open_app', payload: { app: 'chrome' } })
                  }
                >
                  <Globe size={13} /> Chrome PC
                </button>
                <button
                  className="icon-btn"
                  disabled={!connected}
                  onClick={() => setActiveTab('vault')}
                >
                  <Upload size={13} /> Subir Doc
                </button>
              </div>
            </div>
          </section>

          <main className="chat-panel">
            <div className="chat-list">
              {messages.length === 0 && (
                <div className="msg system">
                  KIMO + ECC listo ({activeSkillObj.name}). Toca el núcleo para hablar o escribe abajo.
                </div>
              )}
              {messages.map((m) => (
                <div key={m.id} className={`msg ${m.role}`}>
                  <div>{m.text}</div>
                  {m.sources && m.sources.length > 0 && (
                    <div className="sources-row">
                      <span className="sources-label">
                        <Globe size={11} /> Fuentes:
                      </span>
                      {m.sources.map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="source-chip"
                        >
                          {src.title.slice(0, 32)} <ExternalLink size={10} />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <form className="chat-form" onSubmit={handleSendText}>
              <input
                className="chat-input"
                placeholder={
                  connected
                    ? 'Habla o escribe a KIMO (proyectos, PC, agenda o web)...'
                    : 'Esperando conexión con el Cerebro...'
                }
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={!connected}
              />
              <button className="send-btn" type="submit" disabled={!connected}>
                <Send size={18} />
              </button>
            </form>
          </main>
        </>
      )}

      {/* TAB 2: AGENDA / TAREAS */}
      {activeTab === 'tasks' && (
        <main className="panel-body">
          <form className="inline-form" onSubmit={handleAddTask}>
            <input
              className="chat-input"
              placeholder="Nueva tarea o recordatorio..."
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              disabled={!connected}
            />
            <input
              className="chat-input time-input"
              placeholder="Hora (ej. 3pm)"
              value={taskTime}
              onChange={(e) => setTaskTime(e.target.value)}
              disabled={!connected}
            />
            <button className="send-btn" type="submit" disabled={!connected}>
              <Plus size={18} />
            </button>
          </form>

          <div className="scroll-list">
            {tasks.length === 0 ? (
              <p className="empty-state">
                No tienes tareas aún. Las que agregues aquí las conoce KIMO al hablarle por voz o chat.
              </p>
            ) : (
              tasks.map((task) => (
                <div key={task.id} className={`list-card ${task.done ? 'done' : ''}`}>
                  <button
                    className="check-btn"
                    onClick={() => sendWs({ type: 'task_toggle', id: task.id })}
                    aria-label="Marcar tarea"
                  >
                    {task.done ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                  </button>
                  <div className="list-card-text">
                    <span className="task-title">{task.title}</span>
                    {task.dueTime && <span className="badge">{task.dueTime}</span>}
                  </div>
                  <button
                    className="danger-btn"
                    onClick={() => sendWs({ type: 'task_delete', id: task.id })}
                    title="Eliminar"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))
            )}
          </div>
        </main>
      )}

      {/* TAB 3: BÓVEDA DE CONOCIMIENTO (DOCS Y PROYECTOS) */}
      {activeTab === 'vault' && (
        <main className="panel-body">
          <div className="vault-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.xlsx,.xls,.csv,.txt,.md,.json"
              style={{ display: 'none' }}
              onChange={handleFileUpload}
            />
            <button
              className="send-btn"
              style={{ padding: '9px 14px', gap: 6 }}
              disabled={!connected || uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} /> {uploading ? 'Procesando...' : 'Subir archivo (PDF / Word / Excel)'}
            </button>
            <button className="icon-btn" onClick={() => setShowNewDocForm((v) => !v)}>
              <Plus size={15} /> {showNewDocForm ? 'Cerrar editor' : 'Nueva ficha / nota'}
            </button>
          </div>

          {uploadStatus && <div className="upload-banner">{uploadStatus}</div>}

          {showNewDocForm && (
            <form className="doc-editor" onSubmit={handleAddManualDoc}>
              <div className="inline-form" style={{ padding: 0 }}>
                <input
                  className="chat-input"
                  placeholder="Título (ej. Tarifas Alfa Transportes)"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                />
                <select
                  className="chat-input select-input"
                  value={docCategory}
                  onChange={(e) => setDocCategory(e.target.value as DocCategory)}
                >
                  <option value="proyecto">Proyecto</option>
                  <option value="personal">Personal</option>
                  <option value="documento">Documento</option>
                  <option value="nota">Nota</option>
                </select>
              </div>
              <textarea
                className="chat-input doc-textarea"
                rows={4}
                placeholder="Pega o escribe aquí la información que quieres que KIMO conozca..."
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
              />
              <div className="modal-actions">
                <button type="submit" className="send-btn" style={{ padding: '8px 16px' }}>
                  Guardar en Bóveda
                </button>
              </div>
            </form>
          )}

          <div className="scroll-list">
            {docs.length === 0 ? (
              <p className="empty-state">
                Sube archivos PDF, Word, Excel o crea fichas de tus proyectos para que KIMO responda usando esa información.
              </p>
            ) : (
              docs.map((doc) => {
                const expanded = expandedDocId === doc.id;
                return (
                  <div key={doc.id} className="doc-card">
                    <div className="doc-card-head">
                      <div
                        className="doc-title-wrap"
                        onClick={() => setExpandedDocId(expanded ? null : doc.id)}
                      >
                        <FileText size={16} className="doc-icon" />
                        <div>
                          <div className="doc-title">{doc.title}</div>
                          <div className="doc-meta">
                            <span className="badge">{doc.category}</span>
                            {doc.fileName && <span>{doc.fileName}</span>}
                            <span>{doc.content.length.toLocaleString()} car.</span>
                          </div>
                        </div>
                      </div>
                      <button
                        className="danger-btn"
                        onClick={() => sendWs({ type: 'doc_delete', id: doc.id })}
                        title="Eliminar documento"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <p
                      className={`doc-preview ${expanded ? 'expanded' : ''}`}
                      onClick={() => setExpandedDocId(expanded ? null : doc.id)}
                    >
                      {expanded
                        ? doc.content
                        : `${doc.content.slice(0, 180)}${doc.content.length > 180 ? '...' : ''}`}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </main>
      )}

      {/* TAB 4: ECC HARNESS (SKILLS, HOOKS, REGLAS Y AGENTSHIELD) */}
      {activeTab === 'ecc' && (
        <main className="panel-body scroll-list">
          <div className="ecc-section">
            <h3 className="ecc-heading">
              <Zap size={14} /> Skills / Modos Especializados ECC
            </h3>
            <div className="skill-grid">
              {ECC_SKILL_LIST.map((skill) => (
                <button
                  key={skill.id}
                  className={`skill-card ${ecc.activeSkill === skill.id ? 'active' : ''}`}
                  onClick={() => sendWs({ type: 'ecc_set_skill', skill: skill.id })}
                >
                  <div className="skill-name">{skill.name}</div>
                  <div className="skill-desc">{skill.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="ecc-section">
            <h3 className="ecc-heading">
              <Shield size={14} /> Hooks &amp; AgentShield
            </h3>
            <div className="toggle-row">
              <label className="toggle-item">
                <div>
                  <div className="toggle-title">Aprendizaje Continuo Automático</div>
                  <div className="toggle-sub">
                    Detecta datos tuyos y preferencias en el chat y los guarda en Memoria.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={ecc.continuousLearning}
                  onChange={(e) =>
                    sendWs({ type: 'ecc_set_flags', continuousLearning: e.target.checked })
                  }
                />
              </label>

              <label className="toggle-item">
                <div>
                  <div className="toggle-title">AgentShield (Seguridad PC)</div>
                  <div className="toggle-sub">
                    Bloquea lectura de `.env`/claves, rutas peligrosas y archivos ejecutables.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={ecc.agentShield}
                  onChange={(e) =>
                    sendWs({ type: 'ecc_set_flags', agentShield: e.target.checked })
                  }
                />
              </label>
            </div>
          </div>

          <div className="ecc-section">
            <h3 className="ecc-heading">Reglas ECC de Comportamiento</h3>
            <form className="inline-form" onSubmit={handleAddRule}>
              <input
                className="chat-input"
                placeholder="Ej: Respóndeme siempre con puntos numerados..."
                value={ruleInput}
                onChange={(e) => setRuleInput(e.target.value)}
                disabled={!connected}
              />
              <button className="send-btn" type="submit" disabled={!connected}>
                <Plus size={16} />
              </button>
            </form>
            <div className="ecc-list">
              {ecc.rules.map((r) => (
                <div key={r.id} className={`list-card ${!r.enabled ? 'done' : ''}`}>
                  <button
                    className="check-btn"
                    onClick={() => sendWs({ type: 'ecc_rule_toggle', id: r.id })}
                  >
                    {r.enabled ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                  </button>
                  <div className="list-card-text">{r.text}</div>
                  <button
                    className="danger-btn"
                    onClick={() => sendWs({ type: 'ecc_rule_delete', id: r.id })}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="ecc-section">
            <h3 className="ecc-heading">Registro de Auditoría (Hooks Log)</h3>
            {ecc.auditLog.length === 0 ? (
              <p className="empty-state" style={{ padding: '10px' }}>
                Aún no hay eventos registrados. Cada acción en tu PC o aprendizaje automático aparecerá aquí.
              </p>
            ) : (
              <div className="ecc-list">
                {ecc.auditLog.slice(0, 12).map((entry) => (
                  <div key={entry.id} className="audit-card">
                    <div className="audit-head">
                      <span className={`audit-badge ${entry.status}`}>{entry.status}</span>
                      <span className="audit-action">{entry.action}</span>
                      <span className="audit-time">
                        {new Date(entry.timestamp).toLocaleTimeString('es-CO', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <div className="audit-detail">{entry.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </main>
      )}

      {/* TAB 5: MEMORIA PERSONAL */}
      {activeTab === 'memory' && (
        <main className="panel-body">
          <form className="inline-form" onSubmit={handleAddMemory}>
            <input
              className="chat-input"
              placeholder="Ej: Mi nombre es..., trabajo en Alfa Transportes en Ocaña..."
              value={memoryInput}
              onChange={(e) => setMemoryInput(e.target.value)}
              disabled={!connected}
            />
            <button className="send-btn" type="submit" disabled={!connected}>
              <Plus size={18} />
            </button>
          </form>

          <div className="scroll-list">
            {memories.length === 0 ? (
              <p className="empty-state">
                Guarda aquí datos rápidos sobre ti (preferencias, familia, estilo de respuesta) para que KIMO siempre los recuerde.
              </p>
            ) : (
              memories.map((item) => (
                <div key={item.id} className="list-card">
                  <div className="list-card-text">{item.note}</div>
                  <button
                    className="danger-btn"
                    onClick={() => sendWs({ type: 'memory_delete', id: item.id })}
                    title="Eliminar recuerdo"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))
            )}
          </div>
        </main>
      )}

      {showSettings && (
        <div className="modal-backdrop" onClick={() => setShowSettings(false)}>
          <form
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveSettings}
          >
            <h2>Conexión al Cerebro de KIMO</h2>
            <label className="field">
              WebSocket URL del Cerebro
              <input
                className="chat-input"
                value={wsUrl}
                onChange={(e) => setWsUrl(e.target.value)}
                placeholder="wss://tu-kimo.run.app/ws/client"
              />
            </label>
            <label className="field">
              Token de acceso (KIMO_AUTH_TOKEN)
              <input
                className="chat-input"
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
            <div className="modal-actions">
              <button type="button" className="icon-btn" onClick={() => setShowSettings(false)}>
                Cancelar
              </button>
              <button type="submit" className="send-btn" style={{ padding: '8px 16px' }}>
                Guardar y reconectar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
