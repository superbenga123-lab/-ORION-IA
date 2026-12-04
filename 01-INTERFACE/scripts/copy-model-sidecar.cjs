'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');

const interfaceRoot = path.resolve(__dirname, '..');
const projectRoot = path.resolve(interfaceRoot, '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(interfaceRoot, 'package.json'), 'utf8'));
const outputDirectory = path.resolve(interfaceRoot, packageJson.build.directories.output);
const modelName = 'Qwen3-4B-Q4_K_M.gguf';
const source = path.join(projectRoot, '02-MODELOS', 'QWEN3-4B', modelName);
const destination = path.join(outputDirectory, modelName);
const temporary = destination + '.tmp';
const installer = path.join(outputDirectory, 'ORION-IA-Setup-' + packageJson.version + '.exe');
const blockmap = installer + '.blockmap';

const sourceStats = fs.lstatSync(source);
if (!sourceStats.isFile() || sourceStats.isSymbolicLink() || sourceStats.size <= 0) {
  throw new Error('O arquivo GGUF de origem esta ausente ou invalido.');
}
if (!fs.existsSync(installer)) {
  throw new Error('O instalador NSIS nao foi gerado; o sidecar nao sera publicado.');
}

async function hashFile(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex').toUpperCase();
}

async function copyModel() {
  const hash = crypto.createHash('sha256');
  const sourceStream = fs.createReadStream(source);
  sourceStream.on('data', chunk => hash.update(chunk));
  await pipeline(sourceStream, fs.createWriteStream(temporary));

  const copiedStats = fs.statSync(temporary);
  if (copiedStats.size !== sourceStats.size) {
    throw new Error('O tamanho do modelo copiado diverge do arquivo de origem.');
  }

  const digest = hash.digest('hex').toUpperCase();
  const installerDigest = await hashFile(installer);
  const checksums = [
    `${installerDigest}  ${path.basename(installer)}`,
    `${digest}  ${modelName}`
  ];
  if (fs.existsSync(blockmap)) {
    checksums.push(`${await hashFile(blockmap)}  ${path.basename(blockmap)}`);
  }
  fs.renameSync(temporary, destination);
  fs.writeFileSync(
    path.join(outputDirectory, 'SHA256SUMS.txt'),
    `${checksums.join('\n')}\n`,
    'utf8'
  );
  fs.rmSync(path.join(outputDirectory, 'Qwen3-4B-Q4_K_M.gguf.sha256'), { force: true });
  fs.rmSync(path.join(outputDirectory, 'win-unpacked'), { recursive: true, force: true });
  fs.rmSync(path.join(outputDirectory, 'builder-debug.yml'), { force: true });
  console.log(`Modelo incluido ao lado do instalador: ${destination}`);
  console.log(`SHA-256 instalador ${installerDigest}`);
  console.log(`SHA-256 modelo ${digest}`);
  if (checksums.length === 3) console.log(`SHA-256 blockmap ${checksums[2].split(' ')[0]}`);
}

copyModel().catch(error => {
  fs.rmSync(temporary, { force: true });
  console.error(error.message || error);
  process.exitCode = 1;
});
