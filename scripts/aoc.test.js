import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
	closeSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { main, readExample, readInput } from "./aoc.js";

// Every test runs in a temp folder with a fake fetch: nothing reaches adventofcode.com.
let root;
let requests;
let printed;
let response;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "aoc-"));
	requests = [];
	printed = "";
	response = () => new Response("1\n2\n3\n");
	write("session", "session=secret123\n");
	write("package.json", JSON.stringify({ aoc: { year: 2026 } }));
	git("init", "-q");
	git("remote", "add", "origin", "https://github.com/octocat/my-aoc.git");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (...args) => runWith({}, ...args);
const runWith = (options, ...args) =>
	main(args, {
		watching: false,
		root,
		sessionFile: join(root, "session"),
		fetch: async (url, options) => {
			requests.push({ url, ...options });
			return response();
		},
		log: (line) => {
			printed += `${line}\n`;
		},
		write: (chunk) => {
			printed += chunk;
		},
		...options,
	});

const git = (...args) => execFileSync("git", ["-C", root, ...args]);
const read = (path) => readFileSync(join(root, path), "utf8");
const has = (path) => existsSync(join(root, path));
const output = () => printed;
function write(path, content) {
	mkdirSync(dirname(join(root, path)), { recursive: true });
	writeFileSync(join(root, path), content);
}

// Dynamic imports are cached per path; each temp root gives a fresh module.
const solution = (day, one, two = "undefined") =>
	write(
		`src/${day}.js`,
		`export function partOne(input) { return ${one}; }
export function partTwo(input) { return ${two}; }
`,
	);

function copyScripts() {
	mkdirSync(join(root, "scripts"), { recursive: true });
	for (const file of readdirSync(import.meta.dir)) {
		if (!file.endsWith(".test.js")) {
			copyFileSync(join(import.meta.dir, file), join(root, "scripts", file));
		}
	}
}

