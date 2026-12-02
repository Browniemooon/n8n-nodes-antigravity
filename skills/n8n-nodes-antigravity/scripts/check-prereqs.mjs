import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..', '..', '..');

function checkNodeVersion() {
	const [major, minor] = process.versions.node.split('.').map(Number);
	const ok = major > 20 || (major === 20 && minor >= 19);
	return { version: process.versions.node, ok };
}

async function runBinaryCheck(bin, args) {
	try {
		const { stdout } = await execFileAsync(bin, args, { timeout: 8000 });
		return { available: true, output: stdout.trim().split(/\r?\n/).slice(0, 5) };
	} catch (error) {
		const err = error;
		return {
			available: false,
			error: err?.code === 'ENOENT' ? `${bin} not found on PATH` : String(err?.message || 'command failed'),
		};
	}
}

async function checkBridgeHealth(url = 'http://127.0.0.1:17420/v1/health') {
	return new Promise((resolvePromise) => {
		const req = httpRequest(url, { method: 'GET', timeout: 2000 }, (res) => {
			let body = '';
			res.on('data', (chunk) => {
				body += String(chunk);
			});
			res.on('end', () => {
				resolvePromise({ reachable: res.statusCode === 200, statusCode: res.statusCode, body: body.slice(0, 300) });
			});
		});
		req.on('error', (err) => {
			resolvePromise({ reachable: false, error: err.message });
		});
		req.on('timeout', () => {
			req.destroy();
			resolvePromise({ reachable: false, error: 'timeout' });
		});
		req.end();
	});
}

async function main() {
	const [agyVersion, agyModels, bridgeHealth] = await Promise.all([
		runBinaryCheck('agy', ['--version']),
		runBinaryCheck('agy', ['models']),
		checkBridgeHealth(),
	]);

	const report = {
		node: checkNodeVersion(),
		builds: {
			bridgeDistPresent: existsSync(resolve(repoRoot, 'packages', 'bridge', 'dist', 'cli.js')),
			nodeDistPresent: existsSync(
				resolve(repoRoot, 'packages', 'n8n-nodes-antigravity', 'dist', 'nodes', 'GoogleAntigravityChatModel', 'GoogleAntigravityChatModel.node.js'),
			),
		},
		agyCli: {
			versionCheck: agyVersion,
			modelsCheck: agyModels,
		},
		localBridgeHealth: bridgeHealth,
	};

	process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main().catch((err) => {
	process.stderr.write(`Preflight check failed: ${String(err?.message || err)}\n`);
	process.exit(1);
});
