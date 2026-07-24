import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';

import { DataDirectoryLease } from '../runtime/data-directory.mjs';
import { CredentialVault } from '../security/credential-vault.mjs';
import { openOAuthTransaction } from '../security/oauth-transaction-envelope.mjs';
import { credentialEnvelopeSchemaSql, dashboardAnalyticsSchemaSql, oauthLifecycleSchemaSql, poolPolicySchemaSql, reportAnalyticsSchemaSql, schedulerSchemaSql, sessionContinuitySchemaSql, quotaWindowColumnMigrations, quotaWindowSchemaSql, currentSchemaVersion, domainSchemaContractVersion } from './schema.mjs';
import { clearRestoreJournal, recoverInterruptedRestore, writeRestoreJournal } from './recovery.mjs';
import { Phase2Store } from './store.mjs';

const BACKUP_CONTRACT = 'grok-pool-backup/v1';
const WRITER_MARKER_CONTRACT = 'grok-pool-writer-schema/v1';

export class PersistenceMaintenanceError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'PersistenceMaintenanceError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }
}

async function exists(file) { return fs.access(file).then(() => true, () => false); }

async function syncDirectory(directory) {
  const handle = await fs.open(directory, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

async function syncFile(file) {
  const handle = await fs.open(file, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

async function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const handle = await fs.open(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let position = 0;
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead)); position += bytesRead;
    }
  } finally { await handle.close(); }
  return hash.digest('hex');
}

function parseSetting(row) {
  if (!row) return null;
  try {
    const value = JSON.parse(row.value_json);
    return Number.isSafeInteger(value.version) && value.version > 0 ? value.version : null;
  } catch { return null; }
}

function checkDatabase(databasePath, { expectedSchemaVersion = null } = {}) {
  let database;
  try {
    database = new DatabaseSync(databasePath, { readOnly: true, timeout: 5000 });
    const quick = database.prepare('PRAGMA quick_check').all();
    if (quick.length !== 1 || quick[0].quick_check !== 'ok') throw new PersistenceMaintenanceError('database-corrupt', 'database integrity check failed');
    const integrity = database.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') throw new PersistenceMaintenanceError('database-corrupt', 'database integrity check failed');
    const foreignKeys = database.prepare('PRAGMA foreign_key_check').all();
    if (foreignKeys.length) throw new PersistenceMaintenanceError('database-foreign-key-invalid', 'database foreign-key check failed');
    const migration = database.prepare('SELECT version,contract_version FROM schema_migrations ORDER BY version DESC LIMIT 1').get();
    if (!migration || (expectedSchemaVersion !== null && migration.version !== expectedSchemaVersion)) throw new PersistenceMaintenanceError('database-schema-invalid', 'database schema version is invalid');
    return Object.freeze({ version: migration.version, contractVersion: migration.contract_version });
  } catch (error) {
    if (error instanceof PersistenceMaintenanceError) throw error;
    throw new PersistenceMaintenanceError('database-corrupt', 'database cannot be opened or checked');
  } finally { database?.close(); }
}

function unsignedManifest(manifest) {
  const { authentication, ...unsigned } = manifest;
  return unsigned;
}

function manifestMac(manifest, key) {
  return crypto.createHmac('sha256', key).update(JSON.stringify(unsignedManifest(manifest))).digest('hex');
}

async function invokeFault(faultInjector, phase) {
  if (!faultInjector) return;
  try { await faultInjector(phase); }
  catch { throw new PersistenceMaintenanceError('maintenance-fault-injected', 'maintenance fault injected', { phase }); }
}

function invokeSynchronousFault(faultInjector, phase) {
  if (!faultInjector) return;
  try {
    const result = faultInjector(phase);
    if (result && typeof result.then === 'function') throw new PersistenceMaintenanceError('async-migration-fault-invalid', 'migration fault injector must be synchronous');
  } catch (error) {
    if (error instanceof PersistenceMaintenanceError) throw error;
    throw new PersistenceMaintenanceError('maintenance-fault-injected', 'maintenance fault injected', { phase });
  }
}

