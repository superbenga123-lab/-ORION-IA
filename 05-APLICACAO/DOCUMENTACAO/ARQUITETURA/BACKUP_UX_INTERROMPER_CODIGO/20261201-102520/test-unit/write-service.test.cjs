'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { constants: fsConstants } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ScopeStore } = require('../../../05-APLICACAO/services/scope-store.cjs');
const { AccessPolicy } = require('../../../05-APLICACAO/services/access-policy.cjs');
const { WriteService, sha256 } = require('../../../05-APLICACAO/services/write-service.cjs');

async function fixture(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'orion-e2-write-'));
  const workspace = path.join(directory, 'workspace');
  const readOnly = path.join(directory, 'read-only');
  const external = path.join(directory, 'external');
  const internal = path.join(directory, 'appdata', 'ORION IA');
  const file = path.join(internal, 'scopes.json');
  await fs.mkdir(workspace);
  await fs.mkdir(readOnly);
  await fs.mkdir(external);
  const store = new ScopeStore({
    file,
    protectedPaths: [internal],
    pathValidator: async candidate => fs.realpath(candidate)
  });
  await store.load();
  const policy = new AccessPolicy({
    root: directory,
    reparsePointCheck: async paths => paths.map(() => false)
  });
  const service = new WriteService({
    scopeStore: store,
    accessPolicy: policy,
    auditDirectory: path.join(internal, 'audit'),
    recoveryDirectory: path.join(internal, 'recovery'),
    approveSensitiveFile: options.approveSensitiveFile,
    fs: options.fs,
    now: options.now
  });
  const scope = await store.authorize({
    path: workspace,
    accessMode: 'write',
    agentId: 'dev',
    authorizationOrigin: 'user-interface'
  });
  const readScope = await store.authorize({
    path: readOnly,
    accessMode: 'read',
    agentId: 'dev',
    authorizationOrigin: 'user-interface'
  });
  t.after(async () => {
    await service.close();
    await store.close();
    policy.close();
    await fs.rm(directory, { recursive: true, force: true });
  });
  return {
    directory, workspace, readOnly, external, internal, file, store, policy, service, scope, readScope,
    context: { agentId: 'dev', conversationId: 'chat-e2' }
  };
}

async function auditRecords(f) {
  const names = (await fs.readdir(f.internal + path.sep + 'audit')).filter(name => name.endsWith('.jsonl'));
  const records = [];
  for (const name of names) {
    const content = await fs.readFile(path.join(f.internal, 'audit', name), 'utf8');
    for (const line of content.trim().split('\n').filter(Boolean)) records.push(JSON.parse(line));
  }
  return records;
}

