# @elizaos/plugin-heartbeat

Give your ElizaOS agent a heartbeat — scheduled, recurring tasks that keep it proactive. **Fully integrated with `@elizaos/plugin-bootstrap`.**

## Bootstrap Integration

This plugin doesn't reinvent the wheel. It plugs directly into bootstrap's architecture:

| Bootstrap Component | How Heartbeat Uses It |
|--------------------|-----------------------|
| **MESSAGE_RECEIVED event** | Prompt tasks emit this event → bootstrap's messageReceivedHandler processes it → agent "talks to itself" |
| **Action handlers** | Action tasks call `action.handler(runtime, message, state, {}, callback)` with proper callback |
| **TaskService** | 'task' type tasks register via `runtime.registerTaskWorker()` + `runtime.createTask({ tags: ['queue', 'repeat'] })` |
| **Providers** | HEARTBEAT_STATUS provider injects into `composeState()` during response generation |
| **Memory** | All interactions stored via `runtime.createMemory(memory, 'messages')` |
| **Callback** | All actions use `callback({ text, actions, thought })` pattern |

## Architecture

```
                    ┌─────────────────────────────────────┐
                    │         HeartbeatService             │
                    │                                     │
                    │  setInterval(tick, 30s)              │
                    │    ├── For each due task:            │
                    │    │                                 │
  ┌─────────────────┤    ├── type='prompt'                │
  │                 │    │   └→ emitEvent(MESSAGE_RECEIVED)│
  │                 │    │      └→ bootstrap handler       │
  │                 │    │         └→ composeState()       │
  │                 │    │            └→ LLM response      │
  │                 │    │               └→ callback()     │
  │                 │    │                                 │
  │                 │    ├── type='action'                 │
  │                 │    │   └→ action.validate()          │
  │                 │    │      └→ action.handler()        │
  │                 │    │         └→ callback()           │
  │                 │    │                                 │
  │                 │    ├── type='callback'               │
  │                 │    │   └→ registered function        │
  │                 │    │                                 │
  │                 │    └── type='task'                   │
  │                 │        └→ TaskService worker         │
  │                 │           (managed by bootstrap)     │
  │                 └─────────────────────────────────────┘
  │
  │  ┌─── Provider: HEARTBEAT_STATUS ───┐
  │  │ Injected into composeState()     │
  │  │ Agent sees task status in prompt │
  └──┴──────────────────────────────────┘
```

## Task Types

| Type | Mechanism | Best For |
|------|-----------|----------|
| `prompt` | Emits MESSAGE_RECEIVED → bootstrap processes like a real message | Agent should *think* about something (briefings, reviews, analysis) |
| `action` | Calls action.handler() directly with callback | Trigger a specific capability (CHECK_DISPUTES, ANALYZE_CREDIT) |
| `callback` | Executes registered function | Custom logic (API polling, data sync, external webhooks) |
| `task` | Registers with bootstrap's TaskService | When you want bootstrap to manage the scheduling lifecycle |

## Install

```ts
import heartbeatPlugin from './plugin-heartbeat/src/index.ts';

export const projectAgent: ProjectAgent = {
  character: {
    ...character,
    plugins: ['@elizaos/plugin-bootstrap'], // Required
    settings: {
      heartbeat: {
        enabled: true,
        tickIntervalMs: 30000,
        maxConsecutiveErrors: 5,
        quietHours: { start: 23, end: 7 },
        tasks: [
          {
            id: 'check-disputes',
            name: 'Check dispute deadlines',
            description: 'Review pending credit disputes',
            intervalMs: 21600000,   // 6 hours
            enabled: true,
            type: 'action',
            actionName: 'CHECK_DISPUTES',
          },
          {
            id: 'morning-briefing',
            name: 'Morning briefing',
            description: 'Daily status summary',
            intervalMs: 86400000,   // 24 hours
            enabled: true,
            type: 'prompt',
            prompt: 'Review status and upcoming deadlines for today.',
            activeHours: { start: 8, end: 10 },
          },
          {
            id: 'data-sync',
            name: 'Sync external data',
            description: 'Pull latest data from API',
            intervalMs: 1800000,    // 30 minutes
            enabled: true,
            type: 'callback',
            callbackKey: 'sync-data',
          },
        ],
      },
    },
  },
  plugins: [heartbeatPlugin],
};
```

