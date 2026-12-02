import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

const ROOT = join(import.meta.dir, "..");

const USAGE = `Usage:
  bun scaffold <day> [--download]
  bun download <day>
  bun solve <day> [--example | --submit 1|2]
  bun watch <day> [--example]
  bun all`;

// A mistake the user can fix: printed without a stack trace.
class UserError extends Error {}

const pad = (day) => String(day).padStart(2, "0");
const solutionPath = (day, root) => join(root, "src", `${pad(day)}.js`);
const inputPath = (day, root) => join(root, "data", "inputs", `${pad(day)}.txt`);

// Only trailing newlines go: leading and trailing spaces can matter in a puzzle.
const readText = (path) =>
	readFileSync(path, "utf8").replaceAll("\r\n", "\n").replace(/\n+$/, "");

export const readInput = (day, root = ROOT) => readText(inputPath(day, root));

const examplePath = (day, root, part) =>
	join(root, "data", "examples", `${pad(day)}${part ? `-${part}` : ""}.txt`);

// A part with its own example reads e.g. 01-2.txt. While that file is missing or
// empty, it reads 01.txt.
export function readExample(day, part, root = ROOT) {
	const own = part && examplePath(day, root, part);
	return (own && existsSync(own) && readText(own)) || readText(examplePath(day, root));
}

const solutionTemplate = `export function partOne(input) {
	return undefined;
}

export function partTwo(input) {
	return undefined;
}
`;

const testTemplate = (day) => `import { expect, test } from "bun:test";
import { readExample } from "../scripts/aoc.js";
import { partOne, partTwo } from "./${pad(day)}.js";

// Fill in the answers the puzzle gives for its example. A part without one is skipped.
const expected = { partOne: undefined, partTwo: undefined };

test.skipIf(expected.partOne === undefined)("day ${pad(day)} part one", async () => {
	expect(await partOne(readExample(${day}))).toBe(expected.partOne);
});

// Part two reads data/examples/${pad(day)}-2.txt if you paste something there, otherwise ${pad(day)}.txt.
test.skipIf(expected.partTwo === undefined)("day ${pad(day)} part two", async () => {
	expect(await partTwo(readExample(${day}, 2))).toBe(expected.partTwo);
});
`;

function create(path, content, { root, log }) {
	if (existsSync(path)) return;
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
	log(`Created ${path.slice(root.length + 1)}`);
}

function scaffold(day, context) {
	const { root } = context;
	create(solutionPath(day, root), solutionTemplate, context);
	create(join(root, "src", `${pad(day)}.test.js`), testTemplate(day), context);
	create(examplePath(day, root), "", context);
	create(examplePath(day, root, 2), "", context);
}

// Turns a remote URL into "host/owner/repo". Returns nothing for local paths,
// and never includes credentials.
function repositoryName(remote) {
	// git@host:owner/repo is shorthand for ssh://git@host/owner/repo.
	const url = remote.replace(/^([\w.-]+@[\w.-]+):/, "ssh://$1/");
	if (!URL.canParse(url)) return;
	const { protocol, hostname, pathname } = new URL(url);
	const path = pathname.replace(/\/+$/, "").replace(/\.git$/, "");
	if (/^(https?|ssh|git):$/.test(protocol) && hostname.includes(".") && path) {
		return hostname + path;
	}
}

function puzzleYear(root) {
	const { aoc } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
	if (!Number.isInteger(aoc?.year)) {
		throw new UserError('Set the puzzle year in package.json: "aoc": { "year": 2026 }');
	}
	return aoc.year;
}

// AoC asks automated tools to say who is running them: for a fork, its owner.
function userAgent(root) {
	const git = spawnSync("git", ["-C", root, "remote", "get-url", "origin"], {
		encoding: "utf8",
	});
	if (git.status !== 0) {
		throw new UserError(
			"Nothing sent: requests must say which repository they come from. Add one with git remote add origin https://github.com/<you>/<repo>.git",
		);
	}
	const name = repositoryName(git.stdout.trim());
	if (!name) {
		// The address itself is not printed: it could contain credentials.
		throw new UserError(`Nothing sent: requests must say which repository they come from, and your origin names no public host (an SSH alias or a local path, for example).
Point it at the web address: git remote set-url origin https://github.com/<you>/<repo>.git
To keep pushing as before, then run: git remote set-url --push origin <your old address>`);
	}
	return `${name} (scripts/aoc.js)`;
}