async function exists(candidate) {
  try {
    await fs.lstat(candidate);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

test('cria diretórios aninhados de forma idempotente e arquivos sem sobrescrever', async t => {
  const f = await fixture(t);
  const nested = path.join(f.workspace, 'projeto', 'src', 'components');
  const first = await f.service.createDirectory({ path: nested }, f.context);
  assert.equal(first.ok, true);
  assert.equal(first.created, true);
  assert.equal(first.createdDirectories, 3);
  const second = await f.service.createDirectory({ path: nested }, f.context);
  assert.equal(second.ok, true);
  assert.equal(second.unchanged, true);
  const marker = path.join(nested, 'existente.txt');
  await fs.writeFile(marker, 'preservar');
  await f.service.createDirectory({ path: nested }, f.context);
  assert.equal(await fs.readFile(marker, 'utf8'), 'preservar');

  const file = path.join(nested, 'novo.txt');
  const created = await f.service.createFile({ path: file, content: 'conteúdo\n' }, f.context);
  assert.equal(created.ok, true);
  assert.equal(created.resultHash, sha256(Buffer.from('conteúdo\n')));
  const conflict = await f.service.createFile({ path: file, content: 'substituir' }, f.context);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, 'CONFLICT');
  assert.equal(await fs.readFile(file, 'utf8'), 'conteúdo\n');
  const directoryConflict = await f.service.createFile({ path: nested, content: 'x' }, f.context);
  assert.equal(directoryConflict.error.code, 'CONFLICT');
  assert.equal((await fs.readdir(nested)).some(name => name.endsWith('.tmp')), false);
  const records = await auditRecords(f);
  assert.equal(records.some(record => record.operation === 'create_file' && record.outcome === 'success'), true);
  assert.equal(JSON.stringify(records).includes('conteúdo'), false);
});

test('exige escopo write ativo, respeita agente e nega leitura somente e fora do escopo', async t => {
  const f = await fixture(t);
  const readTarget = path.join(f.readOnly, 'arquivo.txt');
  const readDenied = await f.service.createFile({ path: readTarget, content: 'x' }, f.context);
  assert.equal(readDenied.error.code, 'SCOPE_REQUIRED');
  assert.equal(readDenied.scopeRequest.path, readTarget);
  const otherAgent = await f.service.createFile({
    path: path.join(f.workspace, 'outro.txt'), content: 'x'
  }, { agentId: 'geral' });
  assert.equal(otherAgent.error.code, 'SCOPE_REQUIRED');
  const outside = await f.service.createDirectory({ path: path.join(f.directory, 'fora') }, f.context);
  assert.equal(outside.error.code, 'SCOPE_REQUIRED');
  await f.store.revoke(f.scope.id);
  const revoked = await f.service.createFile({
    path: path.join(f.workspace, 'revogado.txt'), content: 'x'
  }, f.context);
  assert.equal(revoked.error.code, 'SCOPE_REQUIRED');
  assert.equal(await exists(path.join(f.workspace, 'revogado.txt')), false);
});

test('edição preserva BOM UTF-8, CRLF, conteúdo e cria backup verificável', async t => {
  const f = await fixture(t);
  const target = path.join(f.workspace, 'bom.txt');
  const original = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('linha 1\r\nlinha 2\r\n')]);
  await fs.writeFile(target, original);
  const result = await f.service.editFile({
    path: target,
    content: 'linha 1\nlinha editada\n',
    expectedHash: sha256(original)
  }, f.context);
  assert.equal(result.ok, true);
  assert.equal(result.committed, true);
  assert.equal(result.encoding, 'utf8');
  const expected = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('linha 1\r\nlinha editada\r\n')]);
  assert.deepEqual(await fs.readFile(target), expected);
  const backup = await fs.readFile(path.join(f.internal, 'recovery', result.backup));
  assert.deepEqual(backup, original);
  assert.equal(result.backup.includes(f.internal), false);
  const stale = await f.service.editFile({
    path: target, content: 'perdeu', expectedHash: sha256(original)
  }, f.context);
  assert.equal(stale.error.code, 'CONCURRENT_CHANGE');
  assert.deepEqual(await fs.readFile(target), expected);
});

test('edição preserva UTF-16LE com BOM e rejeita bytes inválidos', async t => {
  const f = await fixture(t);
  const target = path.join(f.workspace, 'utf16.txt');
  const original = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('antes\r\n', 'utf16le')]);
  await fs.writeFile(target, original);
  const result = await f.service.editFile({
    path: target, content: 'depois\n', expectedHash: sha256(original)
  }, f.context);
  assert.equal(result.ok, true);
  assert.equal(result.encoding, 'utf16le');
  assert.deepEqual(await fs.readFile(target), Buffer.concat([
    Buffer.from([0xff, 0xfe]), Buffer.from('depois\r\n', 'utf16le')
  ]));
  const invalid = path.join(f.workspace, 'invalido.txt');
  const bad = Buffer.from([0xff, 0xfe, 0x41]);
  await fs.writeFile(invalid, bad);
  const rejected = await f.service.editFile({
    path: invalid, content: 'x', expectedHash: sha256(bad)
  }, f.context);
  assert.equal(rejected.error.code, 'INVALID_ENCODING');
  assert.deepEqual(await fs.readFile(invalid), bad);
});

