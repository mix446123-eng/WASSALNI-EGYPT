const sharp = require('sharp');
const path = require('path');
const root = path.resolve(__dirname, '..');
sharp(path.join(root, 'assets', 'icon.svg'))
  .resize(1024, 1024)
  .png()
  .toFile(path.join(root, 'assets', 'icon.png'))
  .then(() => console.log('Android launcher icon generated.'))
  .catch(error => { console.error(error); process.exit(1); });