async function request(path, options, { root, sessionFile, fetch }) {
	const session = existsSync(sessionFile)
		? readFileSync(sessionFile, "utf8").trim().replace(/^session=/, "")
		: "";
	if (!session) {
		throw new UserError(
			`No session cookie. Log in to adventofcode.com, copy the "session" cookie from your browser's developer tools and save it in ${sessionFile}`,
		);
	}

	const response = await fetch(`https://adventofcode.com/${puzzleYear(root)}${path}`, {
		...options,
		headers: {
			...options.headers,
			Cookie: `session=${session}`,
			"User-Agent": userAgent(root),
		},
		// A redirect means the session was not accepted.
		redirect: "manual",
	});
	const text = await response.text();
	if (response.status !== 200) {
		throw new UserError(
			`adventofcode.com answered ${response.status}. Is the puzzle unlocked and your session cookie current?\n${text.trim()}`,
		);
	}
	return text;
}

async function download(day, context) {
	const path = inputPath(day, context.root);
	if (existsSync(path)) {
		context.log(`Day ${pad(day)} input is already downloaded.`);
		return;
	}
	const input = await request(`/day/${day}/input`, {}, context);
	create(path, input, context);
}

// Bun re-runs on changes to files it has loaded, so load these as plain text.
async function watchFiles(paths) {
	for (const path of paths) {
		if (existsSync(path)) await import(path, { with: { type: "text" } });
	}
}

// What `bun watch` does before running on your input.
async function runExampleTests(day, { root, log, write, testTimeout }) {
	const test = join(root, "src", `${pad(day)}.test.js`);
	if (!existsSync(test)) return;

	// The solution too: a fix saved while a test is stuck must not be missed.
	await watchFiles([solutionPath(day, root), test, examplePath(day, root), examplePath(day, root, 2)]);

	const run = spawn(
		process.execPath,
		["test", "--preload", join(import.meta.dir, "watchdog.js"), `./src/${pad(day)}.test.js`],
		{
			cwd: root,
			stdio: ["ignore", "pipe", "pipe"],
			env: {
				...process.env,
				AOC_TEST_TIMEOUT: String(testTimeout),
				// The output is piped, so ask for colours when a terminal will show it.
				...(process.stdout.isTTY && { FORCE_COLOR: "1" }),
			},
		},
	);
	// Passed on as it arrives: no size limit, and a stuck test still shows its output.
	run.stdout.on("data", write);
	run.stderr.on("data", write);
	const signal = await new Promise((resolve, reject) => {
		run.on("error", reject);
		run.on("close", (_code, signal) => resolve(signal));
	});
	if (signal === "SIGKILL") {
		log(`Example tests stopped after ${testTimeout / 1000}s. An endless loop?`);
	}
	log("");
}

async function runDay(day, { root, log }, { example = false } = {}) {
	if (!existsSync(solutionPath(day, root))) {
		throw new UserError(`No solution yet. Run: bun scaffold ${day}`);
	}
	let inputs;
	if (example) {
		const file = `data/examples/${pad(day)}.txt`;
		if (!existsSync(examplePath(day, root)) || !readExample(day, undefined, root)) {
			throw new UserError(`No example yet. Paste it into ${file}`);
		}
		inputs = [readExample(day, undefined, root), readExample(day, 2, root)];
	} else {
		if (!existsSync(inputPath(day, root))) {
			throw new UserError(`No input yet. Run: bun download ${day}`);
		}
		inputs = [readInput(day, root), readInput(day, root)];
	}
	const solution = await import(solutionPath(day, root));
	const answers = [];
	let total = 0;

	log(example ? `Day ${pad(day)} (example)` : `Day ${pad(day)}`);
	for (const [index, solve] of [solution.partOne, solution.partTwo].entries()) {
		const start = performance.now();
		const answer = await solve(inputs[index]);
		const time = performance.now() - start;
		total += time;
		answers.push(answer);
		log(
			answer === undefined
				? `Part ${index + 1}: not solved`
				: `Part ${index + 1}: ${answer} (${time.toFixed(2)}ms)`,
		);
	}
	return { answers, total };
}

const isAnswer = (value) =>
	typeof value === "bigint" ||
	Number.isFinite(value) ||
	(typeof value === "string" && value.trim() !== "");

