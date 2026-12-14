import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Carga .env desde la raíz del monorepo y luego desde server/.env si existe
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

export const config = {
  port: Number(process.env.PORT ?? 8787),
  authToken: process.env.KIMO_AUTH_TOKEN || 'kimo-dev-token',
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiLiveModel:
    process.env.GEMINI_LIVE_MODEL || 'gemini-2.5-flash-native-audio-preview-12-2025',
  geminiTextModel: process.env.GEMINI_TEXT_MODEL || 'gemini-2.5-flash',
  dataDir: path.resolve(__dirname, '../data'),
};

export function isGeminiEnabled(): boolean {
  return config.geminiApiKey.length > 0;
}
