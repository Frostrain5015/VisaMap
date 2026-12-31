// Local-only supervisor. The API serves dist/ and owns the browser session.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const secret = () => randomBytes(24).toString('hex');
const collector = secret(),
  notifier = secret(),
  password = process.env.VM_LOCAL_PASSWORD || secret();
const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

function start(name, options) {
  const dir = 'services/vm-' + name + '/target/';
  const jar = readdirSync(dir).find((file) => file.endsWith('.jar'));
  if (!jar) throw Error('Missing ' + name + ' jar');
  const child = spawn('java', ['-jar', dir + jar], {
    stdio: 'inherit',
    windowsHide: true,
    env: {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) => !/^(VM_|SPRING_|FROST_ID_|VISAMAP_)/i.test(key),
        ),
      ),
      SPRING_PROFILES_ACTIVE: 'local',
      ...options,
    },
  });
  children.push(child);
  child.on('error', (e) => {
    console.error(e.message);
    stop(1);
  });
  child.on('exit', () => stop(1));
}
try {
  start('collector', { VM_COLLECTOR_SECRET: collector });
  start('notifier', { VM_NOTIFIER_SECRET: notifier });
  start('api', {
    VM_COLLECTOR_SECRET: collector,
    VM_NOTIFIER_SECRET: notifier,
    VM_LOCAL_PASSWORD: password,
  });
  const url = 'http://127.0.0.1:8787';
  for (let attempt = 0; attempt < 120 && !stopping; attempt++) {
    await delay(500);
    const ok = await Promise.all(
      [8787, 8791, 8792].map((port) =>
        fetch('http://127.0.0.1:' + port + '/actuator/health', {
          signal: AbortSignal.timeout(1000),
        })
          .then((r) => r.ok)
          .catch(() => false),
      ),
    );
    if (ok.every(Boolean)) {
      console.log('VisaMap  ' + url);
      if (!process.env.VM_LOCAL_PASSWORD) console.log('本次登录密码  ' + password);
      break;
    }
    if (attempt === 119) throw Error('Service startup timed out');
  }
} catch (e) {
  console.error(e.message);
  stop(1);
}
