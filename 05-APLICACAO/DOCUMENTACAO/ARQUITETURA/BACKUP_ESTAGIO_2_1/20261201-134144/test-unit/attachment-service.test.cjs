'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');
const { AttachmentService } = require('../../../05-APLICACAO/services/attachment-service.cjs');

const TEST_TMP = path.join(os.tmpdir(), 'orion-ia-tests');

async function fixture(t) {
  await fs.mkdir(TEST_TMP, { recursive: true });
  const container = await fs.mkdtemp(path.join(TEST_TMP, 'attachment-service-'));
  const root = path.join(container, 'root');
  const external = path.join(container, 'external');
  const workspacesFile = path.join(root, 'config', 'workspaces.json');
  await fs.mkdir(path.dirname(workspacesFile), { recursive: true });
  await fs.mkdir(external, { recursive: true });
  await fs.writeFile(workspacesFile, JSON.stringify({ schemaVersion: 1, workspaces: [] }));
  const policy = new AccessPolicy({ root, workspacesFile, reparsePointCheck: async paths => paths.map(path => ({ path, reparsePoint: false })) });
  t.after(async () => {
    await policy.close();
    await fs.rm(container, { recursive: true, force: true });
  });
  return { external, policy };
}

function service(policy, extractPdf = async () => 'texto do PDF') {
  return new AttachmentService({ accessPolicy: policy, toolManager: { extractPdf } });
}

test('AttachmentService leva texto externo por concessao explicita sem expor o caminho real', async t => {
  const { external, policy } = await fixture(t);
  const file = path.join(external, 'nota.txt');
  await fs.writeFile(file, 'conteudo local\n');
  const result = await service(policy).read([file], { source: 'drop', agentId: 'geral' });
  assert.equal(result.length, 1);
  assert.deepEqual(Object.keys(result[0]).sort(), [
    'extractedText', 'id', 'kind', 'mimeType', 'name', 'notice', 'previewDataUrl', 'sizeBytes'
  ]);
  assert.equal(result[0].name, 'nota.txt');
  assert.equal(result[0].kind, 'document');
  assert.equal(result[0].mimeType, 'text/plain');
  assert.equal(result[0].extractedText, 'conteudo local\n');
  assert.equal(result[0].sizeBytes, Buffer.byteLength('conteudo local\n'));
  assert.ok(!JSON.stringify(result).includes(file));
});

test('AttachmentService encaminha PDF para ToolManager com buffer concedido uma unica vez', async t => {
  const { external, policy } = await fixture(t);
  const file = path.join(external, 'documento.pdf');
  const pdf = Buffer.from('%PDF-1.7\nfixture');
  await fs.writeFile(file, pdf);
  let calls = 0;
  const result = await service(policy, async buffer => {
    calls += 1;
    assert.deepEqual(buffer, pdf);
    return 'texto extraido';
  }).read([file], { source: 'select', agentId: 'agente-1' });
  assert.equal(calls, 1);
  assert.equal(result[0].extractedText, 'texto extraido');
  assert.equal(result[0].mimeType, 'application/pdf');
});

test('AttachmentService preserva pre-visualizacao de imagem e limite de 4 MB', async t => {
  const { external, policy } = await fixture(t);
  const image = path.join(external, 'foto.png');
  const bytes = Buffer.from([137, 80, 78, 71, 1, 2, 3]);
  await fs.writeFile(image, bytes);
  const [result] = await service(policy).read([image], { source: 'select', agentId: 'geral' });
  assert.equal(result.kind, 'image');
  assert.equal(result.previewDataUrl, 'data:image/png;base64,' + bytes.toString('base64'));

  const large = path.join(external, 'grande.png');
  await fs.writeFile(large, Buffer.alloc(4 * 1024 * 1024 + 1));
  const [rejected] = await service(policy).read([large], { source: 'select', agentId: 'geral' });
  assert.match(rejected.error, /4 MB/);
});

test('AttachmentService retorna erro por arquivo e rejeita excesso de arquivos', async t => {
  const { external, policy } = await fixture(t);
  const empty = path.join(external, 'vazio.txt');
  const unsupported = path.join(external, 'programa.exe');
  await fs.writeFile(empty, '');
  await fs.writeFile(unsupported, 'MZ');
  const result = await service(policy).read([empty, unsupported], { source: 'drop', agentId: 'geral' });
  assert.match(result[0].error, /vazio/);
  assert.match(result[1].error, /Formato nao permitido/);
  await assert.rejects(service(policy).read(Array(9).fill(empty), { source: 'drop', agentId: 'geral' }), /maximo 8/);
  await assert.rejects(service(policy).read([empty], { source: 'invalid', agentId: 'geral' }), /Origem ou agente/);
});
