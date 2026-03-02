# @elizaos/plugin-heartbeat

Give your ElizaOS agent a heartbeat — scheduled, recurring tasks that keep it proactive instead of purely reactive.

## What It Does

| Action | Description |
|--------|-------------|
| `ADD_HEARTBEAT_TASK` | Schedule a recurring task via natural language ("check disputes every 6 hours") |
| `MANAGE_HEARTBEAT` | List, pause, resume, or remove scheduled tasks |

## Architecture

```
┌─────────────────────────────────────┐
│          HeartbeatService           │
│                                     │
│  setInterval(tick, 30s)             │
│    ├── Check quiet hours            │
│    ├── For each task:               │
│    │   ├── Check enabled            │
│    │   ├── Check active hours/days  │
│    │   ├── Check interval elapsed   │
│    │   └── Execute (prompt/action/  │
│    │       callback)                │
│    └── Track state per task         │
│                                     │
│  State: lastRun, errors, runCount   │
│  Auto-disable after N errors        │
└─────────────────────────────────────┘
```

## Install

```bash
# Clone into your ElizaOS project
git clone https://github.com/NewSoulOnTheBlock/plugin-heartbeat

# Or copy the src/ directory into your plugin folder
```

## Usage

### Add to your agent

```ts
import heartbeatPlugin from './plugin-heartbeat/src/index.ts';

export const projectAgent: ProjectAgent = {
  character,
  plugins: [heartbeatPlugin],
};
```

### Configure via character settings

```ts
export const character: Character = {
  name: 'MyAgent',
  settings: {
    heartbeat: {
      enabled: true,
      tickIntervalMs: 30000,        // Check every 30s
      maxConsecutiveErrors: 5,       // Auto-disable after 5 failures
      quietHours: { start: 23, end: 7 }, // Sleep 11PM-7AM
      tasks: [
        {
          id: 'check-disputes',
          name: 'Check dispute deadlines',
          description: 'Review pending credit disputes',
          intervalMs: 21600000,      // 6 hours
          enabled: true,
          type: 'action',
          actionName: 'CHECK_DISPUTES',
        },
        {
          id: 'morning-briefing',
          name: 'Morning briefing',
          description: 'Daily status summary',
          intervalMs: 86400000,      // 24 hours
          enabled: true,
          type: 'prompt',
          prompt: 'Summarize status and upcoming deadlines.',
          activeHours: { start: 8, end: 10 },
        },
      ],
    },
  },
};
```

### Dynamic task management (conversation)

```
User: "Schedule a task to check my disputes every 6 hours"
Agent: → ADD_HEARTBEAT_TASK → task created

User: "Show heartbeat tasks"  
Agent: → MANAGE_HEARTBEAT → lists all tasks with status

User: "Pause task check-disputes"
Agent: → MANAGE_HEARTBEAT → task paused

User: "Remove task check-disputes"
Agent: → MANAGE_HEARTBEAT → task removed
```

### Programmatic access

```ts
const heartbeat = runtime.getService('heartbeat') as HeartbeatService;

// Add task
heartbeat.addTask({
  id: 'my-task',
  name: 'Custom check',
  description: 'Do something every hour',
  intervalMs: 3_600_000,
  enabled: true,
  type: 'callback',
  callbackKey: 'my-function',
});

// Register callback
heartbeat.registerCallback('my-function', async (runtime, task) => {
  console.log('Running custom task!');
});

// Query state
const states = heartbeat.getTaskStates();
console.log(states);

// Control
heartbeat.setTaskEnabled('my-task', false);
heartbeat.removeTask('my-task');
heartbeat.stop();
```

## Task Types

| Type | Description | Required Field |
|------|-------------|----------------|
| `prompt` | Send text to the agent's own runtime for self-processing | `prompt` |
| `action` | Trigger a named ElizaOS action | `actionName` |
| `callback` | Execute a registered function | `callbackKey` |

## Scheduling Options

| Option | Description | Example |
|--------|-------------|---------|
| `intervalMs` | How often to run (milliseconds) | `3600000` (1h) |
| `activeHours` | Only run during these hours (0-23) | `{ start: 9, end: 17 }` |
| `activeDays` | Only run on these days (0=Sun) | `[1,2,3,4,5]` (weekdays) |
| `quietHours` | Global — skip ALL tasks during window | `{ start: 23, end: 7 }` |

## Error Handling

- Each task tracks consecutive errors
- After `maxConsecutiveErrors` (default 5), task auto-disables
- Re-enabling a task resets the error counter
- Errors are logged with task ID and message

## Context Provider

The `heartbeat-context` provider injects task status into the agent's awareness:

```
[HEARTBEAT STATUS]
- check-disputes: Check dispute deadlines | every 6h | status: active | next: 2h | runs: 4
- morning-briefing: Morning briefing | every 24h | status: active | next: 14h | runs: 1
```

This lets the agent reason about its own scheduled work.

## License

MIT
