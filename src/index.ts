/**
 * @elizaos/plugin-heartbeat
 * 
 * Gives ElizaOS agents a heartbeat — scheduled, recurring tasks that keep the agent
 * proactive instead of purely reactive.
 * 
 * Features:
 * - Configurable tick interval (default 30s)
 * - Per-task scheduling (minutes, hours, days)
 * - Active hours and active days filtering
 * - Global quiet hours
 * - Three task types: prompt (self-talk), action (trigger named action), callback (custom function)
 * - Auto-disable after N consecutive failures
 * - Runtime task management (add, remove, enable, disable)
 * - Context provider injects heartbeat state into agent awareness
 * 
 * Usage:
 * ```ts
 * import heartbeatPlugin from 'plugin-heartbeat';
 * 
 * const agent: ProjectAgent = {
 *   character,
 *   plugins: [heartbeatPlugin],
 * };
 * ```
 * 
 * Configure via character settings:
 * ```ts
 * settings: {
 *   heartbeat: {
 *     enabled: true,
 *     tickIntervalMs: 30000,
 *     maxConsecutiveErrors: 5,
 *     quietHours: { start: 23, end: 7 },
 *     tasks: [
 *       {
 *         id: 'check-disputes',
 *         name: 'Check dispute deadlines',
 *         description: 'Review all pending credit disputes and flag overdue items',
 *         intervalMs: 21600000, // 6 hours
 *         enabled: true,
 *         type: 'action',
 *         actionName: 'CHECK_DISPUTES',
 *       },
 *       {
 *         id: 'morning-briefing',
 *         name: 'Morning credit briefing',
 *         description: 'Summarize credit status and upcoming deadlines',
 *         intervalMs: 86400000, // 24 hours
 *         enabled: true,
 *         type: 'prompt',
 *         prompt: 'Review my credit status, pending disputes, and any deadlines coming up in the next 48 hours.',
 *         activeHours: { start: 8, end: 10 },
 *       },
 *     ],
 *   },
 * }
 * ```
 * 
 * Dynamic task management:
 * - "Schedule a task to check disputes every 6 hours" → ADD_HEARTBEAT_TASK
 * - "Show heartbeat tasks" → MANAGE_HEARTBEAT
 * - "Pause task check-disputes" → MANAGE_HEARTBEAT
 * - "Remove task check-disputes" → MANAGE_HEARTBEAT
 * 
 * Programmatic access:
 * ```ts
 * const heartbeat = runtime.getService('heartbeat') as HeartbeatService;
 * heartbeat.addTask({ ... });
 * heartbeat.registerCallback('my-fn', async (runtime, task) => { ... });
 * heartbeat.getTaskStates();
 * ```
 */

import type { Plugin } from '@elizaos/core';
import { HeartbeatService } from './services/heartbeatService.ts';
import { addTaskAction } from './actions/addTaskAction.ts';
import { manageTaskAction } from './actions/manageTaskAction.ts';
import { heartbeatProvider } from './providers/heartbeatProvider.ts';

export const heartbeatPlugin: Plugin = {
  name: 'heartbeat',
  description: 'Scheduled recurring tasks for proactive agent behavior — prompts, actions, callbacks on configurable intervals with error handling and quiet hours',
  actions: [addTaskAction, manageTaskAction],
  providers: [heartbeatProvider],
  services: [new HeartbeatService()],
};

export default heartbeatPlugin;

// Named exports
export { HeartbeatService } from './services/heartbeatService.ts';
export { addTaskAction } from './actions/addTaskAction.ts';
export { manageTaskAction } from './actions/manageTaskAction.ts';
export { heartbeatProvider } from './providers/heartbeatProvider.ts';
export * from './types.ts';
