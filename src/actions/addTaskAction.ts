import {
  type Action,
  type IAgentRuntime,
  type Memory,
  type State,
  type HandlerCallback,
  logger,
} from '@elizaos/core';
import { HeartbeatService } from '../services/heartbeatService.ts';
import type { HeartbeatTask } from '../types.ts';

export const addTaskAction: Action = {
  name: 'ADD_HEARTBEAT_TASK',
  description: 'Add a new scheduled heartbeat task. The agent can schedule recurring work — prompts to itself, action triggers, or callbacks — at specified intervals.',
  similes: [
    'schedule a task',
    'add a recurring job',
    'set up a heartbeat task',
    'create a cron job',
    'schedule recurring work',
    'add periodic check',
    'set a timer',
    'automate a task',
  ],
  examples: [
    [
      {
        user: '{{user1}}',
        content: { text: 'Schedule a task to check my credit disputes every 6 hours' },
      },
      {
        user: '{{agentName}}',
        content: {
          text: 'Done. I\'ve added a heartbeat task that runs CHECK_DISPUTES every 6 hours. I\'ll track deadlines and alert you to any overdue responses.',
          action: 'ADD_HEARTBEAT_TASK',
        },
      },
    ],
    [
      {
        user: '{{user1}}',
        content: { text: 'Remind me every morning at 9 AM to review my credit score' },
      },
      {
        user: '{{agentName}}',
        content: {
          text: 'Scheduled. Every day between 9-10 AM, I\'ll prompt you to review your credit score and flag any changes.',
          action: 'ADD_HEARTBEAT_TASK',
        },
      },
    ],
  ],

  validate: async (_runtime: IAgentRuntime, message: Memory): Promise<boolean> => {
    const text = (message.content?.text || '').toLowerCase();
    return (
      text.includes('schedule') ||
      text.includes('recurring') ||
      text.includes('every') ||
      text.includes('periodic') ||
      text.includes('heartbeat') ||
      text.includes('cron') ||
      text.includes('automate') ||
      text.includes('remind me every')
    );
  },

  handler: async (
    runtime: IAgentRuntime,
    message: Memory,
    state: State | undefined,
    _options: Record<string, unknown>,
    callback?: HandlerCallback
  ): Promise<void> => {
    const heartbeat = runtime.getService('heartbeat' as any) as HeartbeatService | undefined;
    if (!heartbeat) {
      callback?.({ text: 'Heartbeat service not available. Plugin may not be initialized.' });
      return;
    }

    const text = message.content?.text || '';

    // Parse interval from natural language
    let intervalMs = 3_600_000; // default 1 hour
    const hourMatch = text.match(/every\s+(\d+)\s*h(?:our)?s?/i);
    const minMatch = text.match(/every\s+(\d+)\s*m(?:in(?:ute)?)?s?/i);
    const dayMatch = text.match(/every\s+(\d+)\s*d(?:ay)?s?/i);
    
    if (hourMatch) intervalMs = parseInt(hourMatch[1]) * 3_600_000;
    else if (minMatch) intervalMs = parseInt(minMatch[1]) * 60_000;
    else if (dayMatch) intervalMs = parseInt(dayMatch[1]) * 86_400_000;
    else if (text.includes('daily') || text.includes('every day')) intervalMs = 86_400_000;
    else if (text.includes('hourly') || text.includes('every hour')) intervalMs = 3_600_000;

    // Parse active hours
    let activeHours: { start: number; end: number } | undefined;
    const atMatch = text.match(/at\s+(\d{1,2})\s*(am|pm)/i);
    if (atMatch) {
      let hour = parseInt(atMatch[1]);
      if (atMatch[2].toLowerCase() === 'pm' && hour < 12) hour += 12;
      if (atMatch[2].toLowerCase() === 'am' && hour === 12) hour = 0;
      activeHours = { start: hour, end: hour + 1 };
    }

    const taskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const intervalLabel = intervalMs >= 86_400_000
      ? `${intervalMs / 86_400_000}d`
      : intervalMs >= 3_600_000
        ? `${intervalMs / 3_600_000}h`
        : `${intervalMs / 60_000}m`;

    const task: HeartbeatTask = {
      id: taskId,
      name: text.slice(0, 80),
      description: text,
      intervalMs,
      enabled: true,
      type: 'prompt',
      prompt: text,
      activeHours,
    };

    heartbeat.addTask(task);

    const response = `Heartbeat task added:\n- **ID:** ${taskId}\n- **Interval:** Every ${intervalLabel}\n- **Type:** Self-prompt${activeHours ? `\n- **Active:** ${activeHours.start}:00 - ${activeHours.end}:00` : ''}\n\nI'll execute this on schedule. Use MANAGE_HEARTBEAT to view, pause, or remove tasks.`;

    callback?.({ text: response });
    logger.info(`[heartbeat] Task added via action: ${taskId}`);
  },
};
