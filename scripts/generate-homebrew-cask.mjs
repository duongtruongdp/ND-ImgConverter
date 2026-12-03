import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = 'duongtruongdp/ND-ImgConverter';

const rejectPlaceholder = (value, label) => {
  if (!value || /REPLACE|TODO|TBD|PLACEHOLDER|example\.com|<[^>]+>/i.test(value)) throw new Error(`${label} is unresolved.`);
};

const validateVersion = (value) => {
  rejectPlaceholder(value, 'Version');
  if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error('Version must be a stable semantic version without a prerelease suffix.');
  return value;
};

const validateAsset = (value, version, label) => {
  rejectPlaceholder(value, label);
  let url;
  try { url = new URL(value); } catch { throw new Error(`${label} must be a valid URL.`); }
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || !url.pathname.startsWith(`/${repository}/releases/download/v${version}/`) || url.username || url.password) {
    throw new Error(`${label} must be an immutable official GitHub release asset URL for v${version}.`);
  }
  return value;
};

const validateSha = (value, label) => {
  rejectPlaceholder(value, label);
  if (!/^[0-9a-f]{64}$/i.test(value)) throw new Error(`${label} must be a 64-character SHA-256 value.`);
  return value.toLowerCase();
};

export const generateCask = ({ version, armUrl, armSha256, intelUrl, intelSha256 }) => {
  const stableVersion = validateVersion(version);
  const values = {
    armUrl: validateAsset(armUrl, stableVersion, 'ARM64 URL'),
    armSha256: validateSha(armSha256, 'ARM64 SHA-256'),
    intelUrl: validateAsset(intelUrl, stableVersion, 'Intel URL'),
    intelSha256: validateSha(intelSha256, 'Intel SHA-256'),
  };
  return [
    'cask "nd-image-converter" do',
    `  version "${stableVersion}"`,
    `  sha256 arm: "${values.armSha256}", intel: "${values.intelSha256}"`,
    '',
    `  url arm: "${values.armUrl}", intel: "${values.intelUrl}"`,
    '  name "ND Image Converter"',
    '  desc "Offline media conversion toolkit for creators"',
    `  homepage "https://github.com/${repository}"`,
    '',
    '  depends_on macos: ">= :monterey"',
    '',
    '  app "ND Image Converter.app"',
    'end',
    '',
  ].join('\n');
};

const parseArgs = (args) => {
  const values = {};
  for (let index = 0; index < args.length; index += 1) {
    const key = args[index];
    if (!key.startsWith('--') || args[index + 1] === undefined) throw new Error(`Invalid argument: ${key}`);
    values[key.slice(2)] = args[index + 1];
    index += 1;
  }
  return values;
};

const main = () => {
  const args = parseArgs(process.argv.slice(2));
  const content = generateCask({ version: args.version, armUrl: args['arm-url'], armSha256: args['arm-sha256'], intelUrl: args['intel-url'], intelSha256: args['intel-sha256'] });
  if (args.output) {
    fs.mkdirSync(path.dirname(args.output), { recursive: true });
    fs.writeFileSync(args.output, content, 'utf8');
  } else {
    process.stdout.write(content);
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
