// בונה את texts.js מקובצי השפה: lang/*.json של התוסף, ומהערכה רק הטקסטים שבשימוש.
//   node tools/Build-Texts.cjs          בונה
//   node tools/Build-Texts.cjs --check  נכשל אם texts.js לא מעודכן, או אם חסר טקסט
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const kit = path.join(root, JSON.parse(fs.readFileSync(path.join(root, 'kit.json'), 'utf8')).target);
const extension = path.dirname(kit);
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const code = folder => fs.readdirSync(folder).filter(name => /\.(js|html)$/.test(name) && name !== 'texts.js').map(name => fs.readFileSync(path.join(folder, name), 'utf8'));

function make() {
  const used = new Set([...code(extension), ...code(kit)].flatMap(text => [...text.matchAll(/['"`](kit\.[\w.]+)['"`]/g)].map(found => found[1])));
  const data = {};
  for (const name of fs.readdirSync(path.join(extension, 'lang')).filter(name => name.endsWith('.json')).sort()) {
    const shared = path.join(kit, 'lang', name), all = fs.existsSync(shared) ? json(shared) : {};
    data[name.slice(0, -5)] = {...Object.fromEntries([...used].sort().filter(key => all[key]).map(key => [key, all[key]])), ...json(path.join(extension, 'lang', name))};
  }
  const missing = [...used].filter(key => !data.he?.[key]);
  if (missing.length) throw Error('חסרים טקסטים: ' + missing.join(', '));
  return '// נוצר מתיקיות lang. לא עורכים כאן: node tools/Build-Texts.cjs\nglobalThis.KitTextData = ' + JSON.stringify(data, null, 1) + ';\n';
}
const file = path.join(extension, 'texts.js');
const current = () => fs.existsSync(file) && fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') === make();
module.exports = {file, make, current, build() { if (!current()) fs.writeFileSync(file, make()); }};
if (require.main === module) {
  if (!process.argv.includes('--check')) module.exports.build();
  else if (!current()) { console.error('texts.js לא מעודכן. מריצים: node tools/Build-Texts.cjs'); process.exit(1); }
}
