// Preloaded into the example tests that `bun watch` runs. `bun test` cannot
// interrupt an endless loop, so this thread ends the process instead.
new Worker(
	`data:text/javascript,setTimeout(() => process.kill(process.pid, "SIGKILL"), ${Number(process.env.AOC_TEST_TIMEOUT)})`,
).unref();
