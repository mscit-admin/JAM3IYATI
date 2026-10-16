import { buildApp } from './app.js';
import { config } from './config.js';
import { migrate } from './db/migrate.js';
import { attachSocket } from './socket.js';
import { startJobs } from './jobs.js';

async function main() {
  if (config.isProd && config.appSecret.length < 32) throw new Error('APP_SECRET must be at least 32 characters');
  if (process.env.MIGRATE_ON_START !== 'false') await migrate((m) => console.log(m));
  const app = await buildApp({ logger: true });
  attachSocket(app.server);
  await app.listen({ port: config.port, host: config.host });
  startJobs((m) => app.log.info(m));
  const stop = async () => { await app.close(); process.exit(0); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((e) => { console.error(e); process.exit(1); });
