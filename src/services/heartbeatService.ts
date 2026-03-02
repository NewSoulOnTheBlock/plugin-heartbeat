import { logger, type IAgentRuntime, Service, ServiceType } from '@elizaos/core';
import type {
  HeartbeatConfig,
  HeartbeatTask,
  HeartbeatTaskState,
} from '../types.ts';
import { DEFAULT_CONFIG } from '../types.ts';

type TaskCallback = (runtime: IAgentRuntime, task: HeartbeatTask) => Promise<void>;

/**
 * HeartbeatService — The engine that keeps an ElizaOS agent alive with scheduled tasks.
 * 
 * Architecture:
 * - A single setInterval tick loop checks all registered tasks
 * - Each task has its own interval, active hours, active days, and error budget
 * - Tasks can be prompts (self-talk), action triggers, or custom callbacks
 * - State is tracked per-task (last run, errors, run count)
 * - Auto-disables tasks that fail too many times consecutively
 * - Respects quiet hours globally and per-task active windows
 */
export class HeartbeatService extends Service {
  static serviceType: ServiceType = 'heartbeat' as ServiceType;

  private config: HeartbeatConfig;
  private taskStates: Map<string, HeartbeatTaskState> = new Map();
  private callbacks: Map<string, TaskCallback> = new Map();
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private runtime: IAgentRuntime | null = null;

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

    // Load config from runtime settings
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

    logger.info(`[heartbeat] Initialized with ${this.config.tasks.length} tasks, tick every ${this.config.tickIntervalMs}ms`);
    
