#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { AntigravityBridgeServer } from './server.js';
import type { BridgeTransportMode } from './types.js';

function parseArgs(argv: string[]): {
	host: string;
	port: number;
	token?: string;
	generateToken: boolean;
	transport: BridgeTransportMode;
	cliPath?: string;
	cwd?: string;
	help: boolean;
} {
	const result = {
		host: process.env.ANTIGRAVITY_BRIDGE_HOST || '127.0.0.1',
		port: Number(process.env.ANTIGRAVITY_BRIDGE_PORT || 17420),
		token: process.env.ANTIGRAVITY_BRIDGE_TOKEN,
		generateToken: false,
		transport: (process.env.ANTIGRAVITY_BRIDGE_TRANSPORT || 'headless') as BridgeTransportMode,
		cliPath: process.env.AGY_CLI_PATH,
		cwd: process.env.ANTIGRAVITY_BRIDGE_CWD,
		help: false,
	};

	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === '--help' || arg === '-h') {
			result.help = true;
		} else if (arg === '--host' && argv[i + 1]) {
			result.host = argv[++i];
		} else if (arg === '--port' && argv[i + 1]) {
			result.port = Number(argv[++i]);
		} else if (arg === '--token' && argv[i + 1]) {
			result.token = argv[++i];
		} else if (arg === '--generate-token') {
			result.generateToken = true;
		} else if (arg === '--transport' && argv[i + 1]) {
			const t = argv[++i];
			if (t === 'acp' || t === 'headless' || t === 'auto') {
				result.transport = t;
			}
		} else if (arg === '--cli-path' && argv[i + 1]) {
			result.cliPath = argv[++i];
		} else if (arg === '--cwd' && argv[i + 1]) {
			result.cwd = argv[++i];
		}
	}

	return result;
}

async function main(): Promise<void> {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		process.stdout.write(
			[
				'n8n-antigravity-bridge - Local bridge for official Antigravity CLI (agy)',
				'',
				'Usage:',
				'  antigravity-bridge [options]',
				'',
				'Options:',
				'  --host <host>           Bind address (default: 127.0.0.1)',
				'  --port <port>           Listen port (default: 17420)',
				'  --token <secret>        Bearer token required by clients',
				'  --generate-token        Generate a random one-session Bearer token',
				'  --transport <mode>      headless (default) or acp',
				'  --cli-path <path>       Path to agy executable (default: agy)',
				'  --cwd <dir>             Working directory for agy sessions',
				'  -h, --help              Show this help message',
				'',
			].join('\n'),
		);
		return;
	}

	const authToken = args.generateToken ? randomBytes(24).toString('hex') : args.token;
	const server = new AntigravityBridgeServer({
		host: args.host,
		port: args.port,
		authToken,
		transport: args.transport,
		cliPath: args.cliPath,
		defaultCwd: args.cwd,
	});

	const bound = await server.start();
	process.stdout.write(
		`Antigravity local bridge listening at http://${bound.host}:${bound.port} (transport: ${args.transport})\n`,
	);
	if (args.generateToken && authToken) {
		process.stdout.write(`Generated session Bearer token: ${authToken}\n`);
	}

	const shutdown = async () => {
		await server.stop();
		process.exit(0);
	};
	process.on('SIGINT', () => void shutdown());
	process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
	process.stderr.write(`Bridge startup error: ${(err as Error).message}\n`);
	process.exit(1);
});
