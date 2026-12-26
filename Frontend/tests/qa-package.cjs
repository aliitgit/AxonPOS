// Local release smoke test. No application .env, installer execution or update request.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { createInterface } = require('node:readline');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../release/win-unpacked/resources');
const { listPackage } = require('@electron/asar');

async function check() {
  assert.equal(process.env.AXON_QA, 'CasherDB_QA');
  assert.ok(!listPackage(path.join(root,'app.asar')).some(p => /QA_REPORT|pos\.live|qa-package/i.test(p)));
  const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'axon-qa-smoke-'));
  try {
    for (let i=0;i<2;i++) {
      const nonce = randomUUID();
      const env = { ...process.env, APPDATA:temp, LOCALAPPDATA:temp, PORT:'0',
        DB_NAME:'CasherDB_QA', DB_SERVER:'127.0.0.1', DB_PORT:'1433', DB_USER:'',
        DB_PASSWORD:'', DB_PASSWORD_DPAPI:'', DB_TLS:'compatible',
        AXON_MIGRATE:'0', AXON_DESKTOP_TOKEN:nonce };
      const proc = spawn(path.join(root,'backend-bin/axon-backend.exe'),
        ['--electron','--env-file',path.join(temp,'no-config.env')],
        { env, cwd:temp, windowsHide:true, timeout:30000, stdio:['pipe','pipe','inherit'] });
      const ended = once(proc,'exit');
      let result, metadata;
      try {
        for await (const line of createInterface({input:proc.stdout})) {
          if (line.startsWith('AXON_DATABASE=')) {
            metadata=JSON.parse(line.slice(14));
            assert.deepEqual(metadata,{database:'CasherDB_QA',server:'127.0.0.1',port:'1433',auth:'Windows',tls:'compatible'});
          }
          const match = line.match(/^AXON_BACKEND_PORT=(\d+)$/);
          if (!match) continue;
          const url = 'http://127.0.0.1:'+match[1]+'/api/health';
          assert.equal((await fetch(url)).status,403);
          result = await (await fetch(url,{headers:{'X-Axon-Client':nonce}})).json();
          assert.ok(result.db && result.success && result.schema_version >= 4);
          break;
        }
      } finally {
        proc.stdin.end();
        const [code] = await ended;
        assert.equal(code,0);
      }
      assert.ok(result && metadata);
      console.log('PASS packaged startup',i+1,result.backend_version,'schema',result.schema_version);
    }
  } finally {
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
  }
}
check().catch(e=>{console.error(e);process.exitCode=1;});
