import { type IAgentRuntime, type Memory, type Provider, type State, logger } from '@elizaos/core';
import { HeartbeatService } from '../services/heartbeatService.ts';

/**
 * Heartbeat Context Provider
 *
 * Integrates with bootstrap's provider system. When composeState() runs
 * before response generation, this provider injects heartbeat task status
 * into the agent's context — making the agent aware of its scheduled work.
 *
 * Bootstrap provider pattern:
 * - name: unique identifier
 * - description: what context this provides
 * - position: ordering priority (lower = earlier in context)
 * - get(): returns { data, values, text } or just a string
 */
export const heartbeatProvider: Provider = {
  name: 'HEARTBEAT_STATUS',
  description: 'Current status of all scheduled heartbeat tasks — what is running, due, overdue, or failed',
  // Position 200 = late in the context (non-critical, supplementary info)
  position: 200,

  get: async (runtime: IAgentRuntime, message: Memory, _state?: State): Promise<string> => {
    const heartbeat = runtime.getService('heartbeat' as any) as HeartbeatService | undefined;
    if (!heartbeat) return '';

    const tasks = heartbeat.getTasks();
    const states = heartbeat.getTaskStates();

    if (tasks.length === 0) return '';

    const now = Date.now();
    const lines: string[] = [];
    let dueSoon = 0;
    let overdue = 0;
    let errored = 0;

    for (const task of tasks) {
      if (!task.enabled) continue;

      const state = states.find((s) => s.taskId === task.id);
      if (!state) continue;

      const intervalLabel = task.intervalMs >= 86_400_000
        ? `${task.intervalMs / 86_400_000}d`
        : task.intervalMs >= 3_600_000
          ? `${task.intervalMs / 3_600_000}h`
          : `${task.intervalMs / 60_000}m`;

      let status = 'active';
      let nextIn = 'now';

      if (state.lastResult === 'error') {
        status = `error: ${state.lastError}`;
        errored++;
      }

      if (state.lastRun) {
        const remaining = task.intervalMs - (now - state.lastRun);
        if (remaining > 0) {
          const mins = Math.round(remaining / 60_000);
          nextIn = mins < 60 ? `${mins}m` : `${Math.round(mins / 60)}h`;
          if (remaining < task.intervalMs * 0.1) dueSoon++;
        } else {
          nextIn = 'overdue';
          overdue++;
        }
      }

      lines.push(
        `- ${task.id}: ${task.name} | every ${intervalLabel} | ${status} | next: ${nextIn} | runs: ${state.runCount}`
      );
    }

    if (lines.length === 0) return '';

    const summary = [
      `[HEARTBEAT STATUS: ${lines.length} tasks`,
      overdue > 0 ? `, ${overdue} overdue` : '',
      errored > 0 ? `, ${errored} errored` : '',
      dueSoon > 0 ? `, ${dueSoon} due soon` : '',
      ']',
    ].join('');

    return `${summary}\n${lines.join('\n')}`;
  },
};
