/**
 * Heartbeat Task Definition
 */
export interface HeartbeatTask {
  /** Unique task identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Task description (used as context for agent reasoning) */
  description: string;
  /** Interval in milliseconds */
  intervalMs: number;
  /** Whether the task is currently enabled */
  enabled: boolean;
  /** Optional: only run between these hours (0-23) */
  activeHours?: { start: number; end: number };
  /** Optional: days of week to run (0=Sun, 6=Sat) */
  activeDays?: number[];
  /**
   * Task type:
   * - 'prompt': Agent processes a prompt via MESSAGE_RECEIVED event
   * - 'action': Trigger a named ElizaOS action directly
   * - 'callback': Execute a registered callback function
   * - 'task': Register as ElizaOS TaskService worker (repeating)
   */
  type: 'prompt' | 'action' | 'callback' | 'task';
  /** For type='prompt': the prompt text */
  prompt?: string;
  /** For type='action': the action name */
  actionName?: string;
  /** For type='callback': registered callback key */
  callbackKey?: string;
  /** Arbitrary metadata */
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
  /** How often the heartbeat loop ticks (default: 30000ms) */
  tickIntervalMs: number;
  /** Max consecutive errors before auto-disabling a task */
  maxConsecutiveErrors: number;
  /** Quiet hours — skip all tasks */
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
