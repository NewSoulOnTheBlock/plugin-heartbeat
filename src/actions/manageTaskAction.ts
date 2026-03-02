import {
  type Action,
  type IAgentRuntime,
  type Memory,
  type State,
  type HandlerCallback,
  logger,
} from '@elizaos/core';
import { HeartbeatService } from '../services/heartbeatService.ts';

export const manageTaskAction: Action = {
  name: 'MANAGE_HEARTBEAT',
  description: 'List, enable, disable, or remove heartbeat tasks. View task status, run counts, and error states.',
  similes: [
    'show heartbeat tasks',
    'list scheduled tasks',
    'pause a task',
    'stop a task',
    'remove a task',
    'heartbeat status',
    'what tasks are running',
    'disable task',
    'enable task',
  ],
  examples: [
    [
      {
        user: '{{user1}}',
        content: { text: 'Show me all heartbeat tasks' },
      },
      {
        user: '{{agentName}}',
        content: {
          text: 'Here are your active heartbeat tasks:\n\n1. **check-disputes** — Every 6h — Last run: 2h ago ✅\n2. **credit-reminder** — Every 24h — Last run: 18h ago ✅\n\n2 tasks active, 0 errors.',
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
      text.includes('list task') ||
      text.includes('show task') ||
      text.includes('pause task') ||
      text.includes('stop task') ||
      text.includes('remove task') ||
      text.includes('disable task') ||
      text.includes('enable task')
    );
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    _state: State | undefined,
    _options: Record<string, unknown>,
    callback?: HandlerCallback
  ): Promise<void> => {
    const heartbeat = runtime.getService('heartbeat' as any) as HeartbeatService | undefined;
    if (!heartbeat) {
      callback?.({ text: 'Heartbeat service not available.' });
      return;
    }

    const text = (message.content?.text || '').toLowerCase();

    // Remove task
    const removeMatch = text.match(/(?:remove|delete)\s+(?:task\s+)?(\S+)/i);
    if (removeMatch) {
      const taskId = removeMatch[1];
      const removed = heartbeat.removeTask(taskId);
      callback?.({ text: removed ? `Task ${taskId} removed.` : `Task ${taskId} not found.` });
      return;
    }

    // Disable task
    const disableMatch = text.match(/(?:disable|pause|stop)\s+(?:task\s+)?(\S+)/i);
    if (disableMatch) {
      const taskId = disableMatch[1];
      const ok = heartbeat.setTaskEnabled(taskId, false);
      callback?.({ text: ok ? `Task ${taskId} paused.` : `Task ${taskId} not found.` });
      return;
    }

    // Enable task
    const enableMatch = text.match(/(?:enable|resume|start)\s+(?:task\s+)?(\S+)/i);
    if (enableMatch) {
      const taskId = enableMatch[1];
      const ok = heartbeat.setTaskEnabled(taskId, true);
      callback?.({ text: ok ? `Task ${taskId} resumed.` : `Task ${taskId} not found.` });
      return;
    }

    // List all tasks (default)
    const tasks = heartbeat.getTasks();
    const states = heartbeat.getTaskStates();

    if (tasks.length === 0) {
      callback?.({ text: 'No heartbeat tasks registered. Use ADD_HEARTBEAT_TASK to create one.' });
      return;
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
      const errLabel = state?.consecutiveErrors ? ` (${state.consecutiveErrors} errors)` : '';

      return `${i + 1}. **${task.id}** — Every ${intervalLabel} — Last: ${lastRunLabel} ${status}${errLabel}\n   ${task.name}`;
    });

    const activeCount = tasks.filter((t) => t.enabled).length;
    const errorCount = states.filter((s) => s.lastResult === 'error').length;

    const response = `**Heartbeat Tasks:**\n\n${lines.join('\n\n')}\n\n${activeCount} active, ${errorCount} errors.`;
    callback?.({ text: response });
  },
};
