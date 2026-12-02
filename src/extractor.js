export const MUTATION_TOOLS = new Set([
  "edit",
  "write",
  "apply_patch",
  "str_replace_editor",
  "ast_edit",
  "delete",
  "rename",
]);

const STR_REPLACE_WRITE_COMMANDS = new Set(["create", "str_replace", "insert", "undo_edit"]);

function pushPath(list, value) {
  if (typeof value !== "string") return;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "/dev/null") return;
  if (!list.includes(trimmed)) list.push(trimmed);
}

function readFileFields(entry, keys) {
  const out = [];
  for (const key of keys) {
    const value = entry?.[key];
    if (typeof value === "string") pushPath(out, value);
  }
  return out;
}

function parsePatchPaths(input) {
  const targets = [];
  if (typeof input !== "string" || !input) return targets;

  const headerPattern = /^\*\*\* (?:Update|Add|Delete) File:[ \t]*(.+)$/gm;
  for (const match of input.matchAll(headerPattern)) pushPath(targets, match[1]);

  const movePattern = /^\*\*\* Move to:[ \t]*(.+)$/gm;
  for (const match of input.matchAll(movePattern)) pushPath(targets, match[1]);

  const diffPattern = /^\+\+\+[ \t]+(.+)$/gm;
  for (const match of input.matchAll(diffPattern)) {
    let file = match[1].split("\t")[0].trim();
    if (!file || file === "/dev/null") continue;
    if (file.startsWith("b/")) file = file.slice(2);
    pushPath(targets, file);
  }

  return targets;
}

export function extractMutationTargets(toolName, args) {
  const operation = toolName;
  const targets = [];
  if (!args || typeof args !== "object") return { targets, operation };

  switch (toolName) {
    case "edit": {
      for (const path of readFileFields(args, ["file_path", "path"])) pushPath(targets, path);
      if (Array.isArray(args.edits)) {
        for (const entry of args.edits) {
          for (const path of readFileFields(entry, ["path", "file_path"])) pushPath(targets, path);
        }
      }
      break;
    }

    case "write": {
      for (const path of readFileFields(args, ["file_path", "path"])) pushPath(targets, path);
      break;
    }

    case "apply_patch": {
      for (const path of parsePatchPaths(args.input)) pushPath(targets, path);
      break;
    }

    case "str_replace_editor": {
      if (STR_REPLACE_WRITE_COMMANDS.has(args.command)) {
        for (const path of readFileFields(args, ["path", "file_path"])) pushPath(targets, path);
      }
      break;
    }

    case "ast_edit": {
      for (const path of readFileFields(args, ["path", "file_path"])) pushPath(targets, path);
      break;
    }

    case "delete": {
      if (Array.isArray(args.paths)) {
        for (const entry of args.paths) pushPath(targets, entry);
      }
      break;
    }

    case "rename": {
      if (Array.isArray(args.renames)) {
        for (const entry of args.renames) {
          pushPath(targets, entry?.from);
          pushPath(targets, entry?.to);
        }
      }
      break;
    }

    default:
      break;
  }

  return { targets, operation };
}
