/**
 * Heartbeat Task Definition
 * 
 * Each task runs on a schedule and executes an action or custom function.
 */
export interface HeartbeatTask {
  /** Unique task identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Task description (used as context for agent reasoning) */
  description: string;
  /** Cron-like interval in milliseconds */
  intervalMs: number;
  /** Whether the task is currently enabled */
  enabled: boolean;
  /** Optional: only run between these hours (0-23, agent's local time) */
  activeHours?: { start: number; end: number };
  /** Optional: days of week to run (0=Sun, 6=Sat). Omit for every day. */
  activeDays?: number[];
  /** 
   * Action type:
   * - 'prompt': Send a prompt to the agent's own runtime for processing
   * - 'callback': Execute a registered callback function
   * - 'action': Trigger a named ElizaOS action
   */
  type: 'prompt' | 'callback' | 'action';
  /** For type='prompt': the prompt text to send */
  prompt?: string;
  /** For type='action': the action name to trigger */
  actionName?: string;
  /** For type='callback': registered callback key */
  callbackKey?: string;
  /** Arbitrary metadata attached to the task */
  metadata?: Record<string, unknown>;
}

export interface HeartbeatTaskState {
  taskId: string;
  lastRun: number | null;
  lastResult: 'success' | 'error' | 'skipped' | null;
  lastError?: string;
  runCount: number;
  consecutiveErrors: number;
}

export interface HeartbeatConfig {
  /** Global enable/disable */
  enabled: boolean;
  /** How often the heartbeat loop ticks (default: 30000ms = 30s) */
  tickIntervalMs: number;
  /** Maximum consecutive errors before auto-disabling a task */
  maxConsecutiveErrors: number;
  /** Quiet hours — skip all tasks during this window */
  quietHours?: { start: number; end: number };
  /** Tasks to run */
  tasks: HeartbeatTask[];
}

export const DEFAULT_CONFIG: HeartbeatConfig = {
  enabled: true,
  tickIntervalMs: 30_000,
  maxConsecutiveErrors: 5,
  tasks: [],
};
