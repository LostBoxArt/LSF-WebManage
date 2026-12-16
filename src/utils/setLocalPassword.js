import bcrypt from 'bcrypt';
import fs from 'fs';
import path from 'path';

// Writes the bcrypt hash into .env; the value never lands in tracked source.
const envPath = path.join(process.cwd(), '.env');
const argvPassword = process.argv[2];

const readPassword = async () => {
  if (argvPassword) {
    console.warn('Passing the password as an argument exposes it in shell history; prefer piping it on stdin.');
    return argvPassword;
  }

  if (process.stdin.isTTY) {
    return await new Promise((resolve) => {
      process.stdout.write('Admin password: ');
      process.stdin.setRawMode(true);
      let value = '';
      process.stdin.on('data', (chunk) => {
        const char = chunk.toString();
        if (char === '\n' || char === '\r') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          resolve(value);
        } else if (char === '\u0003') {
          process.exit(1);
        } else if (char === '\u007f' || char === '\b') {
          value = value.slice(0, -1);
        } else {
          value += char;
        }
      });
    });
  }

  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const value = Buffer.concat(chunks).toString().trim();
  if (!value) {
    console.error('Usage: npm run setup-admin   (or pipe the password on stdin)');
    process.exit(1);
  }
  return value;
};

const password = await readPassword();
if (!password.trim() || Buffer.byteLength(password) > 72) {
  console.error('Choose a nonempty password of at most 72 bytes for bcrypt.');
  process.exit(1);
}

const hash = await bcrypt.hash(password, 10);
const line = `LOCAL_ADMIN_PASSWORD_HASH=${hash}`;
const current = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
// Replace the current or pre-alpha.4 name in place so only one hash remains.
const hashLine = /^(WEB_MANAGE_)?LOCAL_ADMIN_PASSWORD_HASH=.*$/;
const lines = current ? current.replace(/\n$/, '').split('\n') : [];
const index = lines.findIndex((entry) => hashLine.test(entry));
const kept = lines.filter((entry, i) => i === index || !hashLine.test(entry));
const updated = index === -1
  ? [...kept, line].join('\n') + '\n'
  : kept.map((entry) => (hashLine.test(entry) ? line : entry)).join('\n') + '\n';

fs.writeFileSync(envPath, updated, { mode: 0o600 });
fs.chmodSync(envPath, 0o600);
console.log(`Wrote LOCAL_ADMIN_PASSWORD_HASH to ${envPath}. Restart the service to apply.`);
