import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { AgyAcpClient } from '../src/acpClient.js';
import type { SpawnFn } from '../src/agyRunner.js';

function createFakeAcpServerProcess(failOnPrompt = false): ChildProcess {
	const emitter = new EventEmitter() as EventEmitter & {
		stdout: PassThrough;
		stderr: PassThrough;
		stdin: PassThrough;
		killed: boolean;
		kill: () => boolean;
	};
	emitter.stdout = new PassThrough();
	emitter.stderr = new PassThrough();
	emitter.stdin = new PassThrough();
	emitter.killed = false;
	emitter.kill = () => {
		emitter.killed = true;
		return true;
	};

	let buffer = '';
	emitter.stdin.setEncoding('utf8');
	emitter.stdin.on('data', (chunk: string) => {
		buffer += chunk;
		const lines = buffer.split('\n');
		buffer = lines.pop() ?? '';
		for (const line of lines) {
			if (!line.trim()) continue;
			const msg = JSON.parse(line) as { id?: number | string; method?: string; params?: Record<string, unknown> };
			if (msg.method === 'initialize') {
				emitter.stdout.write(
					JSON.stringify({
						jsonrpc: '2.0',
						id: msg.id,
						result: { protocolVersion: 1, agentCapabilities: {} },
					}) + '\n',
				);
			} else if (msg.method === 'session/new') {
				emitter.stdout.write(
					JSON.stringify({
						jsonrpc: '2.0',
						id: msg.id,
						result: {
							sessionId: 'sess-123',
							configOptions: [
								{
									id: 'model',
									name: 'Model',
									category: 'model',
									type: 'select',
									currentValue: 'gemini-4-hydrogen',
									options: [{ value: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen' }],
								},
							],
						},
					}) + '\n',
				);
			} else if (msg.method === 'session/set_config_option') {
				emitter.stdout.write(
					JSON.stringify({
						jsonrpc: '2.0',
						id: msg.id,
						result: { configOptions: [] },
					}) + '\n',
				);
			} else if (msg.method === 'session/prompt') {
				if (failOnPrompt) {
					emitter.stdout.write(
						JSON.stringify({
							jsonrpc: '2.0',
							id: msg.id,
							error: { code: -32000, message: 'Authentication required' },
						}) + '\n',
					);
					return;
				}
				emitter.stdout.write(
					JSON.stringify({
						jsonrpc: '2.0',
						method: 'session/update',
						params: {
							sessionId: 'sess-123',
							update: {
								sessionUpdate: 'agent_thought_chunk',
								content: { type: 'text', text: 'Thinking...' },
							},
						},
					}) + '\n',
				);
				emitter.stdout.write(
					JSON.stringify({
						jsonrpc: '2.0',
						method: 'session/update',
						params: {
							sessionId: 'sess-123',
							update: {
								sessionUpdate: 'agent_message_chunk',
								content: { type: 'text', text: 'ACP response OK' },
							},
						},
					}) + '\n',
				);
				emitter.stdout.write(
					JSON.stringify({
						jsonrpc: '2.0',
						id: msg.id,
						result: { stopReason: 'end_turn' },
					}) + '\n',
				);
			}
		}
	});

	return emitter as unknown as ChildProcess;
}

describe('AgyAcpClient', () => {
	it('communicates with `agy acp` via JSON-RPC 2.0 stdio and streams message updates', async () => {
		const spawnImpl: SpawnFn = () => createFakeAcpServerProcess();
		const client = new AgyAcpClient({ spawnImpl });

		const response = await client.runPrompt({
			model: 'gemini-4-hydrogen',
			messages: [{ role: 'user', content: 'Hello ACP' }],
		});

		expect(response.transport).toBe('acp');
		expect(response.content).toBe('ACP response OK');
		expect(response.reasoning).toBe('Thinking...');
		expect(response.finishReason).toBe('stop');
	});

	it('rejects immediately without waiting for timeout when session/prompt fails mid-wait', async () => {
		const spawnImpl: SpawnFn = () => createFakeAcpServerProcess(true);
		const client = new AgyAcpClient({ spawnImpl });

		await expect(
			client.runPrompt({
				model: 'gemini-4-hydrogen',
				timeoutMs: 30_000,
				messages: [{ role: 'user', content: 'Trigger ACP error' }],
			}),
		).rejects.toMatchObject({
			name: 'BridgeError',
			code: 'AUTH_REQUIRED',
		});
	});
});
