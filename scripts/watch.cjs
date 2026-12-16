const fs = require('node:fs');
const path = require('node:path');
const folder = path.resolve(__dirname, '../extension');
const mirror = path.resolve(__dirname, '../mitmachim-top-0.2.0');
let timer;
function sync() {
  if (!fs.existsSync(path.join(mirror, 'manifest.json'))) return;
  for (const name of fs.readdirSync(folder)) {
    if (fs.statSync(path.join(folder,name)).isFile()) fs.copyFileSync(path.join(folder,name), path.join(mirror,name));
  }
}
function bump() { fs.writeFileSync(path.join(folder,'build.json'), JSON.stringify({development:true,revision:String(Date.now())})+'\n'); sync(); }
bump();
fs.watch(folder, (_event, filename) => {
  if (!filename || filename === 'build.json') return;
  clearTimeout(timer); timer = setTimeout(bump, 650);
});
console.log('Watching extension files. Forum tabs refresh after each saved change.');
