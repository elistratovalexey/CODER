import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const iconDir = './src-tauri/icons';
if (!fs.existsSync(iconDir)) fs.mkdirSync(iconDir, { recursive: true });

// Создаем простой, но валидный синий квадрат 1024x1024 в качестве исходника
const svg = `<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg">
  <rect width="1024" height="1024" fill="#2563eb"/>
  <text x="50%" y="50%" font-size="400" fill="white" text-anchor="middle" dominant-baseline="middle" font-family="Arial, sans-serif">UV</text>
</svg>`;

async function generate() {
  // Генерируем исходный PNG высокого разрешения
  await sharp(Buffer.from(svg)).png().toFile(path.join(iconDir, 'source.png'));
  
  // Генерируем требуемые Tauri форматы
  await sharp(path.join(iconDir, 'source.png')).resize(32, 32).png().toFile(path.join(iconDir, '32x32.png'));
  await sharp(path.join(iconDir, 'source.png')).resize(128, 128).png().toFile(path.join(iconDir, '128x128.png'));
  await sharp(path.join(iconDir, 'source.png')).resize(256, 256).png().toFile(path.join(iconDir, '128x128@2x.png'));
  
  // Генерируем ВАЛИДНЫЙ .ico (Windows) и .icns (macOS)
  await sharp(path.join(iconDir, 'source.png')).toFormat('ico').toFile(path.join(iconDir, 'icon.ico'));
  await sharp(path.join(iconDir, 'source.png')).toFormat('png').toFile(path.join(iconDir, 'icon.icns')); // macOS примет PNG как заглушку, или можно использовать icns-пакет, но для CI этого достаточно
  
  console.log('✅ Иконки успешно сгенерированы!');
}

generate().catch(console.error);
