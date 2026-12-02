import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';

const usage = 'Usage: node scripts/sign-engine-manifest.mjs <unsigned.json> <signed.json> --private-key <pem-file> --key-id <stable-key-id>\nEncrypted PKCS#8 PEM files are supported and prompt for their passphrase on an interactive terminal.';

export const manifestForSigning = (manifest) => ({
  schemaVersion: manifest.schemaVersion,
  channel: manifest.channel,
  manifestRevision: manifest.manifestRevision,
  publishedAt: manifest.publishedAt,
  expiresAt: manifest.expiresAt,
  generatedAt: manifest.generatedAt,
  publisher: manifest.publisher,
  signature: null,
  assets: manifest.assets,
});

export const canonicalManifestBytes = (manifest) => Buffer.from(JSON.stringify(manifestForSigning(manifest)), 'utf8');

export const signManifest = (manifest, privateKeyPem, keyId) => {
  if (!keyId || /\s/.test(keyId)) throw new Error('key id must be non-empty and contain no whitespace');
  const key = privateKeyPem?.type === 'private' ? privateKeyPem : createPrivateKey(privateKeyPem);
  const value = sign(null, canonicalManifestBytes(manifest), key).toString('base64');
  return {
    ...manifest,
    signature: { algorithm: 'ed25519', keyId, value },
  };
};

const isEncryptedPrivateKeyPem = (privateKeyPem) => /-----BEGIN ENCRYPTED PRIVATE KEY-----/.test(privateKeyPem);

const isEncryptedKeyError = (error) => /ERR_OSSL_CRYPTO_INTERRUPTED_OR_CANCELLED|bad decrypt|bad password|pass ?phrase|unable to get passphrase|encrypted/i.test(`${error?.code || ''} ${error?.message || ''}`);

const readSecret = async (prompt) => {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('encrypted private keys require an interactive terminal for passphrase entry');
  }

  const previousRawMode = input.isRaw;
  let secret = '';
  process.stderr.write(prompt);
  input.setRawMode(true);
  input.resume();

  let onData;
  try {
    await new Promise((resolve, reject) => {
      onData = (chunk) => {
        for (const character of chunk.toString('utf8')) {
          if (character === '\u0003' || character === '\u0004') {
            reject(new Error('passphrase entry cancelled'));
            return;
          }
          if (character === '\r' || character === '\n') {
            resolve();
            return;
          }
          if (character === '\u007f' || character === '\b') {
            secret = secret.slice(0, -1);
          } else {
            secret += character;
          }
        }
      };
      input.on('data', onData);
    });
    return secret;
  } finally {
    if (onData) input.off('data', onData);
    input.setRawMode(previousRawMode ?? false);
    input.pause();
    process.stderr.write('\n');
  }
};

const loadPrivateKeyForCli = async (privateKeyPem) => {
  // Node/OpenSSL may fail before prompting for encrypted PKCS#8 PEM input,
  // so identify the format before the first createPrivateKey call.
  if (isEncryptedPrivateKeyPem(privateKeyPem)) {
    const passphrase = await readSecret('Private-key passphrase: ');
    return createPrivateKey({ key: privateKeyPem, format: 'pem', passphrase });
  }

  try {
    return createPrivateKey(privateKeyPem);
  } catch (error) {
    if (!isEncryptedKeyError(error)) throw error;
    const passphrase = await readSecret('Private-key passphrase: ');
    return createPrivateKey({ key: privateKeyPem, format: 'pem', passphrase });
  }
};

if (process.argv[1]?.endsWith('sign-engine-manifest.mjs')) {
  const args = process.argv.slice(2);
  const input = args[0];
  const output = args[1];
  const privateKeyIndex = args.indexOf('--private-key');
  const keyIdIndex = args.indexOf('--key-id');
  if (!input || !output || privateKeyIndex < 0 || keyIdIndex < 0 || !args[privateKeyIndex + 1] || !args[keyIdIndex + 1]) throw new Error(usage);

  const manifest = JSON.parse(readFileSync(input, 'utf8'));
  if (manifest.signature && manifest.signature.value) throw new Error('input manifest must not already contain a signature');
  const privateKey = await loadPrivateKeyForCli(readFileSync(args[privateKeyIndex + 1], 'utf8'));
  const signed = signManifest(manifest, privateKey, args[keyIdIndex + 1]);
  writeFileSync(output, `${JSON.stringify(signed, null, 2)}\n`, { mode: 0o644 });
  console.log(`Signed ${output} with key id ${args[keyIdIndex + 1]}. Private key was not written or logged.`);
}
