'use strict';

// Inspeção segura e empacotamento opcional de uma pasta anexa à conversa.
// A leitura do conteúdo é sob demanda: inspect() nunca lê arquivos inteiros e
// archive() somente é chamado quando o transporte exige um arquivo único.
// Nenhuma permissão destrutiva é registrada e nenhum arquivo original é tocado.

const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { Transform, Writable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { once } = require('node:events');

const MAX_PATH = 1000;
const MAX_ENTRIES = 20000;
const MAX_DEPTH = 32;
const LARGE_FILE_BYTES = 64 * 1024 * 1024;
const MAX_FILE_BYTES = 1024 * 1024 * 1024;
const MAX_ZIP_BYTES = 2 * 1024 * 1024 * 1024;
const SNIFF_BYTES = 4096;
const SNIFF_MAX_FILE = 1024 * 1024;

const SENSITIVE_NAME = /^(?:\.env(?:[._-]|$)|id_(?:rsa|ed25519|ecdsa|dsa)(?:[._-]|$)|(?:\.?)?(?:credentials?|secrets?|tokens?|api[_-]?keys?)(?:[._-]|$))/i;
const SENSITIVE_EXT = /\.(?:pem|key|pfx|p12|env)$/i;
const PRIVATE_KEY_MARKER = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/;
const SECRET_ASSIGNMENT = /(?:api[_-]?key|secret|password|token|authorization)\s*[:=]\s*['"][^'"]{8,}/i;
const DEPENDENCY_DIR = new Set(['node_modules', 'bower_components', 'vendor', 'dist', 'build', 'target', 'out', '.next', '.nuxt', 'venv', '.venv', '__pycache__']);
const TEMP_DIR = new Set(['tmp', 'temp', 'cache', '.cache', 'thumbs', 'thumbnails', '.idea', '.vscode', 'coverage']);
const TEMP_FILE = /^(?:tmp-|temp-|~|\.tmp)|(?:\.(?:tmp|temp|part|crdownload|bak|old|swp))$/i;
const MODEL_EXT = /\.(?:gguf|safetensors|onnx|pt|pth|ckpt|bin|wasm|exe|msi|dll|node|asar|zip|7z|tar|gz|rar)$/i;
const TEXT_EXT = /\.(?:txt|json|js|jsx|ts|tsx|cjs|mjs|md|yml|yaml|xml|ini|cfg|conf|py|sh|bat|cmd|ps1|env|csv|html|css)$/i;

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function forward(relative) {
  return String(relative || '').split(path.sep).join('/');
}

function sample(list, value, max = 8) {
  if (list.length < max) list.push(value);
}

function classifyName(name, isDirectory) {
  const flags = [];
  if (isDirectory) {
    if (name === '.git' || name === '.qoder' || name === 'electron-user-data' || name === '.svn') flags.push('sensitive');
    if (DEPENDENCY_DIR.has(name.toLowerCase())) flags.push('dependencies');
    if (TEMP_DIR.has(name.toLowerCase())) flags.push('temporary');
  } else {
    if (SENSITIVE_NAME.test(name) || SENSITIVE_EXT.test(name)) flags.push('sensitive');
    if (TEMP_FILE.test(name)) flags.push('temporary');
    if (MODEL_EXT.test(name)) flags.push('models');
  }
  return flags;
}

async function sniffContent(absolutePath, sizeBytes) {
  if (sizeBytes > SNIFF_MAX_FILE) return [];
  const extension = path.extname(absolutePath);
  if (extension && !TEXT_EXT.test(extension) && !SENSITIVE_EXT.test(extension)) return [];
  let handle;
  try {
    handle = await fsp.open(absolutePath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const buffer = Buffer.alloc(Math.min(SNIFF_BYTES, Math.max(sizeBytes, 1)));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const text = buffer.subarray(0, bytesRead).toString('utf8');
    const flags = [];
    if (PRIVATE_KEY_MARKER.test(text) || SECRET_ASSIGNMENT.test(text)) flags.push('sensitive');
    return flags;
  } catch {
    return [];
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

function dosDateTime(input) {
  const date = input instanceof Date ? input : new Date(input || Date.now());
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const year = Math.min(Math.max(safe.getFullYear(), 1980), 2107);
  return {
    time: (safe.getHours() << 11) | (safe.getMinutes() << 5) | Math.floor(safe.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((safe.getMonth() + 1) << 5) | safe.getDate()
  };
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let k = 0; k < 8; k += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
    table[n] = value;
  }
  return table;
})();

function updateCrc(crc, buffer) {
  let value = crc;
  for (let index = 0; index < buffer.length; index += 1) {
    value = CRC_TABLE[(value ^ buffer[index]) & 0xff] ^ (value >>> 8);
  }
  return value;
}

function localHeader(nameBuffer, dos, crc, compressedSize, size) {
  const header = Buffer.alloc(30 + nameBuffer.length);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0x0808, 6); // UTF-8 + descritor de dados
  header.writeUInt16LE(8, 8); // deflate
  header.writeUInt16LE(dos.time, 10);
  header.writeUInt16LE(dos.date, 12);
  header.writeUInt32LE(crc >>> 0, 14);
  header.writeUInt32LE(compressedSize >>> 0, 18);
  header.writeUInt32LE(size >>> 0, 22);
  header.writeUInt16LE(nameBuffer.length, 26);
  header.writeUInt16LE(0, 28);
  nameBuffer.copy(header, 30);
  return header;
}

function dataDescriptor(crc, compressedSize, size) {
  const descriptor = Buffer.alloc(16);
  descriptor.writeUInt32LE(0x08074b50, 0);
  descriptor.writeUInt32LE(crc >>> 0, 4);
  descriptor.writeUInt32LE(compressedSize >>> 0, 8);
  descriptor.writeUInt32LE(size >>> 0, 12);
  return descriptor;
}

function centralHeader(nameBuffer, dos, crc, compressedSize, size, offset) {
  const header = Buffer.alloc(46 + nameBuffer.length);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(0x0808, 8);
  header.writeUInt16LE(8, 10);
  header.writeUInt16LE(dos.time, 12);
  header.writeUInt16LE(dos.date, 14);
  header.writeUInt32LE(crc >>> 0, 16);
  header.writeUInt32LE(compressedSize >>> 0, 20);
  header.writeUInt32LE(size >>> 0, 24);
  header.writeUInt16LE(nameBuffer.length, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(0, 38);
  header.writeUInt32LE(offset >>> 0, 42);
  nameBuffer.copy(header, 46);
  return header;
}

function endRecord(count, size, offset) {
  const record = Buffer.alloc(22);
  record.writeUInt32LE(0x06054b50, 0);
  record.writeUInt16LE(0, 4);
  record.writeUInt16LE(0, 6);
  record.writeUInt16LE(count, 8);
  record.writeUInt16LE(count, 10);
  record.writeUInt32LE(size >>> 0, 12);
  record.writeUInt32LE(offset >>> 0, 16);
  record.writeUInt16LE(0, 20);
  return record;
}

class FolderAttachmentService {
  constructor(options = {}) {
    this.validateRoot = typeof options.validateRoot === 'function' ? options.validateRoot : null;
    this.logger = typeof options.logger === 'function' ? options.logger : () => {};
    this.now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
    this.outputDirectory = typeof options.outputDirectory === 'string' && path.isAbsolute(options.outputDirectory)
      ? path.resolve(options.outputDirectory)
      : path.join(os.tmpdir(), 'orion-attachments');
  }

  async inspect(root, options = {}) {
    if (typeof root !== 'string' || !root.trim() || root.trim().length > MAX_PATH || !path.isAbsolute(root.trim())) {
      throw new Error('Caminho da pasta inválido.');
    }
    const candidate = path.resolve(root.trim());
    const lexical = await fsp.lstat(candidate);
    if (lexical.isSymbolicLink()) throw new Error('A pasta selecionada não pode ser um link simbólico.');
    if (!lexical.isDirectory()) throw new Error('O caminho selecionado não é uma pasta.');
    const realRoot = this.validateRoot
      ? await this.validateRoot(candidate)
      : await fsp.realpath(candidate);
    if (typeof realRoot !== 'string' || !path.isAbsolute(realRoot) || !inside(path.resolve(realRoot), candidate)) {
      throw new Error('A pasta selecionado está fora da raiz autorizada.');
    }

    const entries = [];
    const links = [];
    const flagged = {
      sensitive: 0, dependencies: 0, temporary: 0, models: 0, largeFiles: 0, links: 0, outsideLinks: 0
    };
    const samples = {
      sensitive: [], dependencies: [], temporary: [], models: [], largeFiles: [], links: []
    };
    let fileCount = 0;
    let folderCount = 0;
    let totalBytes = 0;
    let truncated = false;
    const stack = [{ absolute: path.resolve(realRoot), relative: '', depth: 0 }];

    while (stack.length) {
      const current = stack.pop();
      let children;
      try {
        children = await fsp.readdir(current.absolute, { withFileTypes: true });
      } catch (error) {
        this.logger('Não foi possível listar a pasta ' + current.absolute + ': ' + error.message);
        continue;
      }
      for (const child of children) {
        const absolute = path.join(current.absolute, child.name);
        const relative = current.relative ? current.relative + '/' + child.name : child.name;
        if (entries.length >= MAX_ENTRIES) {
          truncated = true;
          break;
        }
        let stat;
        try {
          stat = await fsp.lstat(absolute);
        } catch (error) {
          this.logger('Entrada ignorada ' + relative + ': ' + error.message);
          continue;
        }
        if (stat.isSymbolicLink()) {
          flagged.links += 1;
          sample(samples.links, relative);
          let escapesRoot = true;
          try {
            const target = path.resolve(await fsp.realpath(absolute));
            escapesRoot = !inside(path.resolve(realRoot), target);
          } catch {}
          if (escapesRoot) flagged.outsideLinks += 1;
          continue;
        }
        if (stat.isDirectory()) {
          folderCount += 1;
          const flags = classifyName(child.name, true);
          for (const flag of flags) {
            flagged[flag] += 1;
            sample(samples[flag], relative + '/');
          }
          // Diretórios sinalizados continuam sendo percorridos: o resumo mostra
          // o que foi detectado, mas nada é removido em silêncio do anexo.
          if (current.depth + 1 > MAX_DEPTH) continue;
          stack.push({ absolute, relative, depth: current.depth + 1 });
          continue;
        }
        if (!stat.isFile()) continue;
        fileCount += 1;
        totalBytes += stat.size;
        const flags = classifyName(child.name, false);
        for (const flag of flags) {
          flagged[flag] += 1;
          sample(samples[flag], relative);
        }
        if (stat.size > LARGE_FILE_BYTES) {
          flags.push('largeFiles');
          flagged.largeFiles += 1;
          sample(samples.largeFiles, relative);
        }
        const sniffed = await sniffContent(absolute, stat.size);
        for (const flag of sniffed) {
          if (!flags.includes(flag)) {
            flags.push(flag);
            flagged[flag] += 1;
            sample(samples[flag], relative);
          }
        }
        entries.push({
          relativePath: relative,
          absolutePath: absolute,
          sizeBytes: stat.size,
          mtimeMs: stat.mtimeMs,
          flags
        });
      }
      if (truncated) break;
    }

    const requiresConfirmation = flagged.sensitive > 0 || flagged.largeFiles > 0 ||
      flagged.links > 0 || flagged.models > 0 || totalBytes > LARGE_FILE_BYTES * 4;

    return {
      root: candidate,
      realRoot: path.resolve(realRoot),
      name: path.basename(path.resolve(realRoot)) || 'pasta',
      fileCount,
      folderCount,
      totalBytes,
      flagged,
      samples,
      requiresConfirmation,
      truncated,
      entries
    };
  }

  publicSummary(inspection) {
    return {
      root: inspection.root,
      name: inspection.name,
      fileCount: inspection.fileCount,
      folderCount: inspection.folderCount,
      totalBytes: inspection.totalBytes,
      flagged: { ...inspection.flagged },
      samples: Object.fromEntries(Object.entries(inspection.samples).map(([key, value]) => [key, value.slice(0, 8)])),
      requiresConfirmation: inspection.requiresConfirmation,
      truncated: inspection.truncated
    };
  }

  cleanupArchives(options = {}) {
    const directory = typeof options.outputDirectory === 'string' && path.isAbsolute(options.outputDirectory)
      ? path.resolve(options.outputDirectory) : this.outputDirectory;
    const configuredAge = Number(options.maxAgeMs);
    const maxAgeMs = Number.isFinite(configuredAge) && configuredAge > 0 ? configuredAge : 24 * 60 * 60 * 1000;
    let removed = 0;
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return 0;
    }
    const cutoff = Date.now() - maxAgeMs;
    for (const entry of entries) {
      if (!entry.isFile() || !/\.zip$/i.test(entry.name)) continue;
      const candidate = path.join(directory, entry.name);
      try {
        const stat = fs.statSync(candidate);
        if (stat.mtimeMs >= cutoff) continue;
        fs.unlinkSync(candidate);
        removed += 1;
      } catch {
        // Arquivo em uso ou removido por outro processo: não aborta o anexo.
      }
    }
    return removed;
  }

  async archive(inspection, options = {}) {
    if (!inspection || !Array.isArray(inspection.entries)) throw new Error('Inspeção da pasta inválida.');
    if (options.acknowledged !== true && inspection.requiresConfirmation) {
      throw new Error('Confirme o resumo da pasta antes de gerar o ZIP.');
    }
    const outputDirectory = typeof options.outputDirectory === 'string' && path.isAbsolute(options.outputDirectory)
      ? path.resolve(options.outputDirectory) : this.outputDirectory;
    this.cleanupArchives({ outputDirectory });
    fs.mkdirSync(outputDirectory, { recursive: true });
    const base = String(inspection.name || 'pasta').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 64) || 'pasta';
    const fileName = `${base}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.zip`;
    const filePath = path.join(outputDirectory, fileName);

    const output = fs.createWriteStream(filePath, { flags: 'wx', mode: 0o600 });
    const hasher = crypto.createHash('sha256');
    let position = 0;
    const central = [];
    const writeBuffer = async (buffer) => {
      hasher.update(buffer);
      if (!output.write(buffer)) await once(output, 'drain');
      position += buffer.length;
    };
    const hashError = new Promise((_resolve, reject) => output.once('error', reject));

    let includedFiles = 0;
    let excludedFiles = 0;
    try {
      for (const entry of inspection.entries) {
        // Itens sinalizados não são removidos em silêncio: o resumo foi exibido
        // e a confirmação, quando necessária, já foi obtida. Somente alvos
        // inseguros (links, arquivos fora da raiz, tamanho impossível) ficam de fora.
        if (totalBytesOf(includedFiles, central) > MAX_ZIP_BYTES) throw new Error('Pasta excede o limite de compactação.');
        const absolute = path.resolve(entry.absolutePath);
        if (!inside(path.resolve(inspection.realRoot), absolute)) {
          excludedFiles += 1;
          continue;
        }
        const stat = await fsp.lstat(absolute);
        if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_FILE_BYTES) {
          excludedFiles += 1;
          continue;
        }
        const nameBuffer = Buffer.from(entry.relativePath, 'utf8');
        if (nameBuffer.includes(0x00) || entry.relativePath.startsWith('/') || entry.relativePath.includes('..')) {
          excludedFiles += 1;
          continue;
        }
        const offset = position;
        const dos = dosDateTime(new Date(stat.mtimeMs || Date.now()));
        await writeBuffer(localHeader(nameBuffer, dos, 0, 0, 0));

        let crc = 0xffffffff;
        let size = 0;
        let compressedSize = 0;
        const counter = new Transform({
          transform(chunk, _encoding, callback) {
            crc = updateCrc(crc, chunk);
            size += chunk.length;
            callback(null, chunk);
          }
        });
        const sink = new Writable({
          write(chunk, _encoding, callback) {
            compressedSize += chunk.length;
            writeBuffer(chunk).then(() => callback(), callback);
          }
        });
        const handle = await fsp.open(absolute, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
        try {
          const source = fs.createReadStream(null, { fd: handle.fd, autoClose: false });
          await pipeline(source, counter, zlib.createDeflateRaw({ level: 6 }), sink);
        } finally {
          await handle.close().catch(() => {});
        }
        crc = (crc ^ 0xffffffff) >>> 0;
        await writeBuffer(dataDescriptor(crc, compressedSize, size));
        central.push({ nameBuffer, dos, crc, compressedSize, size, offset });
        includedFiles += 1;
      }
      const centralOffset = position;
      let centralSize = 0;
      for (const item of central) {
        const header = centralHeader(item.nameBuffer, item.dos, item.crc, item.compressedSize, item.size, item.offset);
        await writeBuffer(header);
        centralSize += header.length;
      }
      await writeBuffer(endRecord(central.length, centralSize, centralOffset));
      await new Promise((resolve, reject) => {
        output.once('finish', resolve);
        output.once('error', reject);
        output.end();
      });
      hashError.catch(() => {});
      return {
        path: filePath,
        fileName,
        bytes: position,
        sha256: hasher.digest('hex'),
        includedFiles,
        excludedFiles,
        truncated: inspection.truncated === true
      };
    } catch (error) {
      output.destroy();
      try { await fsp.unlink(filePath); } catch {}
      throw error;
    }
  }
}

function totalBytesOf(_count, central) {
  return central.reduce((sum, item) => sum + item.size, 0);
}

module.exports = {
  FolderAttachmentService,
  MAX_ENTRIES,
  LARGE_FILE_BYTES,
  classifyName,
  inside
};