test('patch exige contexto único e preserva BOM e quebras de linha', async t => {
  const f = await fixture(t);
  const target = path.join(f.workspace, 'patch.txt');
  const original = Buffer.from('\uFEFFum\r\ndois\r\n');
  await fs.writeFile(target, original);
  const result = await f.service.patchFile({
    path: target,
    expectedContext: 'dois',
    replacement: 'três\nquatro',
    expectedHash: sha256(original)
  }, f.context);
  assert.equal(result.ok, true);
  assert.equal((await fs.readFile(target, 'utf8')).replace(/^\uFEFF/, ''), 'um\r\ntrês\r\nquatro\r\n');
  const current = await fs.readFile(target);
  const unique = await f.service.patchFile({
    path: target,
    expectedContext: 'três',
    replacement: 'alterado',
    expectedHash: sha256(current)
  }, f.context);
  assert.equal(unique.ok, true);
  assert.equal((await fs.readFile(target, 'utf8')).replace(/^\uFEFF/, ''), 'um\r\nalterado\r\nquatro\r\n');
  const latest = await fs.readFile(target);
  const missing = await f.service.patchFile({
    path: target, expectedContext: 'inexistente', replacement: 'x', expectedHash: sha256(latest)
  }, f.context);
  assert.equal(missing.error.code, 'CONFLICT');
  await fs.writeFile(target, 'repete\nrepete\n');
  const repeated = await fs.readFile(target);
  const multiple = await f.service.patchFile({
    path: target, expectedContext: 'repete', replacement: 'x', expectedHash: sha256(repeated)
  }, f.context);
  assert.equal(multiple.error.code, 'CONFLICT');
  assert.equal(await fs.readFile(target, 'utf8'), 'repete\nrepete\n');
});

test('detecta alteração externa durante a preparação e não sobrescreve a nova versão', async t => {
  const f = await fixture(t);
  const target = path.join(f.external, 'concorrente.txt');
  const original = Buffer.from('original');
  await fs.writeFile(target, original);
  let reads = 0;
  const wrapped = { ...fs };
  wrapped.open = async (candidate, flags, mode) => {
    if (candidate === target && (flags & (fsConstants.O_WRONLY | fsConstants.O_RDWR | fsConstants.O_APPEND)) === 0) {
      reads += 1;
      if (reads === 3) await fs.writeFile(target, 'alteração externa');
    }
    return fs.open(candidate, flags, mode);
  };
  const injected = new WriteService({
    scopeStore: f.store,
    accessPolicy: f.policy,
    auditDirectory: path.join(f.internal, 'audit'),
    recoveryDirectory: path.join(f.internal, 'recovery'),
    fs: wrapped
  });
  t.after(() => injected.close());
  await f.store.authorize({
    path: f.external, accessMode: 'write', agentId: 'dev', authorizationOrigin: 'user-interface'
  });
  const result = await injected.editFile({
    path: target, content: 'não deve vencer', expectedHash: sha256(original)
  }, f.context);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'CONCURRENT_CHANGE');
  assert.equal(await fs.readFile(target, 'utf8'), 'alteração externa');
  assert.equal(reads >= 3, true);
});

test('falha de rename preserva original, backup e remove temporário', async t => {
  const f = await fixture(t);
  const target = path.join(f.external, 'rename.txt');
  const original = Buffer.from('original seguro');
  await fs.writeFile(target, original);
  const wrapped = { ...fs };
  let failed = false;
  wrapped.rename = async (source, destination) => {
    if (!failed && source.includes('.orion-') && destination === target) {
      failed = true;
      const error = new Error('falha injetada');
      error.code = 'EIO';
      throw error;
    }
    return fs.rename(source, destination);
  };
  const injected = new WriteService({
    scopeStore: f.store,
    accessPolicy: f.policy,
    auditDirectory: path.join(f.internal, 'audit'),
    recoveryDirectory: path.join(f.internal, 'recovery'),
    fs: wrapped
  });
  t.after(() => injected.close());
  await f.store.authorize({
    path: f.external, accessMode: 'write', agentId: 'dev', authorizationOrigin: 'user-interface'
  });
  const result = await injected.editFile({
    path: target, content: 'substituição', expectedHash: sha256(original)
  }, f.context);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'FS_ERROR');
  assert.deepEqual(await fs.readFile(target), original);
  assert.equal((await fs.readdir(path.join(f.internal, 'recovery'))).length, 1);
  assert.equal((await fs.readdir(path.dirname(target))).some(name => name.endsWith('.tmp')), false);
});

