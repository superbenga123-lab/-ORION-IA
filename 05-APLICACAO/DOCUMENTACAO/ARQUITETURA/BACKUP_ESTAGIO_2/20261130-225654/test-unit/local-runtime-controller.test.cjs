'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { LocalRuntimeController } = require(path.resolve(__dirname, '..', '..', '..', '05-APLICACAO', 'services', 'local-runtime-controller.cjs'));

const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture({ cloudActive = false } = {}) {
  const calls = [];
  let active = cloudActive;
  let releaseSuspend = null;
  let suspendBlocked = false;
  const supervisor = {
    suspendForCloud: async () => {
      calls.push('suspend');
      if (suspendBlocked) {
        await new Promise(resolve => { releaseSuspend = resolve; });
      }
      return true;
    },
    resumeLocal: () => { calls.push('resume'); return true; },
    status: async () => ({ connected: false, serverOwnedByApp: false })
  };
  let starts = 0;
  const controller = new LocalRuntimeController({
    supervisor,
    isCloudActive: () => active,
    startLocalServer: async () => { starts += 1; calls.push('start'); return { connected: true }; },
    logger: () => {},
    onChange: () => calls.push('change')
  });
  return {
    controller,
    calls,
    starts: () => starts,
    setCloudActive: value => { active = value; },
    blockSuspend: () => { suspendBlocked = true; },
    releaseSuspend: () => { if (releaseSuspend) releaseSuspend(); }
  };
}

test('inicializacao com nuvem ativa suspende o local e nao inicia o servidor', async () => {
  const f = fixture({ cloudActive: true });
  await f.controller.startAtLaunch();
  assert.equal(f.starts(), 0);
  assert.ok(f.calls.includes('suspend'));
  assert.equal(f.controller.isCloudMode(), true);
  assert.equal(f.controller.isStoppedForCloud(), true);
});

test('ativar nuvem durante uso local suspende o servidor local', async () => {
  const f = fixture();
  await f.controller.startAtLaunch();
  assert.equal(f.starts(), 1);
  assert.equal(f.controller.isCloudMode(), false);

  f.setCloudActive(true);
  await f.controller.enterCloudMode();
  assert.equal(f.starts(), 1);
  assert.ok(f.calls.includes('suspend'));
  assert.equal(f.controller.isCloudMode(), true);
  assert.equal(f.controller.isStoppedForCloud(), true);
});

test('voltar para modelo local retoma o supervisor e inicia o servidor', async () => {
  const f = fixture({ cloudActive: true });
  await f.controller.startAtLaunch();
  assert.equal(f.starts(), 0);

  f.setCloudActive(false);
  await f.controller.enterLocalMode();
  assert.equal(f.starts(), 1);
  assert.equal(f.calls.filter(item => item === 'resume').length >= 1, true);
  assert.equal(f.controller.isCloudMode(), false);
  assert.equal(f.controller.isStoppedForCloud(), false);
});

test('retorno ao modo local aguarda a transicao de nuvem e revalida antes de iniciar', async () => {
  const f = fixture({ cloudActive: true });
  f.blockSuspend();
  const cloud = f.controller.enterCloudMode();
  await tick();
  const local = f.controller.enterLocalMode();
  await tick();
  assert.equal(f.starts(), 0);
  f.releaseSuspend();
  await cloud;
  await assert.rejects(local, /nuvem foi reativada/i);
  assert.equal(f.starts(), 0);
  assert.equal(f.controller.isCloudMode(), true);
});

test('status de transicao nao anuncia RAM liberada antes do encerramento', async () => {
  const f = fixture();
  f.setCloudActive(true);
  f.blockSuspend();
  const transition = f.controller.enterCloudMode();
  await tick();
  assert.equal(f.controller.isCloudStopping(), true);
  assert.equal(f.controller.isStoppedForCloud(), false);
  f.releaseSuspend();
  await transition;
  assert.equal(f.controller.isCloudStopping(), false);
  assert.equal(f.controller.isStoppedForCloud(), true);
});

test('falha ao suspender desfaz o estado de nuvem e preserva a retomada local', async () => {
  const f = fixture();
  f.controller.supervisor.suspendForCloud = async () => {
    f.calls.push('suspend');
    throw new Error('taskkill falhou');
  };
  f.setCloudActive(false);
  await assert.rejects(f.controller.enterCloudMode(), /taskkill falhou/);
  assert.equal(f.controller.isStoppedForCloud(), false);
  assert.ok(f.calls.includes('resume'));
});

test('syncWithCloudState inicia o local somente quando a nuvem foi desativada', async () => {
  const f = fixture({ cloudActive: true });
  await f.controller.startAtLaunch();
  f.setCloudActive(false);
  await f.controller.syncWithCloudState();
  assert.equal(f.starts(), 1);
  await f.controller.syncWithCloudState();
  assert.equal(f.starts(), 1);
});

test('fila de ciclo de vida serializa operacoes e libera apos erro', async () => {
  const f = fixture();
  let activeOperations = 0;
  let maxConcurrent = 0;
  const operation = name => f.controller.runExclusive(async () => {
    activeOperations += 1;
    maxConcurrent = Math.max(maxConcurrent, activeOperations);
    await new Promise(resolve => setTimeout(resolve, 5));
    activeOperations -= 1;
    return name;
  });

  const results = await Promise.all([operation('a'), operation('b'), operation('c')]);
  assert.deepEqual(results, ['a', 'b', 'c']);
  assert.equal(maxConcurrent, 1);

  await assert.rejects(f.controller.runExclusive(async () => { throw new Error('falha controlada'); }), /falha controlada/);
  assert.equal(await f.controller.runExclusive(() => 'depois-do-erro'), 'depois-do-erro');
});

test('transicao para nuvem aborta se a nuvem for desativada durante a suspensao', async () => {
  const f = fixture({ cloudActive: true });
  f.blockSuspend();
  const transition = f.controller.enterCloudMode();
  await tick();
  f.setCloudActive(false);
  f.releaseSuspend();
  await assert.rejects(transition, /desativada durante a transicao/i);
  assert.equal(f.controller.isCloudMode(), false);
  assert.equal(f.controller.isStoppedForCloud(), false);
  assert.equal(f.controller.isCloudStopping(), false);
  assert.ok(f.calls.includes('resume'));
});

test('encerramento bloqueia novas operacoes e impede inicio local', async () => {
  const f = fixture();
  f.controller.requestShutdown();
  await assert.rejects(f.controller.enterLocalMode(), /encerramento/i);
  await assert.rejects(f.controller.runExclusive(() => 'x'), /encerramento/i);
  await assert.rejects(f.controller.syncWithCloudState(), /encerramento/i);
  assert.equal(f.starts(), 0);
});
