import {
  type Action,
  type IAgentRuntime,
  type Memory,
  type State,
  type HandlerCallback,
  logger,
} from '@elizaos/core';
import { HeartbeatService } from '../services/heartbeatService.ts';

/**
 * MANAGE_HEARTBEAT — List, enable, disable, or remove heartbeat tasks.
 *
 * Bootstrap-integrated action with proper validate/handler/callback pattern.
 */
export const manageTaskAction: Action = {
  name: 'MANAGE_HEARTBEAT',
  similes: [
    'LIST_HEARTBEAT',
    'HEARTBEAT_STATUS',
    'PAUSE_TASK',
    'STOP_TASK',
    'REMOVE_TASK',
    'RESUME_TASK',
  ],
  description: 'List, enable, disable, or remove heartbeat tasks. View task status, run counts, and error states.',
  examples: [
    [
      {
        user: '{{user1}}',
        content: { text: 'Show me all heartbeat tasks' },
      },
      {
        user: '{{agentName}}',
        content: {
          text: '**Heartbeat Tasks:**\n\n1. ✅ **check-disputes** — Every 6h — Last: 2h ago — Runs: 4\n2. ✅ **morning-briefing** — Every 24h — Last: 18h ago — Runs: 1\n\n2 active, 0 errors.',
          action: 'MANAGE_HEARTBEAT',
        },
      },
    ],
    [
      {
        user: '{{user1}}',
        content: { text: 'Pause the check-disputes heartbeat task' },
      },
      {
        user: '{{agentName}}',
        content: {
          text: 'Task `check-disputes` paused. Use "resume task check-disputes" to re-enable.',
          action: 'MANAGE_HEARTBEAT',
        },
      },
    ],
  ],

  validate: async (_runtime: IAgentRuntime, message: Memory): Promise<boolean> => {
    const text = (message.content?.text || '').toLowerCase();
    return (
      text.includes('heartbeat') ||
      text.includes('scheduled task') ||
      (text.includes('list') && text.includes('task')) ||
      (text.includes('show') && text.includes('task')) ||
      (text.includes('pause') && text.includes('task')) ||
      (text.includes('stop') && text.includes('task')) ||
      (text.includes('remove') && text.includes('task')) ||
      (text.includes('disable') && text.includes('task')) ||
      (text.includes('enable') && text.includes('task')) ||
      (text.includes('resume') && text.includes('task'))
    );
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State | undefined,
    _options: Record<string, unknown>,
    callback?: HandlerCallback
  ): Promise<boolean> => {
    const heartbeat = runtime.getService('heartbeat' as any) as HeartbeatService | undefined;
    if (!heartbeat) {
      await callback?.({
        text: 'Heartbeat service not available.',
        actions: ['MANAGE_HEARTBEAT'],
        thought: 'HeartbeatService not found',
      });
      return false;
    }

    const text = (message.content?.text || '').toLowerCase();

    // Remove task
    const removeMatch = text.match(/(?:remove|delete)\s+(?:task\s+)?[`"']?(\S+)[`"']?/i);
    if (removeMatch) {
      const taskId = removeMatch[1];
      const removed = heartbeat.removeTask(taskId);
      await callback?.({
        text: removed ? `Task \`${taskId}\` removed.` : `Task \`${taskId}\` not found.`,
        actions: ['MANAGE_HEARTBEAT'],
        thought: removed ? `Removed task ${taskId}` : `Task ${taskId} not found`,
      });
      return true;
    }

    // Disable task
    const disableMatch = text.match(/(?:disable|pause|stop)\s+(?:task\s+)?[`"']?(\S+)[`"']?/i);
    if (disableMatch) {
      const taskId = disableMatch[1];
      const ok = heartbeat.setTaskEnabled(taskId, false);
      await callback?.({
        text: ok ? `Task \`${taskId}\` paused.` : `Task \`${taskId}\` not found.`,
        actions: ['MANAGE_HEARTBEAT'],
        thought: ok ? `Paused task ${taskId}` : `Task ${taskId} not found`,
      });
      return true;
    }

    // Enable task
    const enableMatch = text.match(/(?:enable|resume|start)\s+(?:task\s+)?[`"']?(\S+)[`"']?/i);
    if (enableMatch) {
      const taskId = enableMatch[1];
      const ok = heartbeat.setTaskEnabled(taskId, true);
      await callback?.({
        text: ok ? `Task \`${taskId}\` resumed.` : `Task \`${taskId}\` not found.`,
        actions: ['MANAGE_HEARTBEAT'],
        thought: ok ? `Resumed task ${taskId}` : `Task ${taskId} not found`,
      });
      return true;
    }

    // Default: List all tasks
    const tasks = heartbeat.getTasks();
    const states = heartbeat.getTaskStates();

    if (tasks.length === 0) {
      await callback?.({
        text: 'No heartbeat tasks registered. Use ADD_HEARTBEAT_TASK to create one.',
        actions: ['MANAGE_HEARTBEAT'],
        thought: 'No tasks registered',
      });
      return true;
    }

    const now = Date.now();
    const lines = tasks.map((task, i) => {
      const state = states.find((s) => s.taskId === task.id);
      const intervalLabel = task.intervalMs >= 86_400_000
        ? `${task.intervalMs / 86_400_000}d`
        : task.intervalMs >= 3_600_000
          ? `${task.intervalMs / 3_600_000}h`
          : `${task.intervalMs / 60_000}m`;

      let lastRunLabel = 'never';
      if (state?.lastRun) {
        const ago = Math.round((now - state.lastRun) / 60_000);
        lastRunLabel = ago < 60 ? `${ago}m ago` : `${Math.round(ago / 60)}h ago`;
      }

      const status = !task.enabled ? '⏸️' : state?.lastResult === 'error' ? '❌' : '✅';
      const errNote = state?.consecutiveErrors ? ` (${state.consecutiveErrors} errors)` : '';

      return `${i + 1}. ${status} **${task.id}** — Every ${intervalLabel} — Last: ${lastRunLabel} — Runs: ${state?.runCount ?? 0}${errNote}\n   _${task.name}_`;
    });

    const activeCount = tasks.filter((t) => t.enabled).length;
    const errorCount = states.filter((s) => s.lastResult === 'error').length;

    await callback?.({
      text: `**Heartbeat Tasks:**\n\n${lines.join('\n\n')}\n\n${activeCount} active, ${errorCount} errors.`,
      actions: ['MANAGE_HEARTBEAT'],
      thought: `Listed ${tasks.length} tasks: ${activeCount} active, ${errorCount} errors`,
    });
    return true;
  },
};