test('falha de verificação após rename recupera o original do backup', async t => {
  const f = await fixture(t);
  const target = path.join(f.external, 'verify.txt');
  const original = Buffer.from('original recuperável');
  await fs.writeFile(target, original);
  const wrapped = { ...fs };
  let corruptVerification = false;
  let renamed = false;
  wrapped.rename = async (source, destination) => {
    await fs.rename(source, destination);
    if (!renamed && source.includes('.orion-') && destination === target) {
      renamed = true;
      corruptVerification = true;
    }
  };
  wrapped.open = async (candidate, flags, mode) => {
    const handle = await fs.open(candidate, flags, mode);
    if (candidate === target && corruptVerification &&
        (flags & (fsConstants.O_WRONLY | fsConstants.O_RDWR | fsConstants.O_APPEND)) === 0) {
      corruptVerification = false;
      const read = handle.read.bind(handle);
      handle.read = async (...args) => {
        const result = await read(...args);
        if (result.bytesRead > 0) args[0][args[1]] = 0x58;
        return result;
      };
    }
    return handle;
  };
  const injected = new WriteService({
    scopeStore: f.store,
    accessPolicy: f.policy,
    auditDirectory: path.join(f.internal, 'audit'),
    recoveryDirectory: path.join(f.internal, 'recovery'),
    fs: wrapped
  });
  t.after(() => injected.close());
  await f.store.authorize({
    path: f.external, accessMode: 'write', agentId: 'dev', authorizationOrigin: 'user-interface'
  });
  const result = await injected.editFile({
    path: target, content: 'substituição', expectedHash: sha256(original)
  }, f.context);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'VERIFY_FAILED');
  assert.equal(result.recovered, true);
  assert.equal(result.committed, false);
  assert.deepEqual(await fs.readFile(target), original);
  const records = await auditRecords(f);
  assert.equal(records.some(record => record.outcome === 'recovered'), true);
});

test('criação simultânea não substitui vencedor e limpa temporário', async t => {
  const f = await fixture(t);
  const target = path.join(f.workspace, 'race.txt');
  const wrapped = { ...fs };
  let raced = false;
  wrapped.link = async (source, destination) => {
    if (!raced && destination === target) {
      raced = true;
      await fs.writeFile(target, 'vencedor externo');
    }
    return fs.link(source, destination);
  };
  const service = new WriteService({
    scopeStore: f.store,
    accessPolicy: f.policy,
    auditDirectory: path.join(f.internal, 'audit'),
    recoveryDirectory: path.join(f.internal, 'recovery'),
    fs: wrapped
  });
  t.after(() => service.close());
  const result = await service.createFile({ path: target, content: 'perdedor' }, f.context);
  assert.equal(result.error.code, 'CONFLICT');
  assert.equal(await fs.readFile(target, 'utf8'), 'vencedor externo');
  assert.equal((await fs.readdir(f.workspace)).some(name => name.endsWith('.tmp')), false);
});

test('bloqueia junction, traversal, UNC, ADS, dispositivo e nomes internos', async t => {
  const f = await fixture(t);
  const outside = path.join(f.directory, 'outside');
  await fs.mkdir(outside);
  const junction = path.join(f.workspace, 'atalho');
  await fs.symlink(outside, junction, 'junction');
  const blocked = await f.service.createFile({ path: path.join(junction, 'fuga.txt'), content: 'x' }, f.context);
  assert.equal(blocked.error.code, 'ACCESS_BLOCKED');
  assert.equal(await exists(path.join(outside, 'fuga.txt')), false);
  const attacks = [
    path.join(f.workspace, '..', 'fora.txt'),
    '\\\\servidor\\compartilhamento\\arquivo.txt',
    path.join(f.workspace, 'ads.txt:fluxo'),
    'C:\\CON',
    path.join(f.workspace, '.git', 'config')
  ];
  for (const target of attacks) {
    const result = await f.service.createFile({ path: target, content: 'x' }, f.context);
    assert.equal(result.ok, false, target);
    assert.equal(['INVALID_PATH', 'SCOPE_REQUIRED', 'PROTECTED_PATH'].includes(result.error.code), true, target);
  }
});

