import path from 'node:path';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { extractText } from 'unpdf';

const MAX_EXTRACTED_CHARS = 30_000;

export async function extractDocumentText(fileName: string, buffer: Buffer): Promise<string> {
  const ext = path.extname(fileName).toLowerCase();
  let text = '';

  if (ext === '.pdf') {
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    text = Array.isArray(result.text) ? result.text.join('\n') : String(result.text ?? '');
  } else if (ext === '.docx') {
    const result = await mammoth.extractRawText({ buffer });
    text = result.value ?? '';
  } else if (ext === '.xlsx' || ext === '.xls') {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheets: string[] = [];
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const csv = XLSX.utils.sheet_to_csv(sheet).trim();
      if (csv) {
        sheets.push(`--- Hoja: ${sheetName} ---\n${csv}`);
      }
    }
    text = sheets.join('\n\n');
  } else if (['.txt', '.md', '.csv', '.json', '.xml', '.html', '.log'].includes(ext)) {
    text = buffer.toString('utf-8');
  } else {
    throw new Error(
      `Formato "${ext || 'desconocido'}" no soportado. Usa PDF, Word (.docx), Excel (.xlsx), CSV, TXT o Markdown (.md).`
    );
  }

  const cleaned = text.replace(/\r\n/g, '\n').trim();
  if (!cleaned) {
    throw new Error('No se pudo extraer texto legible del archivo (puede ser un PDF escaneado como imagen).');
  }

  if (cleaned.length > MAX_EXTRACTED_CHARS) {
    return `${cleaned.slice(0, MAX_EXTRACTED_CHARS)}\n\n[... contenido recortado a ${MAX_EXTRACTED_CHARS} caracteres ...]`;
  }
  return cleaned;
}
