import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '../..');

for (const envFile of ['.env.development.local', '.env.local', '.env']) {
  config({ path: path.join(projectRoot, envFile), override: false, quiet: true });
}
