import { DataDirectoryLease } from '../src/runtime/data-directory.mjs';

const lease = await new DataDirectoryLease(process.argv[2]).acquire();
process.stdout.write('locked\n');
const close = async () => { await lease.release(); process.exit(0); };
process.once('SIGTERM', close);
process.once('SIGINT', close);
setInterval(() => {}, 1000);
