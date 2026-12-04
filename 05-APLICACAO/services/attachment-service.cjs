'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const ATTACHMENT_EXTENSIONS = new Set([
  '.txt', '.md', '.csv', '.json', '.log', '.xml', '.yaml', '.yml',
  '.pdf', '.docx', '.xlsx', '.png', '.jpg', '.jpeg', '.webp'
]);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const MAX_FILES = 8;
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_TOTAL_BYTES = 28 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_TEXT_CHARS = 18000;

function decodeXmlText(value) {
  return String(value || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)));
}

function readZipEntry(buffer, wantedName) {
  let eocd = -1;
  const lower = Math.max(0, buffer.length - 65557);
  for (let index = buffer.length - 22; index >= lower; index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error('Arquivo Office invalido: estrutura ZIP nao encontrada.');
  const entries = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  for (let index = 0; index < entries; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const entryName = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    if (entryName === wantedName) {
      if (uncompressedSize > 32 * 1024 * 1024 || compressedSize > buffer.length) {
        throw new Error('Conteudo compactado excede o limite permitido.');
      }
      if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
        throw new Error('Estrutura interna ZIP invalida.');
      }
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLength + localExtraLength;
      if (dataStart + compressedSize > buffer.length) throw new Error('Estrutura interna ZIP invalida.');
      const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
      if (method === 0) return Buffer.from(compressed);
      if (method === 8) return zlib.inflateRawSync(compressed, { maxOutputLength: 32 * 1024 * 1024 });
      throw new Error('Formato de compactacao Office nao suportado.');
    }
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}

function extractDocxText(fileBuffer) {
  const xmlBuffer = readZipEntry(fileBuffer, 'word/document.xml');
  if (!xmlBuffer) throw new Error('Documento DOCX sem o conteudo principal.');
  const xml = xmlBuffer.toString('utf8');
  return decodeXmlText(xml.replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n').replace(/<w:t\b[^>]*>/g, '').replace(/<\/w:t>/g, '').replace(/<[^>]+>/g, ''));
}

function extractXlsxText(fileBuffer) {
  const sharedBuffer = readZipEntry(fileBuffer, 'xl/sharedStrings.xml');
  const sheetBuffer = readZipEntry(fileBuffer, 'xl/worksheets/sheet1.xml');
  if (!sheetBuffer) throw new Error('Planilha XLSX sem a primeira aba esperada.');
  const shared = sharedBuffer ? [...sharedBuffer.toString('utf8').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((match) =>
    decodeXmlText([...match[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((item) => item[1]).join(''))
  ) : [];
  const xml = sheetBuffer.toString('utf8');
  const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
    const cells = [...row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)].map((cell) => {
      const type = /\bt="([^"]+)"/.exec(cell[1])?.[1] || '';
      const value = /<v>([\s\S]*?)<\/v>/.exec(cell[2])?.[1] || '';
      if (type === 's') return shared[Number(value)] || '';
      if (type === 'inlineStr') return decodeXmlText([...cell[2].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((item) => item[1]).join(''));
      return decodeXmlText(value);
    });
    return cells.join(' | ');
  });
  return rows.join('\n');
}

function attachmentMime(extension) {
  return ({
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
    '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.csv': 'text/csv',
    '.json': 'application/json', '.md': 'text/markdown', '.xml': 'application/xml', '.txt': 'text/plain',
    '.log': 'text/plain', '.yaml': 'text/yaml', '.yml': 'text/yaml'
  })[extension] || 'application/octet-stream';
}

class AttachmentService {
  constructor(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        !options.accessPolicy || typeof options.accessPolicy.grantAttachments !== 'function' ||
        typeof options.accessPolicy.readGrantedAttachment !== 'function' ||
        !options.toolManager || typeof options.toolManager.extractPdf !== 'function') {
      throw new Error('Servico de anexos invalido.');
    }
    this.accessPolicy = options.accessPolicy;
    this.toolManager = options.toolManager;
  }

  async read(filePaths, options = {}) {
    if (!Array.isArray(filePaths) || filePaths.length > MAX_FILES) {
      throw new Error('Selecione no maximo 8 arquivos por mensagem.');
    }
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        !['select', 'drop'].includes(options.source) ||
        typeof options.agentId !== 'string' || !options.agentId.trim() || options.agentId.length > 256) {
      throw new Error('Origem ou agente dos anexos invalido.');
    }
    if (filePaths.length === 0) return [];
    if (filePaths.some(item => typeof item !== 'string' || !item.trim())) {
      throw new Error('Um ou mais arquivos recebidos nao possuem caminho local valido.');
    }

    const grants = [];
    for (const filePath of filePaths) {
      try {
        const [descriptor] = await this.accessPolicy.grantAttachments([filePath], {
          source: options.source,
          agentId: options.agentId
        });
        grants.push({ filePath, descriptor });
      } catch (error) {
        grants.push({ filePath, error: error.message });
      }
    }

    const totalBytes = grants.reduce((sum, item) => sum + (item.descriptor?.sizeBytes || 0), 0);
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error('O conjunto de anexos excede 28 MB.');

    const output = [];
    for (const item of grants) {
      if (item.error) {
        output.push({ id: crypto.randomUUID(), name: path.basename(item.filePath), error: item.error });
        continue;
      }
      try {
        output.push(await this._readGranted(item.descriptor));
      } catch (error) {
        output.push({
          id: crypto.randomUUID(),
          name: path.basename(item.descriptor.realPath || item.filePath),
          error: String(error.message || 'Nao foi possivel ler o anexo.')
        });
      }
    }
    return output;
  }

  async _readGranted(descriptor) {
    const extension = path.extname(descriptor.realPath).toLowerCase();
    if (!ATTACHMENT_EXTENSIONS.has(extension)) {
      throw new Error('Formato nao permitido: ' + (extension || 'sem extensao'));
    }
    if (descriptor.sizeBytes <= 0) throw new Error('O arquivo esta vazio.');
    if (descriptor.sizeBytes > MAX_BYTES) throw new Error('O arquivo excede o limite de 15 MB.');
    const image = IMAGE_EXTENSIONS.has(extension);
    if (image && descriptor.sizeBytes > MAX_IMAGE_BYTES) {
      throw new Error('Imagens devem ter no maximo 4 MB para pre-visualizacao.');
    }

    const buffer = await this.accessPolicy.readGrantedAttachment(descriptor.grantId, MAX_BYTES);
    const mimeType = attachmentMime(extension);
    const result = {
      id: descriptor.grantId,
      name: path.basename(descriptor.realPath),
      sizeBytes: descriptor.sizeBytes,
      mimeType,
      kind: image ? 'image' : 'document',
      extractedText: '',
      previewDataUrl: null,
      notice: ''
    };

    if (image) {
      result.previewDataUrl = 'data:' + mimeType + ';base64,' + buffer.toString('base64');
      result.notice = 'Pre-visualizacao anexada. A interpretacao visual depende de suporte de entrada de imagem no modelo ativo.';
      return result;
    }

    let text = '';
    if (extension === '.pdf') {
      text = await this.toolManager.extractPdf(buffer);
      if (!text.trim()) result.notice = 'Nenhum texto foi extraido; o PDF pode conter apenas paginas digitalizadas.';
    } else if (extension === '.docx') {
      text = extractDocxText(buffer);
    } else if (extension === '.xlsx') {
      text = extractXlsxText(buffer);
    } else {
      text = buffer.toString('utf8');
    }
    result.extractedText = String(text).replace(/\u0000/g, '').slice(0, MAX_TEXT_CHARS);
    if (text.length > MAX_TEXT_CHARS) result.notice = 'Texto do arquivo limitado aos primeiros 18.000 caracteres.';
    if (!result.extractedText.trim() && !result.notice) result.notice = 'O arquivo nao retornou texto legivel.';
    return result;
  }
}

module.exports = { AttachmentService };
