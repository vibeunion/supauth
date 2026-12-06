import { dlopen, FFIType } from 'bun:ffi';
import { resolve } from 'node:path';
import { link, lstat, open, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

export interface FileIdentity {
  device: number;
  inode: number;
}

export interface OwnedFile {
  path: string;
  identity: FileIdentity;
}

export interface SensitiveOutputRequest {
  manifestPath: string;
  reviewPath: string;
  manifestContent: string;
  reviewContent: string;
}

interface OutputPlan {
  targetPath: string;
  content: string;
}

type OpenFile = Awaited<ReturnType<typeof open>>;

export interface OutputCommitEvent {
  stagedPath: string;
  targetPath: string;
}

export interface OutputTransactionHooks {
  beforeCommit?: (event: OutputCommitEvent) => void | Promise<void>;
  afterCommit?: (event: OutputCommitEvent) => void | Promise<void>;
  readCommittedStageIdentity?: (stagedPath: string) => Promise<FileIdentity | null>;
}

interface OutputTransaction {
  outputPlans: OutputPlan[];
  stagedFiles: OwnedFile[];
  stagePathFiles: Array<OwnedFile | null>;
  snapshots: Array<OwnedFile | null>;
  committedCount: number;
  preservedPaths: Set<string>;
  hooks: OutputTransactionHooks;
}

interface RestorationOutcome {
  failures: unknown[];
}

type TransactionPathSuffix = 'tmp' | 'backup' | 'recovery' | 'cleanup';

interface AtomicPathOperations {
  exchange(sourcePath: string, targetPath: string): void;
  noReplace(sourcePath: string, targetPath: string): void;
}

const AT_CURRENT_WORKING_DIRECTORY = -100;
const RENAME_NO_REPLACE = 1;
const RENAME_EXCHANGE = 2;
const DARWIN_RENAME_EXCLUSIVE = 4;

function transactionPath(targetPath: string, suffix: TransactionPathSuffix): string {
  return `${targetPath}.${randomBytes(12).toString('hex')}.${suffix}`;
}

function cPath(filePath: string): Buffer {
  return Buffer.from(`${filePath}\0`);
}

function assertNativeRename(
  returnCode: number,
  operation: 'exchange' | 'no-replace rename',
  sourcePath: string,
  targetPath: string,
): void {
  if (returnCode === 0) return;
  throw new Error(`Atomic ${operation} failed for ${sourcePath} -> ${targetPath}`);
}

function darwinAtomicPathOperations(): AtomicPathOperations {
  const library = dlopen('/usr/lib/libSystem.B.dylib', {
    renamex_np: {
      args: [FFIType.cstring, FFIType.cstring, FFIType.uint32_t],
      returns: FFIType.int,
    },
  });
  const renameWithFlags = (sourcePath: string, targetPath: string, flags: number) => {
    const returnCode = library.symbols.renamex_np(cPath(sourcePath), cPath(targetPath), flags);
    assertNativeRename(
      returnCode,
      flags === RENAME_EXCHANGE ? 'exchange' : 'no-replace rename',
      sourcePath,
      targetPath,
    );
  };
  return {
    exchange: (sourcePath, targetPath) => renameWithFlags(sourcePath, targetPath, RENAME_EXCHANGE),
    noReplace: (sourcePath, targetPath) => renameWithFlags(sourcePath, targetPath, DARWIN_RENAME_EXCLUSIVE),
  };
}

function linuxAtomicPathOperations(): AtomicPathOperations {
  const library = dlopen('libc.so.6', {
    renameat2: {
      args: [FFIType.int, FFIType.cstring, FFIType.int, FFIType.cstring, FFIType.uint32_t],
      returns: FFIType.int,
    },
  });
  const renameWithFlags = (sourcePath: string, targetPath: string, flags: number) => {
    const returnCode = library.symbols.renameat2(
      AT_CURRENT_WORKING_DIRECTORY,
      cPath(sourcePath),
      AT_CURRENT_WORKING_DIRECTORY,
      cPath(targetPath),
      flags,
    );
    assertNativeRename(
      returnCode,
      flags === RENAME_EXCHANGE ? 'exchange' : 'no-replace rename',
      sourcePath,
      targetPath,
    );
  };
  return {
    exchange: (sourcePath, targetPath) => renameWithFlags(sourcePath, targetPath, RENAME_EXCHANGE),
    noReplace: (sourcePath, targetPath) => renameWithFlags(sourcePath, targetPath, RENAME_NO_REPLACE),
  };
}

let loadedAtomicPathOperations: AtomicPathOperations | null = null;

function atomicPathOperations(): AtomicPathOperations {
  if (loadedAtomicPathOperations) return loadedAtomicPathOperations;
  if (process.platform === 'darwin') loadedAtomicPathOperations = darwinAtomicPathOperations();
  else if (process.platform === 'linux') loadedAtomicPathOperations = linuxAtomicPathOperations();
  else throw new Error(`Atomic output replacement is unsupported on ${process.platform}`);
  return loadedAtomicPathOperations;
}

function identityFromStats(stats: { dev: number; ino: number }): FileIdentity {
  return { device: stats.dev, inode: stats.ino };
}

function hasErrorCode(cause: unknown, code: string): boolean {
  return typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === code;
}

function sameIdentity(left: FileIdentity, right: FileIdentity): boolean {
  return left.device === right.device && left.inode === right.inode;
}

function transactionFailure(primaryCause: unknown, recoveryFailures: unknown[]): unknown {
  if (recoveryFailures.length === 0) return primaryCause;
  const recoverySummary = recoveryFailures
    .map(cause => cause instanceof Error ? cause.message : String(cause))
    .join('; ');
  return new AggregateError(
    [primaryCause, ...recoveryFailures],
    `Sensitive output transaction failed and recovery was incomplete: ${recoverySummary}`,
  );
}

async function currentIdentity(filePath: string): Promise<FileIdentity | null> {
  try {
    return identityFromStats(await lstat(filePath));
  } catch (cause) {
    if (hasErrorCode(cause, 'ENOENT')) return null;
    throw cause;
  }
}

async function retainMovedFile(movedPath: string, originalPath: string): Promise<unknown[]> {
  try {
    await link(movedPath, originalPath);
    return [];
  } catch (cause) {
    return [cause];
  }
}

async function removeOwnedFile(ownedFile: OwnedFile): Promise<void> {
  const cleanupPath = transactionPath(ownedFile.path, 'cleanup');
  try {
    atomicPathOperations().noReplace(ownedFile.path, cleanupPath);
  } catch (cause) {
    if (!await currentIdentity(ownedFile.path)) return;
    throw cause;
  }
  const movedIdentity = await currentIdentity(cleanupPath);
  if (movedIdentity && sameIdentity(movedIdentity, ownedFile.identity)) {
    await unlink(cleanupPath);
    return;
  }
  const recoveryFailures = movedIdentity ? await retainMovedFile(cleanupPath, ownedFile.path) : [];
  throw transactionFailure(
    new Error(`Refusing to remove a file not owned by this transaction; retained at ${cleanupPath}`),
    recoveryFailures,
  );
}

async function cleanupOwnedFiles(ownedFiles: OwnedFile[]): Promise<unknown[]> {
  const cleanupFailures: unknown[] = [];
  for (const ownedFile of ownedFiles) {
    try {
      await removeOwnedFile(ownedFile);
    } catch (cause) {
      cleanupFailures.push(cause);
    }
  }
  return cleanupFailures;
}

async function persistAndCloseFile(openFile: OpenFile, content: string): Promise<unknown[]> {
  const writeFailures: unknown[] = [];
  try {
    await openFile.writeFile(content, 'utf8');
    await openFile.sync();
  } catch (cause) {
    writeFailures.push(cause);
  }
  try {
    await openFile.close();
  } catch (cause) {
    writeFailures.push(cause);
  }
  return writeFailures;
}

async function createOwnedFile(filePath: string, content: string): Promise<OwnedFile> {
  const openFile = await open(filePath, 'wx', 0o600);
  const ownedFile = { path: filePath, identity: identityFromStats(await openFile.stat()) };
  const writeFailures = await persistAndCloseFile(openFile, content);
  if (writeFailures.length > 0) {
    const cleanupFailures = await cleanupOwnedFiles([ownedFile]);
    throw transactionFailure(
      writeFailures.length === 1 ? writeFailures[0] : new AggregateError(writeFailures, 'Sensitive file write failed'),
      cleanupFailures,
    );
  }
  return ownedFile;
}

function outputLockPath(targetPath: string): string {
  return `${resolve(targetPath)}.supauth-output.lock`;
}

async function acquireOutputLocks(outputPlans: OutputPlan[]): Promise<OwnedFile[]> {
  const targetPaths = new Set(outputPlans.map(plan => resolve(plan.targetPath)));
  const lockPaths = [...targetPaths].map(outputLockPath).sort();
  if (lockPaths.some(lockPath => targetPaths.has(lockPath))) {
    throw new Error('Output paths conflict with transaction lock paths');
  }

  const acquiredLocks: OwnedFile[] = [];
  try {
    for (const lockPath of lockPaths) acquiredLocks.push(await createOwnedFile(lockPath, ''));
    return acquiredLocks;
  } catch (cause) {
    throw transactionFailure(cause, await cleanupOwnedFiles(acquiredLocks));
  }
}

async function stageOutputs(outputPlans: OutputPlan[]): Promise<OwnedFile[]> {
  const stagedFiles: OwnedFile[] = [];
  try {
    for (const plan of outputPlans) {
      stagedFiles.push(await createOwnedFile(transactionPath(plan.targetPath, 'tmp'), plan.content));
    }
    return stagedFiles;
  } catch (cause) {
    throw transactionFailure(cause, await cleanupOwnedFiles(stagedFiles));
  }
}

async function snapshotOutput(targetPath: string): Promise<OwnedFile | null> {
  const backupPath = transactionPath(targetPath, 'backup');
  try {
    await link(targetPath, backupPath);
  } catch (cause) {
    if (hasErrorCode(cause, 'ENOENT')) return null;
    throw cause;
  }
  return { path: backupPath, identity: identityFromStats(await lstat(backupPath)) };
}

async function snapshotOutputs(outputPlans: OutputPlan[]): Promise<Array<OwnedFile | null>> {
  const snapshots: Array<OwnedFile | null> = [];
  try {
    for (const plan of outputPlans) snapshots.push(await snapshotOutput(plan.targetPath));
    return snapshots;
  } catch (cause) {
    const createdSnapshots = snapshots.filter((snapshot): snapshot is OwnedFile => snapshot !== null);
    throw transactionFailure(cause, await cleanupOwnedFiles(createdSnapshots));
  }
}

function transactionItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Missing output transaction item at index ${index}`);
  return item;
}

function commitEvent(transaction: OutputTransaction, index: number): OutputCommitEvent {
  return {
    stagedPath: transactionItem(transaction.stagedFiles, index).path,
    targetPath: transactionItem(transaction.outputPlans, index).targetPath,
  };
}

async function invokeCommitHook(
  hook: ((event: OutputCommitEvent) => void | Promise<void>) | undefined,
  event: OutputCommitEvent,
): Promise<void> {
  if (hook) await hook(event);
}

async function restoreForeignCommitTarget(
  transaction: OutputTransaction,
  index: number,
  displacedIdentity: FileIdentity | null,
): Promise<void> {
  const plan = transactionItem(transaction.outputPlans, index);
  const stagedFile = transactionItem(transaction.stagedFiles, index);
  atomicPathOperations().exchange(stagedFile.path, plan.targetPath);
  const [restoredStage, restoredTarget] = await Promise.all([
    currentIdentity(stagedFile.path),
    currentIdentity(plan.targetPath),
  ]);
  if (!displacedIdentity || !restoredTarget || !sameIdentity(restoredTarget, displacedIdentity)
    || !restoredStage || !sameIdentity(restoredStage, stagedFile.identity)) {
    transaction.stagePathFiles[index] = restoredStage
      ? { path: stagedFile.path, identity: restoredStage }
      : null;
    throw new Error(`Could not restore the replaced output without losing an inode: ${plan.targetPath}`);
  }
  transaction.stagePathFiles[index] = stagedFile;
  transaction.committedCount = index;
}

async function rejectForeignExchange(
  transaction: OutputTransaction,
  index: number,
  displacedIdentity: FileIdentity | null,
): Promise<never> {
  const plan = transactionItem(transaction.outputPlans, index);
  const snapshot = transaction.snapshots[index];
  const failures: unknown[] = [];
  if (snapshot) transaction.preservedPaths.add(snapshot.path);
  try {
    await restoreForeignCommitTarget(transaction, index, displacedIdentity);
  } catch (cause) {
    failures.push(cause);
    transaction.preservedPaths.add(transactionItem(transaction.stagedFiles, index).path);
  }
  throw transactionFailure(
    new Error(`Output changed during atomic commit; recovery material was retained for ${plan.targetPath}`),
    failures,
  );
}

async function commitExistingOutput(transaction: OutputTransaction, index: number): Promise<void> {
  const plan = transactionItem(transaction.outputPlans, index);
  const stagedFile = transactionItem(transaction.stagedFiles, index);
  const snapshot = transaction.snapshots[index];
  if (!snapshot) throw new Error(`Missing snapshot for existing output: ${plan.targetPath}`);
  atomicPathOperations().exchange(stagedFile.path, plan.targetPath);
  transaction.stagePathFiles[index] = { path: stagedFile.path, identity: snapshot.identity };
  transaction.committedCount = index + 1;
  const readCommittedStageIdentity = transaction.hooks.readCommittedStageIdentity ?? currentIdentity;
  const displacedIdentity = await readCommittedStageIdentity(stagedFile.path);
  if (!displacedIdentity || !sameIdentity(displacedIdentity, snapshot.identity)) {
    await rejectForeignExchange(transaction, index, displacedIdentity);
  }
}

async function commitMissingOutput(transaction: OutputTransaction, index: number): Promise<void> {
  const stagedFile = transactionItem(transaction.stagedFiles, index);
  const targetPath = transactionItem(transaction.outputPlans, index).targetPath;
  await link(stagedFile.path, targetPath);
  transaction.stagePathFiles[index] = stagedFile;
}

async function commitOutput(transaction: OutputTransaction, index: number): Promise<void> {
  const event = commitEvent(transaction, index);
  await invokeCommitHook(transaction.hooks.beforeCommit, event);
  if (transactionItem(transaction.snapshots, index)) await commitExistingOutput(transaction, index);
  else await commitMissingOutput(transaction, index);
  transaction.committedCount = index + 1;
  await invokeCommitHook(transaction.hooks.afterCommit, event);
}

async function restoreForeignRollbackTarget(
  transaction: OutputTransaction,
  index: number,
  displacedIdentity: FileIdentity | null,
): Promise<void> {
  const plan = transactionItem(transaction.outputPlans, index);
  const snapshot = transaction.snapshots[index];
  if (!snapshot) throw new Error(`Missing rollback snapshot: ${plan.targetPath}`);
  atomicPathOperations().exchange(snapshot.path, plan.targetPath);
  const [restoredSnapshot, restoredTarget] = await Promise.all([
    currentIdentity(snapshot.path),
    currentIdentity(plan.targetPath),
  ]);
  if (!displacedIdentity || !restoredTarget || !sameIdentity(restoredTarget, displacedIdentity)
    || !restoredSnapshot || !sameIdentity(restoredSnapshot, snapshot.identity)) {
    throw new Error(`Could not restore the replaced output without losing an inode: ${plan.targetPath}`);
  }
}

async function rejectForeignRollback(
  transaction: OutputTransaction,
  index: number,
  displacedIdentity: FileIdentity | null,
): Promise<never> {
  const plan = transactionItem(transaction.outputPlans, index);
  const snapshot = transaction.snapshots[index];
  const failures: unknown[] = [];
  if (snapshot) transaction.preservedPaths.add(snapshot.path);
  try {
    await restoreForeignRollbackTarget(transaction, index, displacedIdentity);
  } catch (cause) {
    failures.push(cause);
    const stagePathFile = transaction.stagePathFiles[index];
    if (stagePathFile) transaction.preservedPaths.add(stagePathFile.path);
  }
  throw transactionFailure(
    new Error(`Refusing to roll back an output not owned by this transaction: ${plan.targetPath}`),
    failures,
  );
}

async function restoreExistingOutput(transaction: OutputTransaction, index: number): Promise<void> {
  const plan = transactionItem(transaction.outputPlans, index);
  const snapshot = transaction.snapshots[index];
  const stagedFile = transactionItem(transaction.stagedFiles, index);
  if (!snapshot) throw new Error(`Missing rollback snapshot: ${plan.targetPath}`);
  atomicPathOperations().exchange(snapshot.path, plan.targetPath);
  const displacedIdentity = await currentIdentity(snapshot.path);
  if (!displacedIdentity || !sameIdentity(displacedIdentity, stagedFile.identity)) {
    await rejectForeignRollback(transaction, index, displacedIdentity);
  }
  transaction.snapshots[index] = { path: snapshot.path, identity: stagedFile.identity };
}

async function restoreMissingOutput(transaction: OutputTransaction, index: number): Promise<void> {
  const targetPath = transactionItem(transaction.outputPlans, index).targetPath;
  const stagedFile = transactionItem(transaction.stagedFiles, index);
  const recoveryPath = transactionPath(targetPath, 'recovery');
  try {
    atomicPathOperations().noReplace(targetPath, recoveryPath);
  } catch (cause) {
    if (!await currentIdentity(targetPath)) return;
    throw cause;
  }
  const movedIdentity = await currentIdentity(recoveryPath);
  if (movedIdentity && sameIdentity(movedIdentity, stagedFile.identity)) {
    await removeOwnedFile({ path: recoveryPath, identity: movedIdentity });
    return;
  }
  const recoveryFailures = movedIdentity ? await retainMovedFile(recoveryPath, targetPath) : [];
  transaction.preservedPaths.add(recoveryPath);
  throw transactionFailure(
    new Error(`Refusing to remove an output not owned by this transaction: ${targetPath}`),
    recoveryFailures,
  );
}

async function restoreOutput(transaction: OutputTransaction, index: number): Promise<void> {
  if (transactionItem(transaction.snapshots, index)) await restoreExistingOutput(transaction, index);
  else await restoreMissingOutput(transaction, index);
}

async function restoreCommittedOutputs(transaction: OutputTransaction): Promise<RestorationOutcome> {
  const failures: unknown[] = [];
  for (let index = transaction.committedCount - 1; index >= 0; index -= 1) {
    try {
      await restoreOutput(transaction, index);
    } catch (cause) {
      const snapshot = transaction.snapshots[index];
      if (snapshot) transaction.preservedPaths.add(snapshot.path);
      const stagePathFile = transaction.stagePathFiles[index];
      if (!snapshot && stagePathFile) transaction.preservedPaths.add(stagePathFile.path);
      failures.push(cause);
    }
  }
  return { failures };
}

async function recoverOutputs(transaction: OutputTransaction): Promise<unknown[]> {
  const restoration = await restoreCommittedOutputs(transaction);
  const cleanupCandidates = [...transaction.stagePathFiles, ...transaction.snapshots]
    .filter((file): file is OwnedFile => file !== null && !transaction.preservedPaths.has(file.path));
  restoration.failures.push(...await cleanupOwnedFiles(uniqueOwnedFiles(cleanupCandidates)));
  return restoration.failures;
}

async function commitOutputs(transaction: OutputTransaction): Promise<void> {
  for (let index = 0; index < transaction.outputPlans.length; index += 1) {
    await commitOutput(transaction, index);
  }
}

async function runOutputTransaction(transaction: OutputTransaction): Promise<void> {
  transaction.snapshots = await snapshotOutputs(transaction.outputPlans);
  transaction.stagedFiles = await stageOutputs(transaction.outputPlans);
  transaction.stagePathFiles = transaction.stagedFiles.map(stagedFile => ({ ...stagedFile }));
  await commitOutputs(transaction);
}

function uniqueOwnedFiles(ownedFiles: Array<OwnedFile | null>): OwnedFile[] {
  const unique = new Map<string, OwnedFile>();
  for (const ownedFile of ownedFiles) {
    if (ownedFile) unique.set(ownedFile.path, ownedFile);
  }
  return [...unique.values()];
}

async function finalizeOutputTransaction(
  transaction: OutputTransaction,
  outputLocks: OwnedFile[],
): Promise<void> {
  const ownedFiles = uniqueOwnedFiles([...transaction.stagePathFiles, ...transaction.snapshots, ...outputLocks]);
  const cleanupFailures = await cleanupOwnedFiles(
    ownedFiles.filter(ownedFile => !transaction.preservedPaths.has(ownedFile.path)),
  );
  if (cleanupFailures.length > 0) {
    throw new AggregateError(cleanupFailures, 'Sensitive outputs were committed but cleanup failed');
  }
}

function outputTransaction(
  request: SensitiveOutputRequest,
  hooks: OutputTransactionHooks,
): OutputTransaction {
  const outputPlans: [OutputPlan, OutputPlan] = [
    { targetPath: resolve(request.manifestPath), content: request.manifestContent },
    { targetPath: resolve(request.reviewPath), content: request.reviewContent },
  ];
  if (outputPlans[0].targetPath === outputPlans[1].targetPath) {
    throw new Error('Manifest and CSV output paths must be different');
  }
  return {
    outputPlans,
    stagedFiles: [],
    stagePathFiles: [],
    snapshots: [],
    committedCount: 0,
    preservedPaths: new Set(),
    hooks,
  };
}

export async function writeSensitiveOutputs(
  request: SensitiveOutputRequest,
  hooks: OutputTransactionHooks = {},
): Promise<void> {
  const transaction = outputTransaction(request, hooks);
  const outputLocks = await acquireOutputLocks(transaction.outputPlans);
  try {
    await runOutputTransaction(transaction);
  } catch (cause) {
    const recoveryFailures = await recoverOutputs(transaction);
    recoveryFailures.push(...await cleanupOwnedFiles(outputLocks));
    throw transactionFailure(cause, recoveryFailures);
  }
  await finalizeOutputTransaction(transaction, outputLocks);
}