async function protectedEntry(file, { directory = false } = {}) {
  const stat = await fs.lstat(file);
  const expectedUid = typeof process.getuid === 'function' ? process.getuid() : stat.uid;
  if ((directory ? !stat.isDirectory() : !stat.isFile()) || stat.isSymbolicLink() || stat.uid !== expectedUid || (stat.mode & 0o077) !== 0) throw new PersistenceMaintenanceError('backup-permission-invalid', 'backup protection is invalid');
  return stat;
}

async function assertMaintenanceDataDirectory(dataDir) {
  if (!await exists(dataDir)) return;
  const stat = await fs.lstat(dataDir);
  const expectedUid = typeof process.getuid === 'function' ? process.getuid() : stat.uid;
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== expectedUid || (stat.mode & 0o077) !== 0) throw new PersistenceMaintenanceError('data-directory-protection-invalid', 'maintenance data-directory protection is invalid');
}

async function createBackupFromPath({ databasePath, markerPath, destination, keyProvider, now, purpose = 'operator-backup' }) {
  const resolved = path.resolve(destination);
  if (await exists(resolved)) throw new PersistenceMaintenanceError('backup-target-exists', 'backup target already exists');
  const parent = path.dirname(resolved);
  await fs.mkdir(parent, { recursive: true, mode: 0o700 });
  const temporary = path.join(parent, `.backup-${crypto.randomUUID()}.tmp`);
  await fs.mkdir(temporary, { mode: 0o700 });
  try {
    const marker = JSON.parse(await fs.readFile(markerPath, 'utf8'));
    if (marker.contractVersion !== WRITER_MARKER_CONTRACT || !Number.isSafeInteger(marker.schemaVersion)) throw new PersistenceMaintenanceError('schema-marker-invalid', 'schema marker is invalid');
    const source = new DatabaseSync(databasePath, { readOnly: true, timeout: 5000 });
    const databaseCopy = path.join(temporary, 'database.sqlite');
    try { await backup(source, databaseCopy); } finally { source.close(); }
    await fs.chmod(databaseCopy, 0o600); await syncFile(databaseCopy);
    const checked = checkDatabase(databaseCopy, { expectedSchemaVersion: marker.schemaVersion });
    const copied = new DatabaseSync(databaseCopy, { readOnly: true });
    let keyVersions;
    let credentialCount;
    let oauthKeyVersions;
    let oauthTransactionCount;
    let activeKeyVersion;
    try {
      const hasEnvelopes = copied.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='credential_envelopes'").get().count === 1;
      keyVersions = hasEnvelopes ? copied.prepare('SELECT DISTINCT key_version FROM credential_envelopes ORDER BY key_version').all().map(row => row.key_version) : [];
      credentialCount = hasEnvelopes ? copied.prepare('SELECT count(*) AS count FROM credential_envelopes').get().count : 0;
      const hasOAuth = copied.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='oauth_transactions'").get().count === 1;
      oauthKeyVersions = hasOAuth ? copied.prepare('SELECT DISTINCT key_version FROM oauth_transactions ORDER BY key_version').all().map(row => row.key_version) : [];
      oauthTransactionCount = hasOAuth ? copied.prepare('SELECT count(*) AS count FROM oauth_transactions').get().count : 0;
      const setting = copied.prepare("SELECT value_json FROM settings WHERE key='vault.active-key-version'").get();
      activeKeyVersion = parseSetting(setting) ?? 1;
    } finally { copied.close(); }
    const authenticationKey = await keyProvider.ensure(activeKeyVersion);
    const databaseStat = await fs.stat(databaseCopy);
    const manifest = {
      contractVersion: BACKUP_CONTRACT, backupId: crypto.randomUUID(), purpose,
      createdAt: now().toISOString(), schemaVersion: marker.schemaVersion,
      domainContractVersion: checked.contractVersion, databaseFile: 'database.sqlite',
      databaseBytes: databaseStat.size, databaseSha256: await sha256File(databaseCopy),
      credentialCount, keyVersions, oauthTransactionCount, oauthKeyVersions, authenticationKeyVersion: activeKeyVersion,
    };
    try { manifest.authentication = manifestMac(manifest, authenticationKey); }
    finally { authenticationKey.fill(0); }
    const markerCopy = path.join(temporary, 'schema.json');
    await fs.writeFile(markerCopy, `${JSON.stringify(marker)}\n`, { mode: 0o600 }); await syncFile(markerCopy);
    const manifestPath = path.join(temporary, 'manifest.json');
    await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 }); await syncFile(manifestPath);
    await syncDirectory(temporary);
    await fs.rename(temporary, resolved); await syncDirectory(parent);
    return Object.freeze({ destination: resolved, manifest: Object.freeze({ ...manifest }) });
  } catch (error) {
    await fs.rm(temporary, { recursive: true, force: true });
    if (error instanceof PersistenceMaintenanceError) throw error;
    throw new PersistenceMaintenanceError('backup-create-failed', 'backup creation failed');
  }
}

