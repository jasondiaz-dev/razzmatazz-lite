// Run an npm script with environment variables, for agents whose shells only allow plain commands:
//   node tools/agent/envrun.cjs PACING_WRITE=1 GATE_SEEDS=4 -- test:pacing [--log file]
const { spawnSync } = require('child_process');
const fs = require('fs');
const args = process.argv.slice(2), env = { ...process.env };
let i = 0;
for (; i < args.length && args[i] !== '--'; i++) { const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(args[i]); if (!m) { console.error(`bad env ${args[i]}`); process.exit(2); } env[m[1]] = m[2]; }
const rest = args.slice(i + 1), li = rest.indexOf('--log'), log = li >= 0 ? rest[li + 1] : null;
const script = rest.filter((_, k) => li < 0 || (k !== li && k !== li + 1))[0];
if (!script) { console.error('usage: envrun.cjs VAR=v ... -- <npm script> [--log file]'); process.exit(2); }
const r = spawnSync('npm', ['run', '-s', script], { env, shell: true, encoding: 'utf8', maxBuffer: 1 << 28 });
const out = (r.stdout || '') + (r.stderr || '');
if (log) { fs.writeFileSync(log, out); console.log(out.split('\n').slice(-40).join('\n')); } else process.stdout.write(out);
console.log(`[envrun] exit ${r.status}`);
process.exit(r.status ?? 1);
