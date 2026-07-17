const fs = require('fs');
const path = require('path');

const replacements = {
  'bg-[#08090a]': 'bg-slate-50 dark:bg-[#08090a]',
  'bg-[#121417]': 'bg-white dark:bg-[#121417]',
  'bg-[#0a0c0e]': 'bg-slate-100 dark:bg-[#0a0c0e]',
  'text-white': 'text-slate-900 dark:text-white',
  'text-slate-100': 'text-slate-800 dark:text-slate-100',
  'text-slate-200': 'text-slate-700 dark:text-slate-200',
  'text-slate-300': 'text-slate-600 dark:text-slate-300',
  'text-slate-400': 'text-slate-500 dark:text-slate-400',
  'border-white/5': 'border-slate-200 dark:border-white/5',
  'border-white/10': 'border-slate-200 dark:border-white/10',
  'border-white/20': 'border-slate-300 dark:border-white/20',
  'bg-white/5': 'bg-slate-100 dark:bg-white/5',
  'bg-white/10': 'bg-slate-200 dark:bg-white/10',
  'bg-white/20': 'bg-slate-300 dark:bg-white/20',
  'hover:bg-white/5': 'hover:bg-slate-200 dark:hover:bg-white/5',
  'hover:bg-white/10': 'hover:bg-slate-300 dark:hover:bg-white/10',
  'hover:text-white': 'hover:text-slate-900 dark:hover:text-white',
  'hover:text-slate-200': 'hover:text-slate-800 dark:hover:text-slate-200',
  'hover:text-slate-300': 'hover:text-slate-700 dark:hover:text-slate-300',
  'bg-black/20': 'bg-slate-100 dark:bg-black/20',
  'bg-black/40': 'bg-slate-200 dark:bg-black/40',
  'bg-black/60': 'bg-slate-300/80 dark:bg-black/60',
  'bg-black/80': 'bg-slate-400/80 dark:bg-black/80',
  'bg-black': 'bg-slate-200 dark:bg-black',
  'text-black': 'text-white dark:text-black', // wait, text-black is usually used on white backgrounds.
};

function processFile(filePath) {
  let content = fs.readFileSync(filePath, 'utf8');
  let originalContent = content;

  // We need to be careful with text-black. Let's skip it unless necessary.
  
  // Sort keys by length descending to avoid partial matches
  const keys = Object.keys(replacements).sort((a, b) => b.length - a.length);

  for (const key of keys) {
    if (key === 'text-black' || key === 'bg-black') continue; // Skip to be safe
    
    // Replace whole words/classes. We can use a regex with lookaround or word boundaries,
    // but classes like bg-[#08090a] have symbols.
    // Let's use a simple split and join for exact matches within class strings, or regex.
    // Actually, simple regex to ensure it's not part of another class.
    const escapedKey = key.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`(?<=['"\\s\`]|className=\\{?\`|className=['"])${escapedKey}(?=['"\\s\`])`, 'g');
    
    content = content.replace(regex, replacements[key]);
  }

  // Handle specific text-black/bg-black with care if needed, but let's just do the main colors.

  if (content !== originalContent) {
    fs.writeFileSync(filePath, content);
    console.log(`Updated ${filePath}`);
  }
}

function walkDir(dir) {
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = path.join(dir, file);
    if (fs.statSync(fullPath).isDirectory()) {
      walkDir(fullPath);
    } else if (fullPath.endsWith('.tsx') || fullPath.endsWith('.ts')) {
      processFile(fullPath);
    }
  }
}

walkDir('src');
