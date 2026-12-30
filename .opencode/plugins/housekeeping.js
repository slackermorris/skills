// housekeeping.js — OpenCode plugin for skills housekeeping
//
// Handles two lifecycle events:
//   tool.execute.after  → records the skill's last-used date in ~/.local/state/skills/last-used.json
//   session.idle        → warns about skills not used in over 14 days
//
// Install: copy to ~/.config/opencode/plugins/ (auto-discovered by OpenCode).
// Requires SKILLS_DIR env var pointing to your skills repo (add to ~/.zshrc).
//
// See README for full installation instructions.

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from "fs";
import { join, dirname } from "path";

const THRESHOLD_DAYS = 14;

// Shared with the Claude Code hooks. Kept outside the skills repo so using a
// skill never edits a tracked SKILL.md.
const STATE_FILE = join(process.env.HOME ?? "~", ".local", "state", "skills", "last-used.json");

function getSkillsDir() {
  return process.env.SKILLS_DIR ?? join(process.env.HOME ?? "~", ".config", "opencode", "skills");
}

function readLastUsed() {
  if (!existsSync(STATE_FILE)) return {};
  return JSON.parse(readFileSync(STATE_FILE, "utf8"));
}

function recordLastUsed(skillName, today) {
  const lastUsed = readLastUsed();
  lastUsed[skillName] = today;
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify(lastUsed, null, 2), "utf8");
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function daysSince(dateStr) {
  const then = Date.parse(dateStr);
  if (isNaN(then)) return null;
  return Math.floor((Date.now() - then) / 86_400_000);
}

function getSkillNames() {
  const dir = getSkillsDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((name) => existsSync(join(dir, name, "SKILL.md")));
}

function checkStaleSkills() {
  const missing = [];
  const stale = [];

  const lastUsedBySkill = readLastUsed();

  for (const skillName of getSkillNames()) {
    const lastUsed = lastUsedBySkill[skillName];

    if (!lastUsed) {
      missing.push(skillName);
      continue;
    }

    const age = daysSince(lastUsed);
    if (age !== null && age > THRESHOLD_DAYS) {
      stale.push(`${skillName} (last used: ${lastUsed})`);
    }
  }

  if (stale.length === 0 && missing.length === 0) return;

  const lines = [
    "",
    "╔══════════════════════════════════════════╗",
    "║       Skills Housekeeping Notice        ║",
    "╚══════════════════════════════════════════╝",
  ];

  if (stale.length > 0) {
    lines.push("", `Skills not used in the last ${THRESHOLD_DAYS} days:`);
    for (const s of stale) lines.push(`  • ${s}`);
    lines.push("", "Consider removing these skills or updating their last-used date.");
  }

  if (missing.length > 0) {
    lines.push("", "Skills with no last-used date:");
    for (const s of missing) lines.push(`  • ${s}`);
  }

  lines.push("");
  console.error(lines.join("\n"));
}

// ─── Plugin export ───────────────────────────────────────────────────────────

export const HousekeepingPlugin = async () => {
  return {
    // Update last-used when the skill tool is invoked
    "tool.execute.after": async (input) => {
      if (input.tool !== "skill") return;

      const skillName = input.args?.name;
      if (!skillName) return;

      try {
        recordLastUsed(skillName, todayISO());
      } catch {
        // Non-critical — silently skip
      }
    },

    // Check for stale skills when the session goes idle
    event: async ({ event }) => {
      if (event.type === "session.idle") {
        try {
          checkStaleSkills();
        } catch {
          // Non-critical — silently skip
        }
      }
    },
  };
};
