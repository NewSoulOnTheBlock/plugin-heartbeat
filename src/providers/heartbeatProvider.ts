import { type IAgentRuntime, type Memory, type Provider, type State, logger } from '@elizaos/core';
import { HeartbeatService } from '../services/heartbeatService.ts';

/**
 * Heartbeat Context Provider
 * 
 * Injects current heartbeat state into the agent's context so it's aware
 * of scheduled tasks, what's due, what's overdue, and what failed.
 */
export const heartbeatProvider: Provider = {
  name: 'heartbeat-context',
  description: 'Provides awareness of scheduled heartbeat tasks, their status, and upcoming executions',

  get: async (runtime: IAgentRuntime, _message: Memory, _state?: State): Promise<string> => {
    const heartbeat = runtime.getService('heartbeat' as any) as HeartbeatService | undefined;
    if (!heartbeat) return '';

    const tasks = heartbeat.getTasks();
    const states = heartbeat.getTaskStates();

    if (tasks.length === 0) return '';

    const now = Date.now();
    const lines: string[] = ['[HEARTBEAT STATUS]'];

    for (const task of tasks) {
      const state = states.find((s) => s.taskId === task.id);
      if (!state) continue;

      const intervalLabel = task.intervalMs >= 86_400_000
        ? `${task.intervalMs / 86_400_000}d`
        : task.intervalMs >= 3_600_000
          ? `${task.intervalMs / 3_600_000}h`
          : `${task.intervalMs / 60_000}m`;

      let status = task.enabled ? 'active' : 'paused';
      if (state.lastResult === 'error') status = `error: ${state.lastError}`;

      let nextIn = 'now';
      if (state.lastRun) {
        const remaining = task.intervalMs - (now - state.lastRun);
        if (remaining > 0) {
          const mins = Math.round(remaining / 60_000);
          nextIn = mins < 60 ? `${mins}m` : `${Math.round(mins / 60)}h`;
        }
      }

      lines.push(`- ${task.id}: ${task.name} | every ${intervalLabel} | status: ${status} | next: ${nextIn} | runs: ${state.runCount}`);
    }

    return lines.join('\n');
  },
};
