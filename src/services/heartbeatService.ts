import {
  logger,
  type IAgentRuntime,
  type Memory,
  type HandlerCallback,
  Service,
  ServiceType,
  EventType,
  ModelType,
} from '@elizaos/core';
import { v4 as uuid } from 'uuid';
import type {
  HeartbeatConfig,
  HeartbeatTask,
  HeartbeatTaskState,
} from '../types.ts';
import { DEFAULT_CONFIG } from '../types.ts';

type TaskCallback = (runtime: IAgentRuntime, task: HeartbeatTask) => Promise<void>;

/**
 * HeartbeatService — Integrates with ElizaOS bootstrap plugin architecture.
 *
 * Uses the same patterns as bootstrap:
 * - Emits MESSAGE_RECEIVED events for prompt tasks (processed by messageReceivedHandler)
 * - Calls action handlers directly using runtime.processActions()
 * - Registers TaskService workers for 'task' type tasks
 * - Uses the callback mechanism for delivering results
 * - Provides context via the heartbeat provider
 *
 * Architecture:
 *   HeartbeatService (setInterval tick)
 *     ├── type='prompt'   → runtime.emitEvent(MESSAGE_RECEIVED) → bootstrap handler
 *     ├── type='action'   → runtime.processActions() with callback
 *     ├── type='callback' → registered function
 *     └── type='task'     → runtime.registerTaskWorker + runtime.createTask
 */
export class HeartbeatService extends Service {
  static serviceType: ServiceType = 'heartbeat' as ServiceType;

  private config: HeartbeatConfig;
  private taskStates: Map<string, HeartbeatTaskState> = new Map();
  private callbacks: Map<string, TaskCallback> = new Map();
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private runtime: IAgentRuntime | null = null;

  /** Room ID used for heartbeat messages (virtual room) */
  private heartbeatRoomId: string = 'heartbeat-room-00000000';

  constructor() {
    super();
    this.config = { ...DEFAULT_CONFIG };
  }

  static get serviceType(): ServiceType {
    return 'heartbeat' as ServiceType;
  }

  get serviceType(): ServiceType {
    return 'heartbeat' as ServiceType;
  }

  async initialize(runtime: IAgentRuntime): Promise<void> {
    this.runtime = runtime;

    // Load config from character settings
    const settings = runtime.getSetting('heartbeat') as HeartbeatConfig | undefined;
    if (settings) {
      this.config = { ...DEFAULT_CONFIG, ...settings };
    }

    // Initialize state for each task
    for (const task of this.config.tasks) {
      this.taskStates.set(task.id, {
        taskId: task.id,
        lastRun: null,
        lastResult: null,
        runCount: 0,
        consecutiveErrors: 0,
      });
    }

    // Register TaskService workers for 'task' type tasks
    await this.registerTaskWorkers();

    logger.info(
      `[heartbeat] Initialized: ${this.config.tasks.length} tasks, ` +
      `tick=${this.config.tickIntervalMs}ms, ` +
      `quiet=${this.config.quietHours ? `${this.config.quietHours.start}-${this.config.quietHours.end}` : 'none'}`
    );

    if (this.config.enabled) {
      this.start();
    }
  }

  // ─── Lifecycle ─────────────────────────────────────────────

  start(): void {
    if (this.tickInterval) return;

    this.tickInterval = setInterval(() => {
      this.tick().catch((err) => {
        logger.error(`[heartbeat] Tick error: ${err}`);
      });
    }, this.config.tickIntervalMs);

    logger.info('[heartbeat] Started tick loop');
  }

