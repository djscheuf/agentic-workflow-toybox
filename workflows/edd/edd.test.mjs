import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv from "ajv";

import { coverageMap, perTestStatus, metrics } from "./lib/eval.mjs";

const WORKFLOW_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(WORKFLOW_DIR, "..", "..");
const load = (rel) => JSON.parse(readFileSync(join(REPO_ROOT, rel), "utf8"));

const ajv = new Ajv({ allErrors: true, strict: true });
const catalogSchema = ajv.compile(load("workflows/edd/schemas/test-cases.schema.json"));

const REAL_CATALOG = ".agents/skills/grade-story-analysis/_tests/test-cases.json";

const sampleCatalog = [
  {
    group: "Happy Path",
    tests: [
      {
        id: "TC-001",
        description: "Any valid output produces a conformant result",
        given: ["Any valid output"],
        when: "the target runs",
        then: ["Result matches schema"],
      },
    ],
  },
  {
    "group": "Rubric",
    "tests": [
      {
        "id": "TC-002",
        "description": "Missing input scores 0",
        "given": ["Missing input"],
        "when": "the target scores the input",
        "then": ["Score is 0", "Reasoning explains the gap"],
      },
      {
        "id": "TC-003",
        "description": "Exemplary input scores 3",
        "given": ["Exemplary input"],
        "when": "the target scores the input",
        "then": ["Score is 3", "No recommendation is needed"],
      },
    ],
  },
];

test("catalog schema: real grade-story-analysis catalog validates (bare array of {group, tests})", () => {
  const catalog = load(REAL_CATALOG);
  assert.ok(Array.isArray(catalog), "catalog root must be a bare array like the yaml standard");
  assert.equal(catalogSchema(catalog), true, ajv.errorsText(catalogSchema.errors));
});

test("catalog schema: wrapped-object form {version, groups} is rejected", () => {
  const wrapped = { version: 1, groups: sampleCatalog };
  assert.equal(catalogSchema(wrapped), false);
});

test("catalog schema: group key is 'group', not 'name'", () => {
  const nameKeyed = [{ name: "Happy Path", tests: sampleCatalog[0].tests }];
  assert.equal(catalogSchema(nameKeyed), false);
});

test("catalog schema: rejects malformed entries", () => {
  const badId = [{ group: "G", tests: [{ ...sampleCatalog[0].tests[0], id: "1TC" }] }];
  const noThen = [{ group: "G", tests: [{ id: "TC-001", description: "d", given: [], when: "w" }] }];
  const emptyTests = [{ group: "G", tests: [] }];
  for (const doc of [badId, noThen, emptyTests]) {
    assert.equal(catalogSchema(doc), false, `expected rejection: ${JSON.stringify(doc).slice(0, 80)}`);
  }
});

test("coverageMap: builds per-TC map from array-form catalog", () => {
  const perTest = {
    "test-a": { name: "A", status: "pass", pass: true, score: 1, covers_test_case_ids: ["TC-001", "TC-002"] },
    "test-b": { name: "B", status: "fail", pass: false, score: 0, covers_test_case_ids: [] },
  };
  const cov = coverageMap(sampleCatalog, perTest);
  assert.deepEqual(cov["TC-001"], [{ slug: "test-a", status: "pass", pass: true }]);
  assert.deepEqual(cov["TC-002"], [{ slug: "test-a", status: "pass", pass: true }]);
  assert.deepEqual(cov["TC-003"], []);
});

test("coverageMap: eval test referencing an unknown TC id does not create catalog entries", () => {
  const perTest = {
    "test-a": { name: "A", status: "pass", pass: true, score: 1, covers_test_case_ids: ["TC-999"] },
  };
  const cov = coverageMap(sampleCatalog, perTest);
  assert.equal(cov["TC-999"], undefined);
  assert.deepEqual(cov["TC-001"], []);
});

test("coverageMap: null catalog yields empty map", () => {
  assert.deepEqual(coverageMap(null, {}), {});
});

test("perTestStatus/metrics: still extract status and counts from a report", () => {
  const report = {
    results: {
      "devin/swe-2": {
        "test-run-tokens": 10,
        tests: {
          "test-a": { name: "A", status: "pass", pass: true, score: 1, covers_test_case_ids: ["TC-001"] },
          "test-b": { name: "B", status: "fail", pass: false, score: 0 },
        },
      },
    },
  };
  const per = perTestStatus(report);
  assert.equal(per["test-a"].covers_test_case_ids[0], "TC-001");
  assert.equal(per["test-b"].covers_test_case_ids.length, 0);
  assert.deepEqual(metrics(per), { total: 2, passing: 1, failing: 1, errors: 0 });
});
