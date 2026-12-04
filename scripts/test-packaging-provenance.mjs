#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const script = path.join(path.dirname(new URL(import.meta.url).pathname), "resolve-packaging-provenance.mjs");
const manifest = path.join(path.dirname(script), "release-candidate-artifacts.json");
const expected = {
  original_run_id: "47271149480",
  application_source_sha: "a005997b06a3dcce1376f38999418452fb06f734",
  arm_artifact_id: "15811668791",
  intel_artifact_id: "15811794901",
  windows_artifact_id: "15812046692",
};

function run(event, overrides = {}) {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), "nd-provenance-test-"));
  const outputFile = path.join(output, "result");
  const result = spawnSync(process.execPath, [script, manifest], {
    encoding: "utf8",
    env: { ...process.env, EVENT_NAME: event, GITHUB_OUTPUT: outputFile, ...overrides },
  });
  return { result, output: fs.existsSync(outputFile) ? fs.readFileSync(outputFile, "utf8") : "" };
}

const push = run("push");
assert.equal(push.result.status, 0);
for (const [key, value] of Object.entries(expected)) assert.match(push.output, new RegExp(`^${key}=${value}$`, "m"));

const manual = run("workflow_dispatch", {
  INPUT_ORIGINAL_RUN_ID: expected.original_run_id,
  INPUT_APPLICATION_SOURCE_SHA: expected.application_source_sha,
  INPUT_ARM_ARTIFACT_ID: expected.arm_artifact_id,
  INPUT_INTEL_ARTIFACT_ID: expected.intel_artifact_id,
  INPUT_WINDOWS_ARTIFACT_ID: expected.windows_artifact_id,
});
assert.equal(manual.result.status, 0);

const conflict = run("workflow_dispatch", { ...Object.fromEntries(Object.entries(expected).map(([key, value]) => [`INPUT_${key.toUpperCase()}`, value])), INPUT_ARM_ARTIFACT_ID: "wrong" });
assert.notEqual(conflict.result.status, 0);
assert.match(conflict.result.stderr, /Manual input conflicts/);
console.log("packaging provenance resolution: PASS");
