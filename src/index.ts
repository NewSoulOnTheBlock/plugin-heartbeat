/**
 * @elizaos/plugin-heartbeat
 *
 * Gives ElizaOS agents a heartbeat — scheduled, recurring tasks that keep the
 * agent proactive. Fully integrated with the bootstrap plugin architecture.
 *
 * ## Bootstrap Integration
 *
 * This plugin uses the same patterns as @elizaos/plugin-bootstrap:
 *
 * - **Events:** Prompt tasks emit MESSAGE_RECEIVED events, processed by bootstrap's
 *   messageReceivedHandler — the agent "talks to itself" on schedule.
 *
 * - **Actions:** ADD_HEARTBEAT_TASK and MANAGE_HEARTBEAT follow the standard
 *   validate → handler → callback pattern. The handler calls callback() to send
 *   responses, matching bootstrap's callback mechanism.
 *
 * - **TaskService:** 'task' type heartbeat tasks register as TaskService workers
 *   via runtime.registerTaskWorker() + runtime.createTask(), using bootstrap's
 *   built-in repeating task infrastructure.
 *
 * - **Providers:** HEARTBEAT_STATUS provider injects task status into composeState(),
 *   so the agent is aware of scheduled work during response generation.
 *
 * - **Memory:** All heartbeat interactions (prompts, responses, action results) are
 *   stored via runtime.createMemory() in the 'messages' table, just like regular
 *   conversation messages.
 *
 * ## Task Types
 *
 * | Type       | Mechanism                              | Use When                        |
 * |------------|----------------------------------------|---------------------------------|
 * | `prompt`   | Emits MESSAGE_RECEIVED → bootstrap     | Agent should reason about a topic |
 * | `action`   | Calls action.handler() with callback   | Trigger a specific capability    |
 * | `callback` | Executes registered function           | Custom logic (API calls, etc.)  |
 * | `task`     | Registers with TaskService             | Managed scheduling via bootstrap |
 *
 * ## Setup
 *
 * ```ts
 * import heartbeatPlugin from 'plugin-heartbeat';
 * import bootstrapPlugin from '@elizaos/plugin-bootstrap';
 *
 * const agent: ProjectAgent = {
 *   character: {
 *     ...character,
 *     plugins: ['@elizaos/plugin-bootstrap'],
 *     settings: {
 *       heartbeat: {
 *         enabled: true,
 *         tickIntervalMs: 30000,
 *         maxConsecutiveErrors: 5,
 *         quietHours: { start: 23, end: 7 },
 *         tasks: [
 *           {
 *             id: 'check-disputes',
 *             name: 'Check dispute deadlines',
 *             description: 'Review pending credit disputes and flag overdue items',
 *             intervalMs: 21600000,
 *             enabled: true,
 *             type: 'action',         // Triggers action directly
 *             actionName: 'CHECK_DISPUTES',
 *           },
 *           {
 *             id: 'morning-briefing',
 *             name: 'Morning briefing',
 *             description: 'Summarize status and upcoming deadlines',
 *             intervalMs: 86400000,
 *             enabled: true,
 *             type: 'prompt',         // Agent processes via bootstrap handler
 *             prompt: 'Review my credit status and upcoming deadlines.',
 *             activeHours: { start: 8, end: 10 },
 *           },
 *           {
 *             id: 'data-sync',
 *             name: 'Sync external data',
 *             description: 'Pull latest data from external API',
 *             intervalMs: 1800000,
 *             enabled: true,
 *             type: 'task',           // Managed by TaskService
 *             prompt: 'Sync the latest external data',
 *           },
 *         ],
 *       },
 *     },
 *   },
 *   plugins: [heartbeatPlugin],
 * };
 * ```
 *
 * ## Dynamic Management
 *
 * Via conversation (processed by bootstrap's messageReceivedHandler):
 * ```
 * User: "Schedule a task to check disputes every 6 hours"
 * Agent: → ADD_HEARTBEAT_TASK → callback({ text: "Task added..." })
 *
 * User: "Show heartbeat tasks"
 * Agent: → MANAGE_HEARTBEAT → callback({ text: "1. ✅ check-disputes..." })
 *
 * User: "Pause task check-disputes"
 * Agent: → MANAGE_HEARTBEAT → callback({ text: "Task paused." })
 * ```
 *
 * ## Programmatic
 *
 * ```ts
 * const heartbeat = runtime.getService('heartbeat') as HeartbeatService;
 *
 * heartbeat.addTask({
 *   id: 'custom-check',
 *   name: 'Custom API check',
 *   description: 'Poll external API',
 *   intervalMs: 300000,
 *   enabled: true,
 *   type: 'callback',
 *   callbackKey: 'poll-api',
 * });
 *
 * heartbeat.registerCallback('poll-api', async (runtime, task) => {
 *   const data = await fetch('https://api.example.com/status');
 *   // Process data...
 * });
 * ```
 */

import type { Plugin } from '@elizaos/core';
import { HeartbeatService } from './services/heartbeatService.ts';
import { addTaskAction } from './actions/addTaskAction.ts';
import { manageTaskAction } from './actions/manageTaskAction.ts';
import { heartbeatProvider } from './providers/heartbeatProvider.ts';

export const heartbeatPlugin: Plugin = {
  name: 'heartbeat',
  description: 'Scheduled recurring tasks for proactive agent behavior — integrates with bootstrap events, actions, TaskService, and providers',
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
