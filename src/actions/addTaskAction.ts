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

/**
 * ADD_HEARTBEAT_TASK — Schedule a recurring heartbeat task via natural language.
 *
 * Integrates with bootstrap's action pattern:
 * - validate() determines if this action should fire
 * - handler() processes the request and calls callback() to respond
 * - Examples follow ElizaOS ActionExample format
 */
export const addTaskAction: Action = {
  name: 'ADD_HEARTBEAT_TASK',
  similes: [
    'SCHEDULE_TASK',
    'CREATE_RECURRING',
    'SET_TIMER',
    'ADD_CRON',
    'AUTOMATE_TASK',
  ],
  description: 'Add a new scheduled heartbeat task. The agent can schedule recurring work — prompts to itself, action triggers, or callbacks — at specified intervals.',
  examples: [
    [
      {
        user: '{{user1}}',
        content: { text: 'Schedule a task to check my credit disputes every 6 hours' },
      },
      {
        user: '{{agentName}}',
        content: {
          text: 'Done. Heartbeat task created — CHECK_DISPUTES will run every 6 hours. I\'ll track deadlines and alert you to overdue responses.',
          action: 'ADD_HEARTBEAT_TASK',
        },
      },
    ],
    [
      {
        user: '{{user1}}',
        content: { text: 'Remind me every morning at 9 AM to review my portfolio' },
      },
      {
        user: '{{agentName}}',
        content: {
          text: 'Scheduled. Every day between 9-10 AM, I\'ll prompt myself to review your portfolio and flag changes.',
          action: 'ADD_HEARTBEAT_TASK',
        },
      },
    ],
    [
      {
        user: '{{user1}}',
        content: { text: 'Set up a recurring check every 30 minutes for new signals' },
      },
      {
        user: '{{agentName}}',
        content: {
          text: 'Heartbeat task added — scanning for new signals every 30 minutes.',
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
      (text.includes('every') && (text.includes('hour') || text.includes('minute') || text.includes('day'))) ||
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
    _state: State | undefined,
    _options: Record<string, unknown>,
    callback?: HandlerCallback
  ): Promise<boolean> => {
    const heartbeat = runtime.getService('heartbeat' as any) as HeartbeatService | undefined;
    if (!heartbeat) {
      await callback?.({
        text: 'Heartbeat service not available. Ensure plugin-heartbeat is loaded.',
        actions: ['ADD_HEARTBEAT_TASK'],
        thought: 'HeartbeatService not found in runtime',
      });
      return false;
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

    // Detect if this should trigger an existing action
    let taskType: HeartbeatTask['type'] = 'prompt';
    let actionName: string | undefined;

    // Check if text references a known action
    const actions = runtime.actions || [];
    for (const action of actions) {
      if (text.toUpperCase().includes(action.name)) {
        taskType = 'action';
        actionName = action.name;
        break;
      }
    }

    const taskId = `hb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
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
      type: taskType,
      prompt: taskType === 'prompt' ? text : undefined,
      actionName,
      activeHours,
    };

    heartbeat.addTask(task);

    // Respond using bootstrap callback pattern
    await callback?.({
      text: `Heartbeat task added:\n` +
        `• **ID:** \`${taskId}\`\n` +
        `• **Interval:** Every ${intervalLabel}\n` +
        `• **Type:** ${taskType}${actionName ? ` → ${actionName}` : ''}\n` +
        `${activeHours ? `• **Active:** ${activeHours.start}:00–${activeHours.end}:00\n` : ''}` +
        `\nUse MANAGE_HEARTBEAT to view, pause, or remove tasks.`,
      actions: ['ADD_HEARTBEAT_TASK'],
      thought: `Created heartbeat task ${taskId}: ${taskType} every ${intervalLabel}`,
    });

    logger.info(`[heartbeat] Task added via action: ${taskId} (${taskType}, ${intervalLabel})`);
    return true;
  },
};