    if (this.config.enabled) {
      this.start();
    }
  }

  /**
   * Start the heartbeat tick loop
   */
  start(): void {
    if (this.tickInterval) return;

    this.tickInterval = setInterval(() => {
      this.tick().catch((err) => {
        logger.error(`[heartbeat] Tick error: ${err}`);
      });
    }, this.config.tickIntervalMs);

    logger.info('[heartbeat] Started');
  }

  /**
   * Stop the heartbeat
   */
  stop(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
      logger.info('[heartbeat] Stopped');
    }
  }

  /**
   * Register a callback function that tasks can reference by key
   */
  registerCallback(key: string, fn: TaskCallback): void {
    this.callbacks.set(key, fn);
    logger.info(`[heartbeat] Registered callback: ${key}`);
  }

  /**
   * Add a task dynamically at runtime
   */
  addTask(task: HeartbeatTask): void {
    // Remove existing task with same ID
    this.config.tasks = this.config.tasks.filter((t) => t.id !== task.id);
    this.config.tasks.push(task);
    this.taskStates.set(task.id, {
      taskId: task.id,
      lastRun: null,
      lastResult: null,
      runCount: 0,
      consecutiveErrors: 0,
    });
    logger.info(`[heartbeat] Added task: ${task.id} (${task.name})`);
  }

  /**
   * Remove a task by ID
   */
  removeTask(taskId: string): boolean {
    const before = this.config.tasks.length;
    this.config.tasks = this.config.tasks.filter((t) => t.id !== taskId);
    this.taskStates.delete(taskId);
    const removed = this.config.tasks.length < before;
    if (removed) logger.info(`[heartbeat] Removed task: ${taskId}`);
    return removed;
  }

  /**
   * Enable or disable a specific task
   */
  setTaskEnabled(taskId: string, enabled: boolean): boolean {
    const task = this.config.tasks.find((t) => t.id === taskId);
    if (!task) return false;
    task.enabled = enabled;
    if (enabled) {
      // Reset error count when re-enabling
      const state = this.taskStates.get(taskId);
      if (state) state.consecutiveErrors = 0;
    }
    logger.info(`[heartbeat] Task ${taskId} ${enabled ? 'enabled' : 'disabled'}`);
    return true;
  }

  /**
   * Get current state of all tasks
   */
  getTaskStates(): HeartbeatTaskState[] {
    return Array.from(this.taskStates.values());
  }

  /**
   * Get a specific task's state
   */
  getTaskState(taskId: string): HeartbeatTaskState | undefined {
    return this.taskStates.get(taskId);
  }

  /**
   * Get all registered tasks
   */
  getTasks(): HeartbeatTask[] {
    return [...this.config.tasks];
  }

  /**
   * Main tick — checks each task and runs if due
   */
  private async tick(): Promise<void> {
    if (!this.config.enabled || !this.runtime) return;

    const now = Date.now();
    const currentHour = new Date().getHours();
    const currentDay = new Date().getDay();

    // Check global quiet hours
    if (this.config.quietHours) {
      const { start, end } = this.config.quietHours;
      if (start <= end) {
        if (currentHour >= start && currentHour < end) return;
      } else {
        // Wraps midnight (e.g., 23 to 7)
        if (currentHour >= start || currentHour < end) return;
      }
    }

    for (const task of this.config.tasks) {
      if (!task.enabled) continue;

      const state = this.taskStates.get(task.id);
      if (!state) continue;

      // Check if auto-disabled due to errors
      if (state.consecutiveErrors >= this.config.maxConsecutiveErrors) {
        if (task.enabled) {
          task.enabled = false;
          logger.warn(`[heartbeat] Auto-disabled task ${task.id} after ${state.consecutiveErrors} consecutive errors`);
        }
        continue;
      }

      // Check task active hours
      if (task.activeHours) {
        const { start, end } = task.activeHours;
        if (start <= end) {
          if (currentHour < start || currentHour >= end) continue;
        } else {
          if (currentHour < start && currentHour >= end) continue;
        }
      }

      // Check task active days
      if (task.activeDays && !task.activeDays.includes(currentDay)) continue;

      // Check interval
      if (state.lastRun && (now - state.lastRun) < task.intervalMs) continue;

      // Execute task
      await this.executeTask(task, state);
    }
  }

  /**
   * Execute a single task
   */
  private async executeTask(task: HeartbeatTask, state: HeartbeatTaskState): Promise<void> {
    const runtime = this.runtime!;
    state.lastRun = Date.now();

    try {
      switch (task.type) {
        case 'prompt': {
          if (!task.prompt) throw new Error('Prompt task missing prompt text');
          // Send prompt to agent's own runtime for processing
          logger.info(`[heartbeat] Running prompt task: ${task.id}`);
          await runtime.processActions(
            { content: { text: task.prompt } } as any,
            [] as any,
            undefined as any,
            undefined as any
          );
          break;
        }

        case 'callback': {
          if (!task.callbackKey) throw new Error('Callback task missing callbackKey');
          const fn = this.callbacks.get(task.callbackKey);
          if (!fn) throw new Error(`No callback registered for key: ${task.callbackKey}`);
          logger.info(`[heartbeat] Running callback task: ${task.id}`);
          await fn(runtime, task);
          break;
        }

        case 'action': {
          if (!task.actionName) throw new Error('Action task missing actionName');
          logger.info(`[heartbeat] Running action task: ${task.id} -> ${task.actionName}`);
          // Find and execute the named action
          const action = runtime.actions?.find((a) => a.name === task.actionName);
          if (!action) throw new Error(`Action not found: ${task.actionName}`);
          await action.handler(
            runtime,
            { content: { text: task.description } } as any,
            undefined as any,
            undefined as any,
            undefined as any
          );
          break;
        }

        default:
          throw new Error(`Unknown task type: ${task.type}`);
      }

      state.lastResult = 'success';
      state.consecutiveErrors = 0;
      state.runCount++;
      logger.info(`[heartbeat] Task ${task.id} completed (run #${state.runCount})`);

    } catch (err) {
      state.lastResult = 'error';
      state.lastError = err instanceof Error ? err.message : String(err);
      state.consecutiveErrors++;
      state.runCount++;
      logger.error(`[heartbeat] Task ${task.id} failed (${state.consecutiveErrors}/${this.config.maxConsecutiveErrors}): ${state.lastError}`);
    }
  }

  /**
   * Clean shutdown
   */
  async cleanup(): Promise<void> {
    this.stop();
    this.taskStates.clear();
    this.callbacks.clear();
  }
}