describe("the scaffolded example test", () => {
	beforeEach(async () => {
		await run("scaffold", "1");
		copyScripts();
		write("data/examples/01.txt", "abc\n");
	});

	const exampleTests = () => {
		const result = spawnSync(process.execPath, ["test", "./src/01.test.js"], {
			cwd: root,
			encoding: "utf8",
		});
		return `${result.stdout}${result.stderr}`.replace(/\x1b\[[0-9;]*m/g, "");
	};
	const expectAnswers = (one, two) =>
		write(
			"src/01.test.js",
			read("src/01.test.js").replace(
				"partOne: undefined, partTwo: undefined",
				`partOne: ${one}, partTwo: ${two}`,
			),
		);

	test("is skipped, not passed, until an answer is filled in", () => {
		expect(exampleTests()).toMatch(/0 pass\s+2 skip\s+0 fail/);
	});

	test("checks only the parts with an answer, async ones too", () => {
		solution("01", "Promise.resolve(input.length)");
		expectAnswers(3, "undefined");
		expect(exampleTests()).toMatch(/1 pass\s+1 skip\s+0 fail/);
	});

	test("fails on a wrong answer", () => {
		solution("01", "input.length");
		expectAnswers(4, "undefined");
		expect(exampleTests()).toMatch(/0 pass\s+1 skip\s+1 fail/);
	});
});

describe("scaffold", () => {
	test("creates the solution, its test and two empty examples", async () => {
		expect(await run("scaffold", "1")).toBe(0);
		expect(read("src/01.js")).toContain("export function partOne(input)");
		expect(read("src/01.js")).toContain("export function partTwo(input)");
		expect(read("src/01.test.js")).toContain('from "./01.js"');
		expect(read("src/01.test.js")).toContain("await partOne(readExample(1))");
		expect(read("src/01.test.js")).toContain("await partTwo(readExample(1, 2))");
		expect(read("data/examples/01.txt")).toBe("");
		expect(read("data/examples/01-2.txt")).toBe("");
		expect(has("data/inputs/01.txt")).toBe(false);
		expect(requests).toHaveLength(0);
	});

	test("never overwrites existing work", async () => {
		write("src/01.js", "my solution");
		write("data/examples/01.txt", "my example");
		write("data/examples/01-2.txt", "my second example");
		await run("scaffold", "1");
		expect(read("src/01.js")).toBe("my solution");
		expect(read("data/examples/01.txt")).toBe("my example");
		expect(read("data/examples/01-2.txt")).toBe("my second example");
	});

	test("--download also fetches the input", async () => {
		expect(await run("scaffold", "1", "--download")).toBe(0);
		expect(has("src/01.js")).toBe(true);
		expect(read("data/inputs/01.txt")).toBe("1\n2\n3\n");
	});

	test.each(["0", "26", "abc", "1.5"])("rejects day %s", async (day) => {
		expect(await run("scaffold", day)).toBe(1);
		expect(output()).toContain("between 1 and 25");
		expect(has("src")).toBe(false);
	});
});

describe("download", () => {
	test("sends the session cookie and identifies itself", async () => {
		expect(await run("download", "5")).toBe(0);
		expect(requests[0].url).toBe("https://adventofcode.com/2026/day/5/input");
		expect(requests[0].headers.Cookie).toBe("session=secret123");
		expect(requests[0].redirect).toBe("manual");
		expect(read("data/inputs/05.txt")).toBe("1\n2\n3\n");
	});

	test("fetches each input only once", async () => {
		await run("download", "1");
		await run("download", "1");
		expect(requests).toHaveLength(1);
	});

	test("saves nothing when the server refuses", async () => {
		response = () =>
			new Response("Please don't repeatedly request this endpoint", {
				status: 404,
			});
		expect(await run("download", "1")).toBe(1);
		expect(output()).toContain("404");
		expect(output()).toContain("Please don't repeatedly");
		expect(has("data/inputs/01.txt")).toBe(false);
	});

	test("explains a missing session file without sending a request", async () => {
		rmSync(join(root, "session"));
		expect(await run("download", "1")).toBe(1);
		expect(output()).toContain("session cookie");
		expect(requests).toHaveLength(0);
	});
});

describe("identity sent to adventofcode.com", () => {
	test.each([
		"https://github.com/octocat/my-aoc.git",
		"https://octocat:ghp_token@github.com/octocat/my-aoc",
		"git@github.com:octocat/my-aoc.git",
		"ssh://git@github.com:22/octocat/my-aoc.git/",
	])("is the origin repository for %s", async (remote) => {
		git("remote", "set-url", "origin", remote);
		await run("download", "1");
		expect(requests[0].headers["User-Agent"]).toBe(
			"github.com/octocat/my-aoc (scripts/aoc.js)",
		);
	});

	test.each([
		"/Users/someone/repos/my-aoc",
		"../my-aoc",
		"file:///Users/someone/my-aoc",
	])("never sends the local path %s", async (remote) => {
		git("remote", "set-url", "origin", remote);
		expect(await run("download", "1")).toBe(1);
		expect(output()).toContain("git remote");
		expect(requests).toHaveLength(0);
	});

	test.each(["git@gh-work:octocat/my-aoc.git", "gh-work:octocat/my-aoc.git"])(
		"explains how to fix an origin like %s",
		async (remote) => {
			git("remote", "set-url", "origin", remote);
			expect(await run("download", "1")).toBe(1);
			expect(output()).toContain(
				"git remote set-url origin https://github.com/<you>/<repo>.git",
			);
			expect(output()).not.toContain("git remote add");
			expect(requests).toHaveLength(0);
		},
	);

	test("is required: without an origin nothing is sent", async () => {
		git("remote", "remove", "origin");
		expect(await run("download", "1")).toBe(1);
		expect(output()).toContain("git remote add origin");
		expect(requests).toHaveLength(0);
	});
});

describe("puzzle year", () => {
	test("comes from package.json", async () => {
		write("package.json", JSON.stringify({ aoc: { year: 2025 } }));
		await run("download", "1");
		solution("01", "11");
		await run("solve", "1", "--submit", "1");
		expect(requests.map((request) => request.url)).toEqual([
			"https://adventofcode.com/2025/day/1/input",
			"https://adventofcode.com/2025/day/1/answer",
		]);
	});

	test("must be set before anything is sent", async () => {
		write("package.json", "{}");
		expect(await run("download", "1")).toBe(1);
		expect(output()).toContain("package.json");
		expect(requests).toHaveLength(0);
	});
});

describe("reading data", () => {
	test("drops trailing newlines but keeps meaningful spaces", () => {
		write("data/inputs/01.txt", "  1 2  \r\n 3\n\n");
		expect(readInput(1, root)).toBe("  1 2  \n 3");
	});

	test("reads a part's own example once it has content", () => {
		write("data/examples/01.txt", "a\n");
		write("data/examples/01-2.txt", "b\n");
		expect(readExample(1, undefined, root)).toBe("a");
		expect(readExample(1, 2, root)).toBe("b");
	});

	test.each([undefined, "", "\n\n"])(
		"falls back to the main example while the part's own is %p",
		(own) => {
			write("data/examples/01.txt", "a\n");
			if (own !== undefined) write("data/examples/01-2.txt", own);
			expect(readExample(1, 2, root)).toBe("a");
		},
	);
});

describe("solve", () => {
	test("prints both answers with timings", async () => {
		write("data/inputs/01.txt", "1\n2\n3\n");
		solution("01", "input.split('\\n').length", "10n ** 20n");
		expect(await run("solve", "1")).toBe(0);
		expect(output()).toMatch(/Part 1: 3 \(\d+\.\d\dms\)/);
		expect(output()).toMatch(/Part 2: 100000000000000000000 \(/);
		expect(requests).toHaveLength(0);
	});

	test("marks a part without an answer as not solved", async () => {
		write("data/inputs/01.txt", "x");
		solution("01", "7");
		await run("solve", "1");
		expect(output()).toContain("Part 2: not solved");
	});

	test("says how to fix a missing solution or input", async () => {
		expect(await run("solve", "1")).toBe(1);
		expect(output()).toContain("bun scaffold 1");
		solution("01", "7");
		expect(await run("solve", "1")).toBe(1);
		expect(output()).toContain("bun download 1");
	});

	test("lets errors in a solution surface with their stack", async () => {
		write("data/inputs/01.txt", "x");
		solution("01", "input.nope()");
		await expect(run("solve", "1")).rejects.toThrow(TypeError);
	});
});

describe("watch", () => {
	const exampleTest = (body) =>
		write(
			"src/01.test.js",
			`import { expect, test } from "bun:test";
test("example check", () => { ${body} });
`,
		);
	const solveWatching = (options) =>
		runWith({ watching: true, ...options }, "solve", "1");

	beforeEach(() => {
		write("data/inputs/01.txt", "x");
		solution("01", "'real answer'");
	});

	test("runs the example tests first, then the real input", async () => {
		exampleTest("expect(1).toBe(2)");
		expect(await solveWatching()).toBe(0);
		expect(output()).toMatch(/Expected: 2[\s\S]*1 fail[\s\S]*Part 1: real answer/);
	});

	test("shows all of a large output", async () => {
		exampleTest(
			`for (let i = 0; i < 20000; i++) console.log("debug".repeat(20)); console.log("last line")`,
		);
		await solveWatching();
		expect(output()).toContain("last line");
		expect(output()).toContain("1 pass");
	});

	test("shows output while the tests are still running", async () => {
		exampleTest(`console.log("before the loop"); while (true) {}`);
		const start = performance.now();
		let shownAfter = Number.POSITIVE_INFINITY;
		await solveWatching({
			testTimeout: 1500,
			write: (chunk) => {
				if (String(chunk).includes("before the loop")) {
					shownAfter = Math.min(shownAfter, performance.now() - start);
				}
			},
		});
		expect(shownAfter).toBeLessThan(1400);
	});

	test("plain solve runs no tests", async () => {
		exampleTest("expect(1).toBe(2)");
		await run("solve", "1");
		expect(output()).not.toContain("example check");
		expect(output()).not.toContain("fail");
	});

	test("just solves a day without a test file", async () => {
		expect(await solveWatching()).toBe(0);
		expect(output()).toContain("Part 1: real answer");
		expect(output()).not.toContain("bun test");
	});

	test("stops an example test that never ends", async () => {
		exampleTest("while (true) {}");
		expect(await solveWatching({ testTimeout: 500 })).toBe(0);
		expect(output()).toContain("stopped after 0.5s");
		expect(output()).toContain("Part 1: real answer");
	});

	// The real command on a scaffolded day, in a copy of the scripts.
	async function startWatcher(...extra) {
		await run("scaffold", "1");
		copyScripts();
		const out = openSync(join(root, "watch.log"), "a");
		const watcher = spawn(
			process.execPath,
			["--watch", "scripts/aoc.js", "solve", "1", ...extra],
			{ cwd: root, stdio: ["ignore", out, out] },
		);
		let seen = 0;
		return {
			// Waits for the next complete run and returns only its output.
			nextRun: async () => {
				for (let waited = 0; waited < 8000; waited += 50) {
					const text = read("watch.log").slice(seen);
					if (/Part 2: .*\n/.test(text)) {
						seen += text.length;
						return text;
					}
					await Bun.sleep(50);
				}
				throw new Error(`no new run:\n${read("watch.log")}`);
			},
			stop: () => {
				watcher.kill();
				closeSync(out);
			},
		};
	}

	test("re-runs when an expected value or an example changes", async () => {
		solution("01", "input", "input");
		write("data/examples/01.txt", "aaa\n");
		const { nextRun, stop } = await startWatcher();
		try {
			expect(await nextRun()).toContain("2 skip");
			write(
				"src/01.test.js",
				read("src/01.test.js").replace(
					"partOne: undefined, partTwo: undefined",
					'partOne: "aaa", partTwo: "aaa"',
				),
			);
			expect(await nextRun()).toContain("2 pass");
			write("data/examples/01-2.txt", "bbb\n");
			const third = await nextRun();
			expect(third).toContain('Received: "bbb"');
			expect(third).toContain("1 pass");
		} finally {
			stop();
		}
	}, 30_000);

	test("sees a fix saved while an example test is stuck", async () => {
		// Loops on the empty example, not on the real input.
		solution("01", "(() => { while (input === '') {} })()");
		write(
			"src/01.test.js",
			`import { test } from "bun:test";
import { partOne } from "./01.js";
test("example check", () => { partOne(""); });
`,
		);
		const { nextRun, stop } = await startWatcher();
		try {
			await Bun.sleep(1000);
			// Still inside the example test: nothing ran on the real input.
			expect(read("watch.log")).not.toContain("Part 1:");
			solution("01", "'fixed'");
			// Well before the 10s limit of the stuck run.
			const text = await nextRun();
			expect(text).toContain("Part 1: fixed");
			expect(text).not.toContain("stopped after");
		} finally {
			stop();
		}
	}, 30_000);

	test("with --example, re-runs when an example changes", async () => {
		solution("01", "input", "input");
		write("data/examples/01.txt", "aaa\n");
		const { nextRun, stop } = await startWatcher("--example");
		try {
			expect(await nextRun()).toContain("Part 1: aaa");
			write("data/examples/01.txt", "bbb\n");
			expect(await nextRun()).toContain("Part 1: bbb");
			write("data/examples/01-2.txt", "ccc\n");
			const third = await nextRun();
			expect(third).toContain("Part 1: bbb");
			expect(third).toContain("Part 2: ccc");
		} finally {
			stop();
		}
	}, 30_000);
});

describe("solve --example", () => {
	beforeEach(() => {
		write("data/examples/01.txt", "ex\n");
		solution("01", "input", "input");
	});

	test("runs both parts on the example, without needing the real input", async () => {
		expect(has("data/inputs/01.txt")).toBe(false);
		expect(await run("solve", "1", "--example")).toBe(0);
		expect(output()).toContain("Day 01 (example)");
		expect(output()).toMatch(/Part 1: ex \(/);
		expect(output()).toMatch(/Part 2: ex \(/);
		expect(requests).toHaveLength(0);
	});

	test("leaves the real input alone", async () => {
		write("data/inputs/01.txt", "real");
		await run("solve", "1", "--example");
		expect(output()).toMatch(/Part 1: ex \(/);
		expect(output()).not.toContain("real");
	});

	test("runs part two on its own example once that has content", async () => {
		write("data/examples/01-2.txt", "ex2\n");
		await run("solve", "1", "--example");
		expect(output()).toMatch(/Part 1: ex \(/);
		expect(output()).toMatch(/Part 2: ex2 \(/);
	});

	test("asks for the example when there is none yet", async () => {
		write("data/examples/01.txt", "\n");
		expect(await run("solve", "1", "--example")).toBe(1);
		expect(output()).toContain("data/examples/01.txt");
		rmSync(join(root, "data/examples/01.txt"));
		expect(await run("solve", "1", "--example")).toBe(1);
		expect(output()).toContain("No example yet");
	});

	test("never submits", async () => {
		expect(await run("solve", "1", "--example", "--submit", "1")).toBe(1);
		expect(output()).toContain("never submits");
		expect(output()).not.toContain("Part 1");
		expect(requests).toHaveLength(0);
	});

	test("under watch, skips the example tests", async () => {
		write(
			"src/01.test.js",
			'import { expect, test } from "bun:test";\ntest("example check", () => expect(1).toBe(2));\n',
		);
		expect(await runWith({ watching: true }, "solve", "1", "--example")).toBe(0);
		expect(output()).toMatch(/Part 1: ex \(/);
		expect(output()).not.toContain("fail");
	});
});

describe("submit", () => {
	beforeEach(() => {
		write("data/inputs/01.txt", "x");
		response = () =>
			new Response(
				"<html><main>\n<article><p>That's the <em>right</em> answer!</p></article>\n</main></html>",
			);
	});

	test("posts only the chosen part and prints the reply", async () => {
		solution("01", "11", "22");
		expect(await run("solve", "1", "--submit", "2")).toBe(0);
		expect(requests).toHaveLength(1);
		expect(requests[0].url).toBe("https://adventofcode.com/2026/day/1/answer");
		expect(requests[0].method).toBe("POST");
		expect(String(requests[0].body)).toBe("level=2&answer=22");
		expect(output()).toContain("That's the right answer!");
	});

	test("declares the form type without a charset, or the answer is ignored", async () => {
		solution("01", "11");
		await run("solve", "1", "--submit", "1");
		// Build the request as fetch would, including headers it adds by itself.
		const sent = new Request(requests[0].url, requests[0]);
		expect(sent.headers.get("content-type")).toBe(
			"application/x-www-form-urlencoded",
		);
	});

	test.each(["undefined", "null", "NaN", "Infinity", "''", "({})"])(
		"refuses to send %s",
		async (value) => {
			solution("01", value);
			expect(await run("solve", "1", "--submit", "1")).toBe(1);
			expect(output()).toContain("Nothing to submit");
			expect(requests).toHaveLength(0);
		},
	);

	test.each(["2 ** 60", "1e21", "1.5"])(
		"refuses to send %s, which is not an exact whole number",
		async (value) => {
			solution("01", value);
			expect(await run("solve", "1", "--submit", "1")).toBe(1);
			expect(output()).toContain("BigInt");
			expect(requests).toHaveLength(0);
		},
	);

	test("sends a large exact answer calculated with BigInt", async () => {
		solution("01", "2n ** 60n");
		expect(await run("solve", "1", "--submit", "1")).toBe(0);
		expect(String(requests[0].body)).toBe("level=1&answer=1152921504606846976");
	});

	test("refuses while re-running on save, so edits never send answers", async () => {
		solution("01", "11");
		const code = await runWith({ watching: true }, "solve", "1", "--submit", "1");
		expect(code).toBe(1);
		expect(output()).toContain("bun solve 1 --submit 1");
		expect(requests).toHaveLength(0);
	});

	test("rejects a part other than 1 or 2 before running", async () => {
		solution("01", "11");
		expect(await run("solve", "1", "--submit", "3")).toBe(1);
		expect(output()).toContain("--submit 1");
		expect(requests).toHaveLength(0);
	});

	test("reports a redirect as a session problem", async () => {
		solution("01", "11");
		response = () => new Response("", { status: 302 });
		expect(await run("solve", "1", "--submit", "1")).toBe(1);
		expect(output()).toContain("302");
	});
});

describe("remembering submissions", () => {
	const reply = (text) => () => new Response(`<main><p>${text}</p></main>`);
	const send = (day = "1", part = "1") => run("solve", day, "--submit", part);
	const answer = (value, day = "01") => write(`data/inputs/${day}.txt`, value);

	beforeEach(() => {
		solution("01", "input", "input");
		answer("999");
	});

	test("does not resend a rejected answer", async () => {
		response = reply("That's not the right answer; your answer is too high.");
		await send();
		expect(await send()).toBe(1);
		expect(output()).toContain("Not sent: 999 was already rejected");
		expect(requests).toHaveLength(1);
	});

	test("still sends a different answer", async () => {
		response = reply("That's not the right answer.");
		await send();
		answer("998");
		await send();
		expect(requests).toHaveLength(2);
		expect(JSON.parse(read("data/submissions.json"))).toEqual({
			"01-1": { wrong: ["999", "998"] },
		});
	});

	test("sends nothing more once a part is solved", async () => {
		response = reply("That's the right answer!");
		await send();
		answer("1000");
		expect(await send()).toBe(1);
		expect(output()).toContain("Not sent: part 1 is already solved with 999");
		expect(requests).toHaveLength(1);
	});

	test("keeps parts and days apart", async () => {
		solution("02", "input");
		answer("999", "02");
		response = reply("That's not the right answer.");
		await send("1", "1");
		await send("1", "2");
		await send("2", "1");
		expect(requests).toHaveLength(3);
	});

	test.each([
		"You gave an answer too recently",
		"You don't seem to be solving the right level.",
	])("records nothing for: %s", async (text) => {
		response = reply(text);
		await send();
		await send();
		expect(requests).toHaveLength(2);
		expect(has("data/submissions.json")).toBe(false);
	});
});

describe("all", () => {
	test("runs every day in order and skips days without input", async () => {
		solution("02", "22");
		solution("01", "11");
		solution("03", "33");
		write("src/01.test.js", "");
		write("data/inputs/01.txt", "x");
		write("data/inputs/02.txt", "x");
		expect(await run("all")).toBe(0);
		expect(output()).toMatch(
			/Day 01[\s\S]*11[\s\S]*Day 02[\s\S]*22[\s\S]*Day 03[\s\S]*no input[\s\S]*Total: \d+\.\d\dms/,
		);
	});
});

test("shows usage for an unknown command", async () => {
	expect(await run("nope")).toBe(1);
	expect(output()).toContain("Usage");
});
