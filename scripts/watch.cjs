const fs = require('node:fs');
const path = require('node:path');
const folder = path.resolve(__dirname, '../extension');
const mirror = path.resolve(__dirname, '../mitmachim-top-0.2.0');
const texts = require('../tools/Build-Texts.cjs');
let timer;
function sync() {
  if (!fs.existsSync(path.join(mirror, 'manifest.json'))) return;
  fs.cpSync(folder, mirror, {recursive:true});
}
function bump() { texts.build(); fs.writeFileSync(path.join(folder,'build.json'), JSON.stringify({development:true,revision:String(Date.now())})+'\n'); sync(); }
bump();
fs.watch(folder, {recursive:true}, (_event, filename) => {
  if (!filename || filename === 'build.json') return;
  clearTimeout(timer); timer = setTimeout(bump, 650);
});
console.log('Watching extension files. Forum tabs refresh after each saved change.');
