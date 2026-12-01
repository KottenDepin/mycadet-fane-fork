// Regenerate config/bundled-skills/tasks/TOOLS.json from the Zod schemas:
//   cd assistant && bun run scripts/generate-tasks-tools-json.ts && bunx prettier --write src/config/bundled-skills/tasks/TOOLS.json
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { TODO_TOOL_SPECS } from "../src/plugins/defaults/tasks/src/tool-specs.js";
import { toToolInputSchema } from "../src/tools/shared/zod-tool-schema.js";

type Json = Record<string, unknown>;

/**
 * TOOLS.json convention for top-level properties (see
 * `tools/__tests__/tool-schema-drift-harness.ts`): a nullable field is
 * `type: [t, "null"]` rather than Zod's `anyOf`, and `z.int()`'s safe-integer
 * bounds are left out.
 */
function canonicalProp(prop: Json): Json {
  const out: Json = { ...prop };
  if (out.minimum === -(2 ** 53 - 1)) {
    delete out.minimum;
  }
  if (out.maximum === 2 ** 53 - 1) {
    delete out.maximum;
  }
  const anyOf = out.anyOf;
  if (Array.isArray(anyOf) && anyOf.length === 2) {
    const nullIdx = anyOf.findIndex((e) => (e as Json).type === "null");
    if (nullIdx !== -1) {
      const base = canonicalProp(anyOf[1 - nullIdx] as Json);
      delete out.anyOf;
      Object.assign(out, base);
      if (typeof base.type === "string") {
        out.type = [base.type, "null"];
      }
    }
  }
  return out;
}

function inputSchema(schema: Parameters<typeof toToolInputSchema>[0]): Json {
  const json = toToolInputSchema(schema);
  const props = json.properties as Record<string, Json> | undefined;
  if (props) {
    json.properties = Object.fromEntries(
      Object.entries(props).map(([k, v]) => [k, canonicalProp(v)]),
    );
  }
  return json;
}

const tools = TODO_TOOL_SPECS.map((spec) => ({
  name: spec.name,
  description: spec.description,
  category: "tasks",
  risk: spec.risk,
  input_schema: inputSchema(spec.schema),
  executor: `tools/${spec.name.replaceAll("_", "-")}.ts`,
  execution_target: "host",
}));
writeFileSync(
  join(import.meta.dir, "../src/config/bundled-skills/tasks/TOOLS.json"),
  `${JSON.stringify({ version: 1, tools }, null, 2)}\n`,
);
console.log(`wrote ${tools.length} tools`);
