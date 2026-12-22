// Builds the upload zip for the Chrome Web Store and Edge Add-ons.
// No dependencies: the zip is written with node:zlib. Usage: npm run package
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'extension');
const texts = require('../tools/Build-Texts.cjs');
const kit = JSON.parse(fs.readFileSync(path.join(root, 'kit.json'), 'utf8'));
const ICON_SIZES = ['16', '32', '48', '128'];

const CRC_TABLE = Array.from({length: 256}, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Source files that the browser does not load; the texts are already in texts.js.
const SOURCES = ['icons/src', 'lang', 'Kit/lang'];
function listFiles(dir, prefix = '') {
  return fs.readdirSync(dir, {withFileTypes: true})
    .filter(entry => !entry.name.startsWith('.') && !SOURCES.includes(prefix + entry.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap(entry => entry.isDirectory()
      ? listFiles(path.join(dir, entry.name), prefix + entry.name + '/')
      : [prefix + entry.name]);
}

// Returns the files of the release build: the extension folder with the
// development reload switched off.
function releaseEntries() {
  const manifest = JSON.parse(fs.readFileSync(path.join(source, 'manifest.json'), 'utf8'));
  const problems = [];
  for (const size of ICON_SIZES) {
    const icon = manifest.icons?.[size];
    if (!icon || !fs.existsSync(path.join(source, icon))) problems.push(`missing ${size}px icon`);
  }
  if (manifest.description && [...manifest.description].length > 132) problems.push('description longer than 132 characters');
  if (!texts.current()) problems.push('texts.js is out of date, run npm run texts');
  if (problems.length) throw new Error('Manifest is not ready: ' + problems.join(', '));
  const entries = listFiles(source).map(name => {
    let data = fs.readFileSync(path.join(source, name));
    if (name === 'build.json') data = Buffer.from(JSON.stringify({development: false, revision: manifest.version}) + '\n');
    return {name, data};
  });
  return {version: manifest.version, entries};
}

function zip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const {name, data} of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const packed = zlib.deflateRawSync(data, {level: 9});
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x0800, 6);
    header.writeUInt16LE(8, 8); header.writeUInt16LE(0, 10); header.writeUInt16LE(0x21, 12);
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(packed.length, 18); header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(nameBytes.length, 26); header.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(header, nameBytes, packed);
    centrals.push(central, nameBytes);
    offset += header.length + nameBytes.length + packed.length;
  }
  const centralSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

function build(outDir = path.join(root, 'artifacts')) {
  const {version, entries} = releaseEntries();
  fs.mkdirSync(outDir, {recursive: true});
  const file = path.join(outDir, kit.file);
  fs.writeFileSync(file, zip(entries));
  return {file, version, names: entries.map(entry => entry.name)};
}

module.exports = {build, releaseEntries, zip, crc32};

if (require.main === module) {
  const {file, names} = build();
  console.log(`Built ${path.relative(root, file)} with ${names.length} files.`);
}
