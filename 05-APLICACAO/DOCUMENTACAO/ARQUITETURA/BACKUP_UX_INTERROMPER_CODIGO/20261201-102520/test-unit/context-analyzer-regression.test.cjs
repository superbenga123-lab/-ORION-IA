'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ContextAnalyzer } = require('../../../05-APLICACAO/services/reasoning-engine.cjs');

const TEMP_ROOT = 'C:\\Users\\eric\\AppData\\Local\\Temp\\opencode';

test('ContextAnalyzer — dependencias declaradas detectam Prettier sem erro', async () => {
  const fixture = fs.mkdtempSync(path.join(TEMP_ROOT, 'orion-context-regression-'));
  try {
    fs.writeFileSync(
      path.join(fixture, 'package.json'),
      JSON.stringify({
        name: 'orion-fixture',
        devDependencies: { prettier: '3.0.0', eslint: '9.0.0' }
      }),
      'utf8'
    );
    fs.writeFileSync(path.join(fixture, 'index.js'), 'module.exports = {};\n', 'utf8');

    const analyzer = new ContextAnalyzer({ workspaceRoot: fixture });
    const context = await analyzer.analyzeProject(fixture);

    assert.equal(context.techStack.tools.includes('Prettier'), true);
    assert.equal(context.techStack.tools.includes('ESLint'), true);
    assert.equal(context.packageInfo.devDependencies.prettier, '3.0.0');
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});
