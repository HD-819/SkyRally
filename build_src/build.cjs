const fs = require('fs'), path = require('path'), z = require('zlib');
const nm = path.join(__dirname,'node_modules');
process.chdir(__dirname);
const esbuild = require(path.join(nm, 'esbuild'));
const js = esbuild.buildSync({
  entryPoints: ['source/play.js'],
  bundle: true,
  write: false,
  minify: true,
  target: 'chrome109',
  legalComments: 'inline',
  nodePaths: [nm]
}).outputFiles[0].text;
const blob = (f) => fs.readFileSync('source/' + f);
let html = blob('screen.html').toString()
  .replace('@LOBBY_STYLE@', () => blob('lobby.css').toString())
  .replace('@LOBBY@', () => blob('lobby.html').toString());
html = html.replace('@TOUCH_STYLE@', () => blob('touch.css').toString())
  .replace('@TOUCH@', () => blob('touch.html').toString());
for (const n of ['Sound', 'Silent', 'Pause']) {
  html = html.replaceAll('@' + n + '@', 'data:image/png;base64,' + blob(n + '.png').toString('base64'));
}
html = html.replace('</html>', () => '<!-- ' + fs.readFileSync(path.join(nm, 'three/LICENSE'), 'utf8') + ' -->\n</html>');
const payload = z.gzipSync(blob('court.glb'), { level: 6 }).toString('base64');
const sounds = {};
for (const f of fs.readdirSync('source').filter((s) => s.endsWith('.wav'))) {
  sounds[f.slice(0, -4)] = blob(f).toString('base64');
}
const p2p = fs.readFileSync(path.join(__dirname, '..', 'src', 'p2p_runtime.js'), 'utf8');
html = html.replace('</body>', () =>
  '<script>' + p2p.replaceAll('</script', '<\\/script') + '</script>' +
  '<script>const court="' + payload + '",grain="data:image/png;base64,' + blob('Grip.png').toString('base64') + '",sounds=' + JSON.stringify(sounds) + '</script>' +
  '<script>' + js.replaceAll('</script', '<\\/script') + '</script></body>'
);
const outPath = path.join(__dirname, '..', 'dist', 'index.html');
fs.writeFileSync(outPath, html);
console.log('Built', outPath, html.length, 'bytes');

fs.writeFileSync(path.join(__dirname,'..','local_host','SkyRally.html'),html);
