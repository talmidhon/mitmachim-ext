const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const {build, crc32} = require('../scripts/package.cjs');

function readZip(buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    const size = buffer.readUInt32LE(at + 20), nameLength = buffer.readUInt16LE(at + 28), offset = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    const localNameLength = buffer.readUInt16LE(offset + 26), extra = buffer.readUInt16LE(offset + 28);
    const start = offset + 30 + localNameLength + extra;
    const data = zlib.inflateRawSync(buffer.subarray(start, start + size));
    assert.equal(crc32(data), buffer.readUInt32LE(at + 16), `crc of ${name}`);
    files[name] = data;
    at += 46 + nameLength + buffer.readUInt16LE(at + 30) + buffer.readUInt16LE(at + 32);
  }
  return files;
}

test('release zip holds the extension with development reload switched off', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-package-'));
  const {file, version} = build(dir);
  const files = readZip(fs.readFileSync(file));
  const manifest = JSON.parse(files['manifest.json']);
  assert.equal(manifest.version, version);
  assert.deepEqual(JSON.parse(files['build.json']), {development: false, revision: version});
  for (const icon of Object.values(manifest.icons)) assert.ok(files[icon], `${icon} is packed`);
  for (const script of manifest.content_scripts.flatMap(entry => entry.js || [])) assert.ok(files[script], `${script} is packed`);
  assert.ok(!Object.keys(files).some(name => name.startsWith('.') || name.includes('/.')));
  fs.rmSync(dir, {recursive: true, force: true});
});