## Dynamic Task Management

Via conversation (bootstrap processes these like any message):

```
User: "Schedule a task to check disputes every 6 hours"
Agent: → ADD_HEARTBEAT_TASK
       → callback({ text: "Heartbeat task added: hb-xxx | Every 6h | action → CHECK_DISPUTES" })

User: "Show heartbeat tasks"
Agent: → MANAGE_HEARTBEAT
       → callback({ text: "1. ✅ check-disputes — Every 6h — Last: 2h ago — Runs: 4" })

User: "Pause task check-disputes"
Agent: → MANAGE_HEARTBEAT
       → callback({ text: "Task check-disputes paused." })

User: "Remove task check-disputes"
Agent: → MANAGE_HEARTBEAT
       → callback({ text: "Task check-disputes removed." })
```

## Programmatic Access

```ts
const heartbeat = runtime.getService('heartbeat') as HeartbeatService;

// Add task
heartbeat.addTask({
  id: 'api-poll',
  name: 'Poll price API',
  description: 'Check token prices',
  intervalMs: 300_000,
  enabled: true,
  type: 'callback',
  callbackKey: 'poll-prices',
});

// Register callback
heartbeat.registerCallback('poll-prices', async (runtime, task) => {
  const res = await fetch('https://api.example.com/prices');
  const data = await res.json();
  // Process...
});

// Query state
const states = heartbeat.getTaskStates();
console.log(states);

// Control
heartbeat.setTaskEnabled('api-poll', false);  // Pause
heartbeat.setTaskEnabled('api-poll', true);   // Resume
heartbeat.removeTask('api-poll');              // Delete
heartbeat.stop();                             // Stop tick loop
heartbeat.start();                            // Restart tick loop
```

## How Prompt Tasks Work (Bootstrap Flow)

When a prompt task fires, it follows the exact same path as a real message:

```
1. HeartbeatService creates a Memory object:
   { entityId: agentId, content: { text: prompt, source: 'heartbeat' } }

2. Emits: runtime.emitEvent(EventType.MESSAGE_RECEIVED, { runtime, message, callback })

3. Bootstrap's messageReceivedHandler picks it up:
   - Saves to memory (addEmbeddingToMemory + createMemory)
   - Skips shouldRespond (source='heartbeat' can bypass)
   - Composes state with all providers (including HEARTBEAT_STATUS)
   - Generates LLM response
   - Processes actions
   - Runs evaluators (reflection)

4. callback() receives the response → stored in memory

Result: The agent genuinely thinks about the prompt, just like
a real conversation. But it's self-initiated on schedule.
```

## Scheduling Options

| Option | Description | Example |
|--------|-------------|---------|
| `intervalMs` | How often to run (ms) | `3600000` (1h) |
| `activeHours` | Only run during hours (0-23) | `{ start: 9, end: 17 }` |
| `activeDays` | Only run on days (0=Sun) | `[1,2,3,4,5]` (weekdays) |
| `quietHours` | Global skip window | `{ start: 23, end: 7 }` |

## Error Handling

- Each task tracks `consecutiveErrors`
- After `maxConsecutiveErrors` (default 5), task auto-disables
- Re-enabling resets error counter
- Errors logged with task ID and message
- HEARTBEAT_STATUS provider shows error state to agent

## Provider Context

The HEARTBEAT_STATUS provider injects into every `composeState()` call:

```
[HEARTBEAT STATUS: 3 tasks, 1 overdue]
- check-disputes: Check dispute deadlines | every 6h | active | next: 2h | runs: 4
- morning-briefing: Morning briefing | every 24h | active | next: 14h | runs: 1
- data-sync: Sync external data | every 30m | error: timeout | next: overdue | runs: 12
```

This means the agent *knows* about its scheduled work and can reference it in responses.

## License

MIT
