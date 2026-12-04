#!/usr/bin/env node
import fs from "node:fs";

const manifestPath = process.argv[2] ?? "scripts/release-candidate-artifacts.json";
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const required = ["originalWorkflowRunId", "applicationSourceSha", "arm64", "intel", "windows"];
for (const key of required) {
  if (!manifest[key]) throw new Error(`Missing locked provenance field: ${key}`);
}

const expected = {
  original_run_id: String(manifest.originalWorkflowRunId),
  application_source_sha: String(manifest.applicationSourceSha),
  arm_artifact_id: String(manifest.arm64.artifactId),
  intel_artifact_id: String(manifest.intel.artifactId),
  windows_artifact_id: String(manifest.windows.artifactId),
};
const inputs = {
  original_run_id: process.env.INPUT_ORIGINAL_RUN_ID,
  application_source_sha: process.env.INPUT_APPLICATION_SOURCE_SHA,
  arm_artifact_id: process.env.INPUT_ARM_ARTIFACT_ID,
  intel_artifact_id: process.env.INPUT_INTEL_ARTIFACT_ID,
  windows_artifact_id: process.env.INPUT_WINDOWS_ARTIFACT_ID,
};
const eventName = process.env.EVENT_NAME;
if (eventName === "workflow_dispatch") {
  for (const [key, value] of Object.entries(expected)) {
    if (inputs[key] !== value) throw new Error(`Manual input conflicts with locked provenance: ${key}`);
  }
} else if (eventName !== "push") {
  throw new Error(`Unsupported event: ${eventName}`);
}

if (process.env.GITHUB_OUTPUT) {
  for (const [key, value] of Object.entries(expected)) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
}
console.log(JSON.stringify({ event: eventName, ...expected }));
