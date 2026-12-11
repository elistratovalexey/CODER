import sharp from 'sharp';
import fs from 'fs';

const dir = './src-tauri/icons';
if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

const svg = `<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg">
  <rect width="1024" height="1024" fill="#2563eb"/>
  <text x="50%" y="50%" font-size="400" fill="white" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif">UC</text>
</svg>`;

sharp(Buffer.from(svg)).png().toFile(dir + '/source.png').then(() => {
  console.log('✅ Исходный source.png создан с текстом UC');
});
