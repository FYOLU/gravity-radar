import type { AdapterSnapshot, ApplyResult, StageOperation } from './types';

export interface AdapterApplyContext {
  /** Directory created by the engine for the timestamped pre-change backup. */
  backupDir?: string;
}

export interface PluginAdapter {
  readonly kind: 'mock' | 'dsh';
  capabilities(): AdapterSnapshot['info']['capabilities'];
  snapshot(): Promise<AdapterSnapshot>;
  apply(operations: StageOperation[], context: AdapterApplyContext): Promise<ApplyResult>;
  /** Apply the inverse operations. The engine supplies a fresh backup directory. */
  rollback(previous: StageOperation[], context: AdapterApplyContext): Promise<ApplyResult>;
  close?(): Promise<void>;
}

export function cloneOps(ops: StageOperation[]): StageOperation[] {
  return ops.map((op) => ({
    pluginId: op.pluginId,
    ...(op.mode !== undefined ? { mode: op.mode } : {}),
    ...(op.tools !== undefined ? { tools: { ...op.tools } } : {}),
  }));
}
