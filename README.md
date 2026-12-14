# KIMO — Tu Asistente Personal Estilo Jarvis

Arquitectura híbrida 100% TypeScript:

- `shared/` — Tipos y protocolo WebSocket compartido entre el Cerebro, la PWA y el Agente de PC.
- `server/` — **Cerebro 24/7** (Express + WebSockets + relay preparado para Gemini Live API + memoria persistente + puente hacia el PC). Listo para desplegar en Google Cloud Run.
- `web/` — **PWA instalable** (React + Vite + Tailwind) para Android y PC con orbe reactivo al audio, chat en tiempo real y captura/reproducción de voz.
- `pc-agent/` — **Agente ligero para Windows** que se conecta al Cerebro y ejecuta acciones seguras en tu computadora.

## Inicio rápido en local

1. Copia `.env.example` a `.env` en la raíz del proyecto:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Instala dependencias desde la raíz:
   ```powershell
   npm install
   ```
3. Inicia los servicios (en terminales separadas):
   ```powershell
   npm run dev:server
   npm run dev:web
   npm run dev:pc
   ```
4. Abre `http://localhost:5173` en tu navegador.
   - Sin `GEMINI_API_KEY`, KIMO arranca en **modo demo / eco inteligente** para que pruebes la conexión entre PWA, Cerebro y Agente de PC.
   - Cuando agregues tu `GEMINI_API_KEY` en `.env`, se activa la inteligencia de Gemini y la voz en tiempo real (Gemini Live API).