export async function createConsistentBackup({ store, destination, keyProvider, now = () => new Date(), purpose = 'operator-backup' }) {
  if (!store || !keyProvider) throw new PersistenceMaintenanceError('backup-dependency-missing', 'backup dependencies are required');
  await store.assertWritable();
  return createBackupFromPath({ databasePath: store.databasePath, markerPath: path.join(store.dataDir, 'schema.json'), destination, keyProvider, now, purpose });
}

export async function validateBackup({ bundleDir, keyProvider, acceptedSchemaVersions = [currentSchemaVersion] }) {
  const root = path.resolve(bundleDir);
  await protectedEntry(root, { directory: true });
  const manifestPath = path.join(root, 'manifest.json');
  const markerPath = path.join(root, 'schema.json');
  const databasePath = path.join(root, 'database.sqlite');
  await Promise.all([protectedEntry(manifestPath), protectedEntry(markerPath), protectedEntry(databasePath)]);
  let manifest;
  let marker;
  try { manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')); marker = JSON.parse(await fs.readFile(markerPath, 'utf8')); }
  catch { throw new PersistenceMaintenanceError('backup-manifest-invalid', 'backup manifest is invalid'); }
  if (manifest.contractVersion !== BACKUP_CONTRACT || !acceptedSchemaVersions.includes(manifest.schemaVersion) || manifest.databaseFile !== 'database.sqlite' || marker.contractVersion !== WRITER_MARKER_CONTRACT || marker.schemaVersion !== manifest.schemaVersion) throw new PersistenceMaintenanceError('backup-manifest-invalid', 'backup manifest is invalid');
  const databaseStat = await fs.stat(databasePath);
  if (databaseStat.size !== manifest.databaseBytes || await sha256File(databasePath) !== manifest.databaseSha256) throw new PersistenceMaintenanceError('backup-hash-mismatch', 'backup database does not match its manifest');
  const key = await keyProvider.load(manifest.authenticationKeyVersion);
  try {
    const expected = Buffer.from(manifestMac(manifest, key), 'hex');
    const actual = Buffer.from(manifest.authentication ?? '', 'hex');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) throw new PersistenceMaintenanceError('backup-authentication-failed', 'backup authentication failed');
  } finally { key.fill(0); }
  const checked = checkDatabase(databasePath, { expectedSchemaVersion: manifest.schemaVersion });
  if (checked.contractVersion !== manifest.domainContractVersion) throw new PersistenceMaintenanceError('backup-schema-mismatch', 'backup schema contract does not match its manifest');
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const hasEnvelopes = database.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='credential_envelopes'").get().count === 1;
    const versions = hasEnvelopes ? database.prepare('SELECT DISTINCT key_version FROM credential_envelopes ORDER BY key_version').all().map(row => row.key_version) : [];
    const count = hasEnvelopes ? database.prepare('SELECT count(*) AS count FROM credential_envelopes').get().count : 0;
    if (JSON.stringify(versions) !== JSON.stringify(manifest.keyVersions) || count !== manifest.credentialCount) throw new PersistenceMaintenanceError('backup-credential-index-mismatch', 'backup credential index is invalid');
    const hasOAuth = database.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='oauth_transactions'").get().count === 1;
    const oauthVersions = hasOAuth ? database.prepare('SELECT DISTINCT key_version FROM oauth_transactions ORDER BY key_version').all().map(row => row.key_version) : [];
    const oauthCount = hasOAuth ? database.prepare('SELECT count(*) AS count FROM oauth_transactions').get().count : 0;
    if (JSON.stringify(oauthVersions) !== JSON.stringify(manifest.oauthKeyVersions ?? []) || oauthCount !== (manifest.oauthTransactionCount ?? 0)) throw new PersistenceMaintenanceError('backup-oauth-index-mismatch', 'backup OAuth transaction index is invalid');
  } finally { database.close(); }
  return Object.freeze({ bundleDir: root, manifest: Object.freeze({ ...manifest }), integrity: 'ok' });
}

