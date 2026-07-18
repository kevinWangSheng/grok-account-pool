import { Phase2Store } from '../src/storage/store.mjs';

const store = await Phase2Store.open({ dataDir: process.argv[2] });
process.stdout.write('store-ready\n');
const close = async () => { await store.close(); process.exit(0); };
process.once('SIGTERM', close);
process.once('SIGINT', close);
setInterval(() => {}, 1000);