test('arquivo sensível exige decisão específica, sem conteúdo no prompt ou auditoria', async t => {
  const requests = [];
  const f = await fixture(t, {
    approveSensitiveFile: async request => {
      requests.push(request);
      return true;
    }
  });
  const target = path.join(f.workspace, '.env');
  const original = Buffer.from('SEGREDO=nao-registrar\n');
  await fs.writeFile(target, original);
  const result = await f.service.editFile({
    path: target, content: 'SEGREDO=novo\n', expectedHash: sha256(original)
  }, f.context);
  assert.equal(result.ok, true);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, target);
  assert.equal(requests[0].operation, 'edit_file');
  assert.equal(Object.hasOwn(requests[0], 'content'), false);
  const raw = JSON.stringify(await auditRecords(f));
  assert.equal(raw.includes('SEGREDO='), false);
  assert.equal(raw.includes('nao-registrar'), false);
  assert.equal(raw.includes('sensitive_authorization'), true);

  const deniedRequests = [];
  const denied = await fixture(t, {
    approveSensitiveFile: async request => {
      deniedRequests.push(request);
      return false;
    }
  });
  const deniedTarget = path.join(denied.workspace, '.env');
  const deniedOriginal = Buffer.from('ORIGINAL=preservar\n');
  await fs.writeFile(deniedTarget, deniedOriginal);
  const deniedResult = await denied.service.editFile({
    path: deniedTarget, content: 'ALTERADO=nao\n', expectedHash: sha256(deniedOriginal)
  }, denied.context);
  assert.equal(deniedResult.error.code, 'SENSITIVE_APPROVAL_DENIED');
  assert.equal(deniedRequests.length, 1);
  assert.deepEqual(await fs.readFile(deniedTarget), deniedOriginal);
  const deniedRaw = JSON.stringify(await auditRecords(denied));
  assert.equal(deniedRaw.includes('ORIGINAL='), false);
  assert.equal(deniedRaw.includes('"outcome":"denied"'), true);
});

test('revogação durante aprovação sensível bloqueia a gravação imediatamente', async t => {
  let store;
  const f = await fixture(t, {
    approveSensitiveFile: async () => {
      await store.revoke(f.scope.id);
      return true;
    }
  });
  store = f.store;
  const target = path.join(f.workspace, '.env');
  const original = Buffer.from('A=1\n');
  await fs.writeFile(target, original);
  const result = await f.service.editFile({
    path: target, content: 'A=2\n', expectedHash: sha256(original)
  }, f.context);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'SCOPE_REQUIRED');
  assert.deepEqual(await fs.readFile(target), original);
});

test('protege armazenamento interno e rejeita escopo write que o contenha', async t => {
  const f = await fixture(t);
  const internalTarget = path.join(f.internal, 'audit', 'injetado.jsonl');
  const denied = await f.service.createFile({ path: internalTarget, content: 'x' }, f.context);
  assert.equal(denied.ok, false);
  assert.equal(['SCOPE_REQUIRED', 'PROTECTED_PATH'].includes(denied.error.code), true);
  await assert.rejects(f.store.authorize({
    path: path.dirname(f.internal),
    accessMode: 'write',
    agentId: 'dev',
    authorizationOrigin: 'user-interface'
  }), /protege o armazenamento interno/);
  await assert.rejects(f.store.authorize({
    path: f.internal,
    accessMode: 'write',
    agentId: 'dev',
    authorizationOrigin: 'user-interface'
  }), /protege o armazenamento interno/);
});

test('auditoria obrigatória: commit sem registro retorna falha explícita', async t => {
  const f = await fixture(t);
  const target = path.join(f.external, 'audit.txt');
  const wrapped = { ...fs };
  wrapped.open = async (candidate, flags, mode) => {
    if (String(candidate).includes(path.sep + 'audit' + path.sep) &&
        (flags & fsConstants.O_APPEND) !== 0) {
      const error = new Error('auditoria indisponível');
      error.code = 'EACCES';
      throw error;
    }
    return fs.open(candidate, flags, mode);
  };
  const injected = new WriteService({
    scopeStore: f.store,
    accessPolicy: f.policy,
    auditDirectory: path.join(f.internal, 'audit'),
    recoveryDirectory: path.join(f.internal, 'recovery'),
    fs: wrapped
  });
  t.after(() => injected.close());
  await f.store.authorize({
    path: f.external, accessMode: 'write', agentId: 'dev', authorizationOrigin: 'user-interface'
  });
  const result = await injected.createFile({ path: target, content: 'commit real' }, f.context);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'AUDIT_FAILED');
  assert.equal(result.committed, true, JSON.stringify(result));
  assert.equal(await fs.readFile(target, 'utf8'), 'commit real');
});

