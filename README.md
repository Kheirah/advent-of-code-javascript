# Advent of Code in JavaScript: a template

A template for solving [Advent of Code](https://adventofcode.com/) in JavaScript with [Bun](https://bun.sh/): scaffold, download, solve and submit. No dependencies.

## Setup

You need Bun (tested with 1.3.14) and git.

1. Click **Use this template** on GitHub and clone your new repository.
2. Set the puzzle year in `package.json` under `aoc.year`.
3. Log in to adventofcode.com. In your browser's developer tools, open the cookies and copy the value of `session`.
4. Save it in `~/.adventofcode.session`. On macOS, with the value copied:

   ```sh
   pbpaste > ~/.adventofcode.session && chmod 600 ~/.adventofcode.session
   ```

There is nothing to install.

## A day

```sh
bun scaffold 1 --download    # create the files and fetch your input
```

Paste the puzzle's example into `data/examples/01.txt`, put its answers at the top of `src/01.test.js` (a part without one is skipped), and write your solution in `src/01.js`. If part two shows a different example, paste it into `data/examples/01-2.txt`: part two's test reads that file, and `01.txt` while it is empty.

```sh
bun test 01                  # check against the example
bun watch 1                  # example tests, then your input, again on every save
bun solve 1 --example        # only the example: your logs, no expected answers needed
bun solve 1                  # run once, with timings
bun solve 1 --submit 1       # send the answer for part 1
git add -A && git commit -m "day 1" && git push
```

| Command | What it does |
|---|---|
| `bun scaffold <day> [--download]` | Creates the solution, the test and two example files. Existing files are kept. |
| `bun download <day>` | Fetches your input, once. |
| `bun solve <day> [--example \| --submit 1\|2]` | Runs both parts, then optionally sends one answer. With `--example`, runs them on the example instead of your input; that never submits. |
| `bun watch <day>` | Runs the day's example tests, then both parts, again on every save. Tests still running after 10 seconds are stopped. With `--example`, runs on the example only, without the tests. It never submits. |
| `bun all` | Runs every day that has a solution. |
| `bun test` | Runs the example tests and the tests for the script. |

`partOne` and `partTwo` receive the whole input as a string, without trailing newlines.

## Your input stays on your machine

Advent of Code asks you [not to publish puzzle text or inputs](https://adventofcode.com/about). Git therefore ignores `data/`, which holds your inputs, the examples and your submission history. On another computer or checkout, download the input and paste the example again.

## What is sent to adventofcode.com

Requests happen only for `download`, `--download` and `--submit`. Each one carries:

- your session cookie;
- a `User-Agent` naming the repository in your `origin` remote, such as `github.com/you/your-repo`, because Advent of Code asks automated tools to say who is running them. Credentials in the URL are removed. This applies to private repositories too.

Without a usable `origin`, nothing is sent.

Each input is downloaded only once. Verdicts are remembered in `data/submissions.json`, so a rejected answer is not sent twice, and nothing more is sent for a solved part.

## Credits

The workflow follows [fspoettel/advent-of-code-rust](https://github.com/fspoettel/advent-of-code-rust).

This project is not affiliated with Advent of Code. Advent of Code is a registered trademark in the United States.

## License

[MIT](LICENSE)
