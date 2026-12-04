'use strict';

const path = require('node:path');
const { ToolManager } = require(path.resolve(__dirname, '..', '..', 'src', 'main', 'services', 'tool-manager', 'index.cjs'));
const { AccessPolicy } = require(path.resolve(__dirname, '..', '..', '..', '05-APLICACAO', 'services', 'access-policy.cjs'));

async function main() {
    const root = path.resolve(__dirname, '..', '..', '..');
    const accessPolicy = new AccessPolicy({ root });
    try {
        const manager = new ToolManager({ root, accessPolicy });
        const results = await manager.healthCheck();

        let failures = 0;

        console.log('');
        console.log('ORION IA - TESTE REAL DO GERENCIADOR');
        console.log('');

        for (const result of results) {
            const label = result.ok ? 'PASS' : 'FAIL';

            console.log(
                label + ' | ' +
                result.toolId + ' | ' +
                result.status +
                (result.exitCode === null ? '' : ' | exit ' + result.exitCode)
            );

            if (!result.ok) failures++;
        }

        console.log('');
        console.log('Ferramentas verificadas: ' + results.length);
        console.log('Falhas: ' + failures);

        if (failures > 0) {
            process.exitCode = 1;
        } else {
            console.log('GERENCIADOR OPERACIONAL.');
        }
    } finally {
        accessPolicy.close();
    }
}

main().catch(error => {
    console.error('Falha no teste:', error.message);
    process.exitCode = 1;
});