async function submit(day, part, answer, context) {
	if (!isAnswer(answer)) {
		throw new UserError(`Nothing to submit: part ${part} returned ${String(answer)}.`);
	}
	if (typeof answer === "number" && !Number.isSafeInteger(answer)) {
		throw new UserError(
			`Not sent: ${answer} is not a whole number JavaScript can hold exactly. Calculate large answers with BigInt.`,
		);
	}
	const value = String(answer);
	const path = join(context.root, "data", "submissions.json");
	const submissions = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
	const key = `${pad(day)}-${part}`;
	const known = submissions[key] ?? { wrong: [] };
	if (known.right !== undefined) {
		throw new UserError(`Not sent: part ${part} is already solved with ${known.right}.`);
	}
	if (known.wrong.includes(value)) {
		throw new UserError(`Not sent: ${value} was already rejected for part ${part}.`);
	}

	const html = await request(
		`/day/${day}/answer`,
		{
			method: "POST",
			// Without this, Bun appends ";charset=UTF-8", and adventofcode.com then
			// redirects to the puzzle page without reading the answer.
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ level: part, answer: value }),
		},
		context,
	);
	const main = html.match(/<main>([\s\S]*)<\/main>/)?.[1] ?? html;
	const reply = main.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
	context.log(reply);

	// Only a verdict is remembered, not "too recently" and the like.
	if (reply.includes("That's the right answer")) known.right = value;
	else if (reply.includes("That's not the right answer")) known.wrong.push(value);
	else return;
	submissions[key] = known;
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, `${JSON.stringify(submissions, null, "\t")}\n`);
}

async function runAll(context) {
	const { root, log } = context;
	const source = join(root, "src");
	const days = (existsSync(source) ? readdirSync(source) : [])
		.filter((file) => /^\d\d\.js$/.test(file))
		.map((file) => Number.parseInt(file, 10))
		.sort((a, b) => a - b);

	let total = 0;
	for (const day of days) {
		if (existsSync(inputPath(day, root))) {
			total += (await runDay(day, context)).total;
		} else {
			log(`Day ${pad(day)}: no input`);
		}
	}
	log(`Total: ${total.toFixed(2)}ms`);
}

function parseDay(value) {
	const day = Number(value);
	if (!Number.isInteger(day) || day < 1 || day > 25) {
		throw new UserError(`Pick a day between 1 and 25.\n${USAGE}`);
	}
	return day;
}

export async function main(argv, options = {}) {
	const context = {
		root: ROOT,
		sessionFile: join(homedir(), ".adventofcode.session"),
		fetch: globalThis.fetch,
		log: console.log,
		write: (chunk) => process.stdout.write(chunk),
		watching: process.execArgv.includes("--watch"),
		testTimeout: 10_000,
		...options,
	};

	try {
		const {
			values,
			positionals: [command, dayArgument],
		} = parseArgs({
			args: argv,
			allowPositionals: true,
			options: { download: { type: "boolean" }, example: { type: "boolean" }, submit: { type: "string" } },
		});

		if (command === "all") {
			await runAll(context);
		} else if (command === "scaffold") {
			const day = parseDay(dayArgument);
			scaffold(day, context);
			if (values.download) await download(day, context);
		} else if (command === "download") {
			await download(parseDay(dayArgument), context);
		} else if (command === "solve") {
			const day = parseDay(dayArgument);
			const part = values.submit;
			if (part !== undefined && part !== "1" && part !== "2") {
				throw new UserError("Choose which part to send: --submit 1 or --submit 2");
			}
			if (part && context.watching) {
				throw new UserError(`Submit without re-run on save: bun solve ${day} --submit ${part}`);
			}
			if (values.example && part) {
				throw new UserError("--example runs on the example and never submits.");
			}
			if (values.example) {
				if (context.watching) {
					await watchFiles([solutionPath(day, context.root), examplePath(day, context.root), examplePath(day, context.root, 2)]);
				}
			} else if (context.watching) {
				await runExampleTests(day, context);
			}
			const { answers } = await runDay(day, context, { example: values.example });
			if (part) await submit(day, part, answers[part - 1], context);
		} else {
			throw new UserError(USAGE);
		}
		return 0;
	} catch (error) {
		// parseArgs errors are typos on the command line.
		if (!(error instanceof UserError) && !error.code?.startsWith("ERR_PARSE_ARGS")) throw error;
		context.log(error.message);
		return 1;
	}
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