test('persiste permissão e funciona após reinício do serviço', async t => {
  const f = await fixture(t);
  const target = path.join(f.workspace, 'persistente.txt');
  await f.service.createFile({ path: target, content: 'inicial' }, f.context);
  await f.service.close();
  const restartedStore = new ScopeStore({ file: f.file, protectedPaths: [f.internal] });
  await restartedStore.load();
  const restarted = new WriteService({
    scopeStore: restartedStore,
    accessPolicy: f.policy,
    auditDirectory: path.join(f.internal, 'audit'),
    recoveryDirectory: path.join(f.internal, 'recovery')
  });
  t.after(() => restarted.close());
  const current = await fs.readFile(target);
  const result = await restarted.editFile({
    path: target, content: 'após reinício', expectedHash: sha256(current)
  }, f.context);
  assert.equal(result.ok, true);
  assert.equal(await fs.readFile(target, 'utf8'), 'após reinício');
});

test('solicitação de escopo não autoriza nem amplia pasta e rejeita execute', async t => {
  const f = await fixture(t);
  const requested = path.join(f.directory, 'novo-projeto');
  const before = f.store.list().length;
  const result = f.service.requestScope({
    path: requested, accessMode: 'write', reason: 'projeto solicitado'
  }, f.context);
  assert.equal(result.ok, true);
  assert.equal(result.authorized, false);
  assert.equal(result.request.path, requested);
  assert.equal(result.request.accessMode, 'write');
  assert.equal(result.request.agentId, 'dev');
  assert.equal(f.store.list().length, before);
  assert.equal(f.store.findAuthorized(requested, 'write', 'dev'), null);
  assert.throws(() => f.service.requestScope({
    path: requested, accessMode: 'execute'
  }, f.context), { code: 'INVALID_REQUEST' });
});

test('valida hash, conteúdo, limites e encerramento', async t => {
  const f = await fixture(t);
  const target = path.join(f.workspace, 'limite.txt');
  await fs.writeFile(target, 'abc');
  const current = await fs.readFile(target);
  for (const expectedHash of ['', 'abc', 'g'.repeat(64)]) {
    const result = await f.service.editFile({ path: target, content: 'x', expectedHash }, f.context);
    assert.equal(result.error.code, 'INVALID_REQUEST');
  }
  const oversized = await f.service.createFile({
    path: path.join(f.workspace, 'grande.txt'), content: 'x'.repeat(4 * 1024 * 1024 + 1)
  }, f.context);
  assert.equal(oversized.error.code, 'LIMIT_EXCEEDED');
  const missing = await f.service.editFile({
    path: path.join(f.workspace, 'nao-existe.txt'), content: 'x', expectedHash: sha256(current)
  }, f.context);
  assert.equal(missing.error.code, 'NOT_FOUND');
  await f.service.close();
  await assert.rejects(f.service.createDirectory({ path: path.join(f.workspace, 'fechado') }, f.context), {
    code: 'CLOSED'
  });
});

test('escrita funciona nas unidades C, D, E e F disponíveis usando apenas fixtures próprias', async t => {
  const f = await fixture(t);
  const tested = [];
  for (const letter of ['C', 'D', 'E', 'F']) {
    const root = letter + ':\\';
    let stat;
    try {
      stat = await fs.stat(root);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    if (!stat.isDirectory()) continue;
    const volumeFixture = await fs.mkdtemp(path.join(root, 'ORION-E2-'));
    t.after(() => fs.rm(volumeFixture, { recursive: true, force: true }));
    await f.store.authorize({
      path: volumeFixture,
      accessMode: 'write',
      agentId: 'dev',
      authorizationOrigin: 'user-interface'
    });
    const target = path.join(volumeFixture, 'nested', 'arquivo.txt');
    const directory = await f.service.createDirectory({ path: path.dirname(target) }, f.context);
    assert.equal(directory.ok, true, letter);
    const created = await f.service.createFile({ path: target, content: letter + '\n' }, f.context);
    assert.equal(created.ok, true, letter);
    assert.equal(await fs.readFile(target, 'utf8'), letter + '\n');
    tested.push(letter);
  }
  assert.equal(tested.length >= 2, true, 'C e D devem estar disponíveis no ambiente validado');
  t.diagnostic('Unidades validadas: ' + tested.join(', '));
});
