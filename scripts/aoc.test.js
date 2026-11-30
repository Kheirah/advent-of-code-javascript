import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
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
let lines;
let response;

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "aoc-"));
	requests = [];
	lines = [];
	response = () => new Response("1\n2\n3\n");
	write("session", "session=secret123\n");
	write("package.json", JSON.stringify({ aoc: { year: 2026 } }));
	git("init", "-q");
	git("remote", "add", "origin", "https://github.com/octocat/my-aoc.git");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (...args) =>
	main(args, {
		root,
		sessionFile: join(root, "session"),
		fetch: async (url, options) => {
			requests.push({ url, ...options });
			return response();
		},
		log: (line) => lines.push(line),
	});

const git = (...args) => execFileSync("git", ["-C", root, ...args]);
const read = (path) => readFileSync(join(root, path), "utf8");
const has = (path) => existsSync(join(root, path));
const output = () => lines.join("\n");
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

describe("scaffold", () => {
	test("creates the solution, its test and an empty example", async () => {
		expect(await run("scaffold", "1")).toBe(0);
		expect(read("src/01.js")).toContain("export function partOne(input)");
		expect(read("src/01.js")).toContain("export function partTwo(input)");
		expect(read("src/01.test.js")).toContain('from "./01.js"');
		expect(read("src/01.test.js")).toContain("readExample(1)");
		expect(read("data/examples/01.txt")).toBe("");
		expect(has("data/inputs/01.txt")).toBe(false);
		expect(requests).toHaveLength(0);
	});

	test("never overwrites existing work", async () => {
		write("src/01.js", "my solution");
		write("data/examples/01.txt", "my example");
		await run("scaffold", "1");
		expect(read("src/01.js")).toBe("my solution");
		expect(read("data/examples/01.txt")).toBe("my example");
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

	test("is required: without an origin nothing is sent", async () => {
		git("remote", "remove", "origin");
		expect(await run("download", "1")).toBe(1);
		expect(output()).toContain("git remote");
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

	test("reads the example, or a separate one for a part", () => {
		write("data/examples/01.txt", "a\n");
		write("data/examples/01-2.txt", "b\n");
		expect(readExample(1, undefined, root)).toBe("a");
		expect(readExample(1, 2, root)).toBe("b");
	});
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

	test.each(["undefined", "null", "NaN", "Infinity", "''", "({})"])(
		"refuses to send %s",
		async (value) => {
			solution("01", value);
			expect(await run("solve", "1", "--submit", "1")).toBe(1);
			expect(output()).toContain("Nothing to submit");
			expect(requests).toHaveLength(0);
		},
	);

	test("refuses while re-running on save, so edits never send answers", async () => {
		solution("01", "11");
		const code = await main(["solve", "1", "--submit", "1"], {
			root,
			watching: true,
			fetch: () => requests.push("sent"),
			sessionFile: join(root, "session"),
			log: (line) => lines.push(line),
		});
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
