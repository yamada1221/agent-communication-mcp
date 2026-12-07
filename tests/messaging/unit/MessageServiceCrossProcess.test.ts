import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'fs/promises';
import * as path from 'path';
import { MessageService } from '../../../src/features/messaging/MessageService';

// Regression test: cached getMessages results must not go stale when the
// room file is written by another process (another MCP server instance or
// an external tool appending to messages.jsonl).
const DATA_DIR = './test-data-message-service-cross-process';
const ROOM = 'general';

describe('MessageService cache with writes from other processes', () => {
  let reader: MessageService;
  let other: MessageService;

  beforeEach(async () => {
    await fs.rm(DATA_DIR, { recursive: true, force: true });
    await fs.mkdir(path.join(DATA_DIR, 'rooms', ROOM), { recursive: true });
    // Two instances = two processes with separate in-memory caches
    reader = new MessageService(DATA_DIR);
    other = new MessageService(DATA_DIR);
    for (let i = 1; i <= 3; i++) {
      await reader.sendMessage({ roomName: ROOM, agentName: 'reader', message: `old ${i}` });
    }
  });

  const newest = async () => {
    const r = await reader.getMessages({ roomName: ROOM, agentName: 'reader', limit: 3 });
    return r.messages[0].message;
  };

  it('returns a message sent through another instance', async () => {
    expect(await newest()).toBe('old 3');
    await other.sendMessage({ roomName: ROOM, agentName: 'other', message: 'from other process' });
    expect(await newest()).toBe('from other process');
  });

  it('returns a message appended directly to the file', async () => {
    expect(await newest()).toBe('old 3');
    const line = JSON.stringify({
      id: 'external-1',
      agentName: 'external',
      message: 'appended externally',
      timestamp: new Date().toISOString(),
      mentions: []
    });
    await fs.appendFile(path.join(DATA_DIR, 'rooms', ROOM, 'messages.jsonl'), line + '\n', 'utf8');
    expect(await newest()).toBe('appended externally');
  });

  it('still serves repeated reads from cache when nothing changed', async () => {
    const first = await reader.getMessages({ roomName: ROOM, agentName: 'reader', limit: 3 });
    const second = await reader.getMessages({ roomName: ROOM, agentName: 'reader', limit: 3 });
    expect(second).toBe(first);
  });
});