  stop(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
      logger.info('[heartbeat] Stopped');
    }
  }

  // ─── Task Management ──────────────────────────────────────

  registerCallback(key: string, fn: TaskCallback): void {
    this.callbacks.set(key, fn);
    logger.info(`[heartbeat] Registered callback: ${key}`);
  }

  addTask(task: HeartbeatTask): void {
    this.config.tasks = this.config.tasks.filter((t) => t.id !== task.id);
    this.config.tasks.push(task);
    this.taskStates.set(task.id, {
      taskId: task.id,
      lastRun: null,
      lastResult: null,
      runCount: 0,
      consecutiveErrors: 0,
    });

    // If it's a TaskService task, register the worker
    if (task.type === 'task' && this.runtime) {
      this.registerSingleTaskWorker(task);
    }

    logger.info(`[heartbeat] Added task: ${task.id} (${task.name})`);
  }

  removeTask(taskId: string): boolean {
    const before = this.config.tasks.length;
    this.config.tasks = this.config.tasks.filter((t) => t.id !== taskId);
    this.taskStates.delete(taskId);
    return this.config.tasks.length < before;
  }

  setTaskEnabled(taskId: string, enabled: boolean): boolean {
    const task = this.config.tasks.find((t) => t.id === taskId);
    if (!task) return false;
    task.enabled = enabled;
    if (enabled) {
      const state = this.taskStates.get(taskId);
      if (state) state.consecutiveErrors = 0;
    }
    logger.info(`[heartbeat] Task ${taskId} ${enabled ? 'enabled' : 'disabled'}`);
    return true;
  }

  getTaskStates(): HeartbeatTaskState[] {
    return Array.from(this.taskStates.values());
  }

  getTaskState(taskId: string): HeartbeatTaskState | undefined {
    return this.taskStates.get(taskId);
  }

  getTasks(): HeartbeatTask[] {
    return [...this.config.tasks];
  }

  // ─── Tick Loop ─────────────────────────────────────────────

  private async tick(): Promise<void> {
    if (!this.config.enabled || !this.runtime) return;

    const now = Date.now();
    const currentHour = new Date().getHours();
    const currentDay = new Date().getDay();

    // Global quiet hours
    if (this.config.quietHours) {
      const { start, end } = this.config.quietHours;
      if (start <= end) {
        if (currentHour >= start && currentHour < end) return;
      } else {
        if (currentHour >= start || currentHour < end) return;
      }
    }

    for (const task of this.config.tasks) {
      if (!task.enabled) continue;

      const state = this.taskStates.get(task.id);
      if (!state) continue;

      // Auto-disabled
      if (state.consecutiveErrors >= this.config.maxConsecutiveErrors) {
        if (task.enabled) {
          task.enabled = false;
          logger.warn(`[heartbeat] Auto-disabled ${task.id} after ${state.consecutiveErrors} errors`);
        }
        continue;
      }

      // Active hours
      if (task.activeHours) {
        const { start, end } = task.activeHours;
        if (start <= end) {
          if (currentHour < start || currentHour >= end) continue;
        } else {
          if (currentHour < start && currentHour >= end) continue;
        }
      }

      // Active days
      if (task.activeDays && !task.activeDays.includes(currentDay)) continue;

      // Interval check
      if (state.lastRun && (now - state.lastRun) < task.intervalMs) continue;

      // 'task' type tasks are handled by TaskService, skip in tick
      if (task.type === 'task') continue;

      // Execute
      await this.executeTask(task, state);
    }
  }

  // ─── Task Execution ────────────────────────────────────────

  private async executeTask(task: HeartbeatTask, state: HeartbeatTaskState): Promise<void> {
    const runtime = this.runtime!;
    state.lastRun = Date.now();

    try {
      switch (task.type) {
        case 'prompt':
          await this.executePromptTask(task);
          break;
        case 'action':
          await this.executeActionTask(task);
          break;
        case 'callback':
          await this.executeCallbackTask(task);
          break;
        default:
          throw new Error(`Unknown task type: ${task.type}`);
      }

      state.lastResult = 'success';
      state.consecutiveErrors = 0;
      state.runCount++;
      logger.info(`[heartbeat] ✅ ${task.id} completed (run #${state.runCount})`);
    } catch (err) {
      state.lastResult = 'error';
      state.lastError = err instanceof Error ? err.message : String(err);
      state.consecutiveErrors++;
      state.runCount++;
      logger.error(
        `[heartbeat] ❌ ${task.id} failed (${state.consecutiveErrors}/${this.config.maxConsecutiveErrors}): ${state.lastError}`
      );
    }
  }

  /**
   * Prompt task — Emits MESSAGE_RECEIVED event so bootstrap's messageReceivedHandler
   * processes it exactly like a real incoming message. The agent "talks to itself."
   */
  private async executePromptTask(task: HeartbeatTask): Promise<void> {
    const runtime = this.runtime!;
    if (!task.prompt) throw new Error('Prompt task missing prompt text');

    const messageId = uuid();
    const message: Memory = {
      id: messageId,
      entityId: runtime.agentId,
      agentId: runtime.agentId,
      roomId: this.heartbeatRoomId,
      content: {
        text: task.prompt,
        source: 'heartbeat',
        metadata: {
          heartbeatTaskId: task.id,
          heartbeatTaskName: task.name,
        },
      },
      createdAt: Date.now(),
    };

    logger.info(`[heartbeat] Emitting MESSAGE_RECEIVED for prompt task: ${task.id}`);

    // Emit through bootstrap's event system — processed by messageReceivedHandler
    await runtime.emitEvent(EventType.MESSAGE_RECEIVED, {
      runtime,
      message,
      callback: async (response: any) => {
        logger.info(`[heartbeat] Prompt response for ${task.id}: ${response?.text?.slice(0, 100)}...`);
        // Store the response in memory
        if (response?.text) {
          await runtime.createMemory(
            {
              id: uuid(),
              entityId: runtime.agentId,
              agentId: runtime.agentId,
              roomId: this.heartbeatRoomId,
              content: {
                text: response.text,
                source: 'heartbeat-response',
                actions: response.actions,
                thought: response.thought,
                metadata: {
                  heartbeatTaskId: task.id,
                },
              },
              createdAt: Date.now(),
            },
            'messages'
          );
        }
      },
    });
  }

  /**
   * Action task — Finds the named action in runtime and calls its handler
   * with proper callback mechanism (same pattern as bootstrap processActions).
   */
  private async executeActionTask(task: HeartbeatTask): Promise<void> {
    const runtime = this.runtime!;
    if (!task.actionName) throw new Error('Action task missing actionName');

    const action = runtime.actions?.find((a) => a.name === task.actionName);
    if (!action) throw new Error(`Action not found: ${task.actionName}`);

    // Validate the action
    const isValid = await action.validate(runtime, {
      id: uuid(),
      entityId: runtime.agentId,
      agentId: runtime.agentId,
      roomId: this.heartbeatRoomId,
      content: { text: task.description },
      createdAt: Date.now(),
    } as Memory);

    if (!isValid) {
      logger.info(`[heartbeat] Action ${task.actionName} validation failed, skipping`);
      const state = this.taskStates.get(task.id);
      if (state) state.lastResult = 'skipped';
      return;
    }

    logger.info(`[heartbeat] Executing action: ${task.actionName}`);

    // Create the message context
    const message: Memory = {
      id: uuid(),
      entityId: runtime.agentId,
      agentId: runtime.agentId,
      roomId: this.heartbeatRoomId,
      content: {
        text: task.description,
        source: 'heartbeat',
        metadata: {
          heartbeatTaskId: task.id,
        },
      },
      createdAt: Date.now(),
    };

    // Compose state (same as bootstrap does)
    const state = await runtime.composeState(message);

    // Call the action handler with a callback (bootstrap callback pattern)
    const responses: Memory[] = [];
    const callback: HandlerCallback = async (response: any) => {
      logger.info(`[heartbeat] Action ${task.actionName} response: ${response?.text?.slice(0, 100)}`);

      const responseMemory: Memory = {
        id: uuid(),
        entityId: runtime.agentId,
        agentId: runtime.agentId,
        roomId: this.heartbeatRoomId,
        content: {
          text: response.text || '',
          actions: response.actions,
          thought: response.thought,
          source: 'heartbeat-action',
          metadata: {
            heartbeatTaskId: task.id,
            actionName: task.actionName,
            ...response.metadata,
          },
        },
        createdAt: Date.now(),
      };

      responses.push(responseMemory);
      await runtime.createMemory(responseMemory, 'messages');
    };

    await action.handler(runtime, message, state, {}, callback, responses);
  }

  /**
   * Callback task — Executes a registered custom function.
   */
  private async executeCallbackTask(task: HeartbeatTask): Promise<void> {
    if (!task.callbackKey) throw new Error('Callback task missing callbackKey');
    const fn = this.callbacks.get(task.callbackKey);
    if (!fn) throw new Error(`No callback registered for key: ${task.callbackKey}`);

    logger.info(`[heartbeat] Executing callback: ${task.callbackKey}`);
    await fn(this.runtime!, task);
  }

  // ─── TaskService Integration ───────────────────────────────

  /**
   * Register ElizaOS TaskService workers for 'task' type heartbeat tasks.
   * This integrates with bootstrap's TaskService (task.ts) for managed scheduling.
   */
  private async registerTaskWorkers(): Promise<void> {
    const runtime = this.runtime!;

    for (const task of this.config.tasks) {
      if (task.type === 'task') {
        await this.registerSingleTaskWorker(task);
      }
    }
  }

  private async registerSingleTaskWorker(task: HeartbeatTask): Promise<void> {
    const runtime = this.runtime!;
    const workerName = `HEARTBEAT_${task.id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;

    try {
      // Register the task worker (bootstrap TaskService pattern)
      runtime.registerTaskWorker({
        name: workerName,
        validate: async (_runtime: IAgentRuntime) => {
          if (!task.enabled) return false;

          const state = this.taskStates.get(task.id);
          if (!state) return false;
          if (state.consecutiveErrors >= this.config.maxConsecutiveErrors) return false;

          // Active hours check
          if (task.activeHours) {
            const hour = new Date().getHours();
            const { start, end } = task.activeHours;
            if (start <= end) {
              if (hour < start || hour >= end) return false;
            } else {
              if (hour < start && hour >= end) return false;
            }
          }

          // Active days check
          if (task.activeDays && !task.activeDays.includes(new Date().getDay())) {
            return false;
          }

          return true;
        },
        execute: async (_runtime: IAgentRuntime, options: any) => {
          const state = this.taskStates.get(task.id);
          if (!state) return;

          state.lastRun = Date.now();

          try {
            // For TaskService tasks, execute via the prompt mechanism
            if (task.prompt) {
              await this.executePromptTask(task);
            } else if (task.actionName) {
              await this.executeActionTask(task);
            } else if (task.callbackKey) {
              await this.executeCallbackTask(task);
            }

            state.lastResult = 'success';
            state.consecutiveErrors = 0;
            state.runCount++;
          } catch (err) {
            state.lastResult = 'error';
            state.lastError = err instanceof Error ? err.message : String(err);
            state.consecutiveErrors++;
            state.runCount++;
          }
        },
      });

      // Create the repeating task (bootstrap pattern)
      await runtime.createTask({
        name: workerName,
        description: task.description,
        metadata: {
          updateInterval: task.intervalMs,
          heartbeatTaskId: task.id,
        },
        tags: ['queue', 'repeat'],
      });

      logger.info(`[heartbeat] Registered TaskService worker: ${workerName} (interval: ${task.intervalMs}ms)`);
    } catch (err) {
      logger.warn(`[heartbeat] Failed to register TaskService worker for ${task.id}: ${err}`);
    }
  }

  // ─── Cleanup ───────────────────────────────────────────────

  async cleanup(): Promise<void> {
    this.stop();
    this.taskStates.clear();
    this.callbacks.clear();
    this.runtime = null;
  }
}