export async function restoreBackup({ bundleDir, dataDir, keyProvider, faultInjector = null }) {
  const target = path.resolve(dataDir);
  await assertMaintenanceDataDirectory(target);
  const lease = await new DataDirectoryLease(target).acquire();
  let verificationStore;
  let verificationVault;
  try {
    await recoverInterruptedRestore(target);
    const validated = await validateBackup({ bundleDir, keyProvider });
    const suffix = crypto.randomUUID();
    const activeDatabaseExists = await exists(path.join(target, 'phase2.sqlite'));
    const activeMarkerExists = await exists(path.join(target, 'schema.json'));
    if (activeDatabaseExists !== activeMarkerExists) throw new PersistenceMaintenanceError('storage-partial-state', 'active restore target is incomplete');
    const names = {
      stageDatabase: `.restore-stage-${suffix}.sqlite`, stageMarker: `.restore-stage-${suffix}.json`,
      rollbackDatabase: activeDatabaseExists ? `.restore-rollback-${suffix}.sqlite` : null,
      rollbackMarker: activeMarkerExists ? `.restore-rollback-${suffix}.json` : null,
    };
    const journal = phase => ({ contractVersion: 'grok-pool-restore-journal/v1', phase, ...names });
    await fs.copyFile(path.join(validated.bundleDir, 'database.sqlite'), path.join(target, names.stageDatabase));
    await fs.copyFile(path.join(validated.bundleDir, 'schema.json'), path.join(target, names.stageMarker));
    await fs.chmod(path.join(target, names.stageDatabase), 0o600); await fs.chmod(path.join(target, names.stageMarker), 0o600);
    await syncFile(path.join(target, names.stageDatabase)); await syncFile(path.join(target, names.stageMarker));
    await writeRestoreJournal(target, journal('prepared')); await invokeFault(faultInjector, 'after-prepared');
    if (names.rollbackDatabase) await fs.rename(path.join(target, 'phase2.sqlite'), path.join(target, names.rollbackDatabase));
    if (names.rollbackMarker) await fs.rename(path.join(target, 'schema.json'), path.join(target, names.rollbackMarker));
    await writeRestoreJournal(target, journal('old-moved')); await invokeFault(faultInjector, 'after-old-moved');
    await fs.rename(path.join(target, names.stageDatabase), path.join(target, 'phase2.sqlite'));
    await fs.rename(path.join(target, names.stageMarker), path.join(target, 'schema.json'));
    await writeRestoreJournal(target, journal('new-installed')); await invokeFault(faultInjector, 'after-new-installed');
    verificationStore = await Phase2Store.open({ dataDir: target, lease, acquireLease: false, recover: false });
    verificationVault = await CredentialVault.open({ store: verificationStore, keyProvider });
    const verifiedCredentials = await verificationVault.verifyAll();
    let verifiedOAuthTransactions = 0;
    for (const row of verificationStore.listOAuthTransactions({ limit: 1000 })) {
      const key = await keyProvider.load(row.key_version);
      try { openOAuthTransaction(row, key); verifiedOAuthTransactions += 1; }
      catch { throw new PersistenceMaintenanceError('oauth-envelope-invalid', 'OAuth transaction envelope cannot be authenticated'); }
      finally { key.fill(0); }
    }
    verificationVault.close(); verificationVault = null;
    await verificationStore.close(); verificationStore = null;
    await writeRestoreJournal(target, journal('verified')); await invokeFault(faultInjector, 'after-verified');
    if (names.rollbackDatabase) await fs.unlink(path.join(target, names.rollbackDatabase));
    if (names.rollbackMarker) await fs.unlink(path.join(target, names.rollbackMarker));
    await clearRestoreJournal(target);
    return Object.freeze({ restored: true, backupId: validated.manifest.backupId, credentialCount: verifiedCredentials.verified, oauthTransactionCount: verifiedOAuthTransactions, schemaVersion: validated.manifest.schemaVersion });
  } catch (error) {
    verificationVault?.close();
    await verificationStore?.close().catch(() => {});
    try { await recoverInterruptedRestore(target); }
    catch (recoveryError) {
      if (typeof recoveryError?.code === 'string') throw recoveryError;
      throw new PersistenceMaintenanceError('restore-recovery-failed', 'restore recovery failed');
    }
    if (error instanceof PersistenceMaintenanceError || typeof error?.code === 'string') throw error;
    throw new PersistenceMaintenanceError('restore-failed', 'backup restore failed');
  } finally { await lease.release(); }
}

