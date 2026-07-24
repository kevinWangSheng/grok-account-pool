const ACCOUNT_HANDLE = /^acct-[0-9a-f]{16}$/;
const NO_MATCH_ACCOUNT_ID = '00000000-0000-4000-8000-000000000000';

export function resolveOpaqueAccountFilter({ store, pseudonymizer, account }) {
  if (account === null || account === undefined || account === '') return null;
  if (typeof account !== 'string' || !ACCOUNT_HANDLE.test(account)) throw Object.assign(new Error('account filter is invalid'), { code: 'invalid-request' });
  let afterId = '';
  do {
    const page = store.listAccounts({ afterId, limit: 1000 });
    const match = page.find(row => pseudonymizer.forAccount(row.id) === account);
    if (match) return match.id;
    afterId = page.at(-1)?.id ?? '';
    if (page.length < 1000) return NO_MATCH_ACCOUNT_ID;
  } while (true);
}
