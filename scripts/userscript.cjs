// Builds the userscript (Tampermonkey, Violentmonkey) from the extension's own files.
// Usage: npm run userscript
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n');
const kit = JSON.parse(read('kit.json'));
const FILE = kit.file.replace(/\.zip$/, '.user.js');
const BACKGROUND = ['library.js', 'native-main.js', 'background.js'];

function source() {
  const manifest = JSON.parse(read('extension/manifest.json'));
  const page = manifest.content_scripts.flatMap(entry => entry.js || []);
  const styles = manifest.content_scripts.flatMap(entry => entry.css || []).map(name => read('extension/' + name)).join('\n');
  const names = new Set();
  // The files share their objects through globalThis; here they share one closed scope instead.
  const load = name => {
    const code = read('extension/' + name)
      .replace(/^globalThis\.(\w+)\s*=/gm, (_all, shared) => { names.add(shared); return `${shared} =`; });
    return `// ---- ${name}\n${code.trimEnd()}\n`;
  };
  const background = BACKGROUND.map(load), content = page.map(load);
  const repository = `https://github.com/${kit.repository}`, download = `${repository}/releases/latest/download/${FILE}`;
  const header = {
    name: manifest.name,
    namespace: repository,
    version: manifest.version,
    description: manifest.description,
    author: 'talmidhon',
    copyright: '2026, talmidhon. All rights reserved.',
    license: `${repository}/blob/main/LICENSE`,
    homepageURL: repository,
    supportURL: 'https://mitmachim.top/topic/105178',
    downloadURL: download,
    updateURL: download,
    icon: 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'extension', manifest.icons['48'])).toString('base64'),
    match: manifest.content_scripts[0].matches,
    grant: ['GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_addValueChangeListener', 'GM_addStyle', 'GM_registerMenuCommand', 'unsafeWindow'],
    sandbox: 'JavaScript',
    'inject-into': 'page',
    'run-at': 'document-end',
    noframes: '',
  };
  const lines = Object.entries(header).flatMap(([key, value]) => [value].flat().map(item => `// @${key.padEnd(13)} ${item}`.trimEnd()));
  return `// ==UserScript==
${lines.join('\n')}
// ==/UserScript==

// Built from ${repository} by scripts/userscript.cjs. Do not edit here.
(() => {
let ${[...names].join(', ')};
${read('userscript/adapter.js')}
GM_addStyle(${JSON.stringify(styles)});

// In these files "window" is the forum's own window.
(window => {
${background.join('\n')}
MTLibrary.record = inTurn(MTLibrary.record);
MTLibrary.dispatch = inTurn(MTLibrary.dispatch);
})(unsafeWindow);

${content.join('\n')}
for (const [screen, label] of [['skipped', 'skipped'], ['projects', 'projects'], ['manage', 'popupSettings']]) {
  GM_registerMenuCommand(MT.t(label), () => location.assign('/#' + screen));
}
})();
`;
}

function build(outDir = path.join(root, 'artifacts')) {
  fs.mkdirSync(outDir, {recursive: true});
  const file = path.join(outDir, FILE);
  fs.writeFileSync(file, source());
  return file;
}

module.exports = {build, source, FILE};

if (require.main === module) console.log(`Built ${path.relative(root, build())}.`);
