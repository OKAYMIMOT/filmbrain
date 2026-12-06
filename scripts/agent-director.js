const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");

const repo = path.resolve(__dirname, "..");
const queueFile = path.join(repo, "AGENT_TASKS.json");

const agents = {
  user: "work/user",
  copilot: "work/copilot",
  antigravity: "work/antigravity",
  codex: "work/codex",
};

function readQueue() {
  return JSON.parse(fs.readFileSync(queueFile, "utf8"));
}

function writeQueue(queue) {
  fs.writeFileSync(queueFile, `${JSON.stringify(queue, null, 2)}\n`);
}

function runGit(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function findTask(queue, id) {
  const task = queue.tasks.find((item) => item.id === id);
  if (!task) throw new Error(`Unknown task: ${id}`);
  return task;
}

function saveAndReport(queue) {
  writeQueue(queue);
  runStatus(queue);
}

function runStatus(queue = readQueue()) {
  if (!queue.tasks.length) {
    console.log("No active tasks.");
    return;
  }

  for (const task of queue.tasks) {
    console.log(
      `${task.id} | ${task.status} | ${task.agent || "-"} | ${task.title}`,
    );
  }
}

function addTask(args) {
  if (args.length < 3) {
    throw new Error("Usage: director add <agent> <title> <file> [file...]");
  }

  const [agent, title, ...files] = args;
  if (!agents[agent]) throw new Error(`Unknown agent: ${agent}`);

  const queue = readQueue();
  const number = queue.tasks.length + 1;
  queue.tasks.push({
    id: `task-${String(number).padStart(3, "0")}`,
    title,
    agent,
    branch: agents[agent],
    files,
    status: "queued",
  });
  saveAndReport(queue);
}

function claimTask(args) {
  if (args.length !== 2) {
    throw new Error("Usage: director claim <task-id> <agent>");
  }

  const [id, agent] = args;
  if (!agents[agent]) throw new Error(`Unknown agent: ${agent}`);

  const queue = readQueue();
  const task = findTask(queue, id);
  if (task.status !== "queued") {
    throw new Error(`Task ${id} is ${task.status}, not queued`);
  }

  for (const other of queue.tasks) {
    if (
      (other.status === "claimed" || other.status === "ready") &&
      other.files.some((file) => task.files.includes(file))
    ) {
      throw new Error(
        `File ownership conflict with ${other.id}: ${other.files.join(", ")}`,
      );
    }
  }

  task.agent = agent;
  task.status = "claimed";
  saveAndReport(queue);
}

function setReady(args) {
  if (args.length !== 1) throw new Error("Usage: director ready <task-id>");

  const queue = readQueue();
  const task = findTask(queue, args[0]);
  if (task.status !== "claimed") {
    throw new Error(`Task ${task.id} is ${task.status}, not claimed`);
  }

  task.status = "ready";
  saveAndReport(queue);
}

function integrateTask(args) {
  if (args.length !== 1) {
    throw new Error("Usage: director integrate <task-id>");
  }

  const queue = readQueue();
  const task = findTask(queue, args[0]);
  if (task.status !== "ready") {
    throw new Error(`Task ${task.id} is ${task.status}, not ready`);
  }

  const worktree = path.resolve(repo, "..", "filmbrain-integration");
  runGit(worktree, ["switch", "integration/multi-agent"]);

  try {
    runGit(worktree, [
      "merge",
      "--no-ff",
      task.branch,
      "-m",
      `Integrate ${task.id}: ${task.title}`,
    ]);
  } catch (error) {
    task.status = "blocked";
    task.blocker = "Git merge conflict";
    saveAndReport(queue);
    throw error;
  }

  const test = spawnSync("npm", ["test"], {
    cwd: worktree,
    encoding: "utf8",
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (test.status !== 0) {
    task.status = "blocked";
    task.blocker = "Integration tests failed";
    saveAndReport(queue);
    throw new Error(`Tests failed for ${task.id}`);
  }

  task.status = "integrated";
  delete task.blocker;
  saveAndReport(queue);
}

function main() {
  const [command, ...args] = process.argv.slice(2);

  if (!command || command === "status") {
    runStatus();
    return;
  }

  if (command === "add") addTask(args);
  else if (command === "claim") claimTask(args);
  else if (command === "ready") setReady(args);
  else if (command === "integrate") integrateTask(args);
  else throw new Error(`Unknown command: ${command}`);
}

try {
  main();
} catch (error) {
  console.error(`Director error: ${error.message}`);
  process.exitCode = 1;
}
