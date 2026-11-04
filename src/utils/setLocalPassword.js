import bcrypt from 'bcrypt';
import fs from 'fs';
import path from 'path';

// Writes the bcrypt hash into .env; the value never lands in tracked source.
const envPath = path.join(process.cwd(), '.env');
const password = process.argv[2];

if (!password) {
  console.error('Usage: npm run setup-admin -- <password>');
  process.exit(1);
}

const hash = await bcrypt.hash(password, 10);
const line = `WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH=${hash}`;
const current = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
const sep = current && !current.endsWith('\n') ? '\n' : '';
const updated = /^WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH=.*$/m.test(current)
  ? current.replace(/^WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH=.*$/m, line)
  : `${current}${sep}${line}\n`;

fs.writeFileSync(envPath, updated, { mode: 0o600 });
fs.chmodSync(envPath, 0o600);
console.log(`Wrote WEB_MANAGE_LOCAL_ADMIN_PASSWORD_HASH to ${envPath}. Restart the service to apply.`);