async function writeCurrentMarker(dataDir) {
  const marker = { contractVersion: WRITER_MARKER_CONTRACT, schemaVersion: currentSchemaVersion };
  const temporary = path.join(dataDir, `.schema-${crypto.randomUUID()}.tmp`);
  await fs.writeFile(temporary, `${JSON.stringify(marker)}\n`, { mode: 0o600 }); await syncFile(temporary);
  await fs.rename(temporary, path.join(dataDir, 'schema.json')); await fs.chmod(path.join(dataDir, 'schema.json'), 0o600); await syncDirectory(dataDir);
}

export async function migrateStore({ dataDir, keyProvider, backupRoot, now = () => new Date(), faultInjector = null }) {
  const target = path.resolve(dataDir);
  await assertMaintenanceDataDirectory(target);
  const lease = await new DataDirectoryLease(target).acquire();
  let database;
  try {
    await recoverInterruptedRestore(target);
    let marker;
    try { marker = JSON.parse(await fs.readFile(path.join(target, 'schema.json'), 'utf8')); }
    catch { throw new PersistenceMaintenanceError('schema-marker-invalid', 'schema marker is invalid'); }
    if (marker.contractVersion !== WRITER_MARKER_CONTRACT || !Number.isSafeInteger(marker.schemaVersion)) throw new PersistenceMaintenanceError('schema-marker-invalid', 'schema marker is invalid');
    if (marker.schemaVersion > currentSchemaVersion) throw new PersistenceMaintenanceError('schema-too-new', 'schema version is not supported');
    if (marker.schemaVersion < 2) throw new PersistenceMaintenanceError('schema-too-old', 'schema version has no supported automatic migration');
    const databasePath = path.join(target, 'phase2.sqlite');
    const checked = checkDatabase(databasePath);
    if (checked.version === currentSchemaVersion && marker.schemaVersion < currentSchemaVersion) {
      if (checked.contractVersion !== domainSchemaContractVersion) throw new PersistenceMaintenanceError('schema-contract-mismatch', 'database schema contract is invalid');
      await writeCurrentMarker(target);
      return Object.freeze({ migrated: true, recoveredMarker: true, fromVersion: marker.schemaVersion, toVersion: currentSchemaVersion, backup: null });
    }
    if (checked.version !== marker.schemaVersion) throw new PersistenceMaintenanceError('schema-state-mismatch', 'database and schema marker disagree');
    if (marker.schemaVersion === currentSchemaVersion) return Object.freeze({ migrated: false, fromVersion: currentSchemaVersion, toVersion: currentSchemaVersion, backup: null });
    if (![2, 3, 4, 5].includes(marker.schemaVersion)) throw new PersistenceMaintenanceError('schema-path-unsupported', 'schema migration path is not supported');
    const fromVersion = marker.schemaVersion;
    const backupDestination = path.join(path.resolve(backupRoot), `pre-migration-v${fromVersion}-${now().toISOString().replaceAll(':', '-')}-${crypto.randomUUID()}`);
    const backupResult = await createBackupFromPath({ databasePath, markerPath: path.join(target, 'schema.json'), destination: backupDestination, keyProvider, now, purpose: 'migration-rollback' });
    database = new DatabaseSync(databasePath, { timeout: 5000 });
    database.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE');
    try {
      if (fromVersion === 2) {
        database.exec(credentialEnvelopeSchemaSql);
        database.prepare('INSERT INTO schema_migrations(version,contract_version,applied_at) VALUES (3,?,?)').run('grok-pool-domain-schema/v3', now().toISOString());
      }
      database.exec(oauthLifecycleSchemaSql);
      database.exec(schedulerSchemaSql);
      database.exec(sessionContinuitySchemaSql);
      database.exec(poolPolicySchemaSql);
      database.exec(dashboardAnalyticsSchemaSql);
      // M08-T04: additive covering indexes (idempotent, no backfill) for report distributions.
      database.exec(reportAnalyticsSchemaSql);
      // v6 (M07-T03): quota window columns are guarded ALTERs because ADD COLUMN is not
      // idempotent; the collection-run table and indexes are CREATE IF NOT EXISTS.
      const existingColumns = new Set(database.prepare('PRAGMA table_info(quota_observations)').all().map(column => column.name));
      for (const column of quotaWindowColumnMigrations) {
        if (!existingColumns.has(column.name)) database.exec(`ALTER TABLE quota_observations ADD COLUMN ${column.ddl}`);
      }
      database.exec(quotaWindowSchemaSql);
      database.prepare('INSERT INTO schema_migrations(version,contract_version,applied_at) VALUES (?,?,?)').run(currentSchemaVersion, domainSchemaContractVersion, now().toISOString());
      invokeSynchronousFault(faultInjector, 'after-schema-before-commit');
      database.exec('COMMIT');
    } catch (error) { try { database.exec('ROLLBACK'); } catch {} throw error; }
    database.exec('PRAGMA wal_checkpoint(TRUNCATE)'); database.close(); database = null;
    await invokeFault(faultInjector, 'after-database-commit');
    await writeCurrentMarker(target);
    await invokeFault(faultInjector, 'after-marker-write');
    checkDatabase(databasePath, { expectedSchemaVersion: currentSchemaVersion });
    return Object.freeze({ migrated: true, recoveredMarker: false, fromVersion, toVersion: currentSchemaVersion, backup: backupResult.destination });
  } catch (error) {
    if (error instanceof PersistenceMaintenanceError || typeof error?.code === 'string') throw error;
    throw new PersistenceMaintenanceError('migration-failed', 'schema migration failed');
  } finally { database?.close(); await lease.release(); }
}

export const persistenceBackupContractVersion = BACKUP_CONTRACT;
export const supportedAutomaticSchemaVersions = Object.freeze({ minimum: 2, current: currentSchemaVersion });
