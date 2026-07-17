import { initializeApp } from 'firebase/app';
import { getFirestore, doc, setDoc } from 'firebase/firestore';
import { TAXONOMY, QUESTIONS, GLOSSARY } from './src/data/biologyData';
import * as fs from 'fs';

const firebaseConfig = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf-8'));
// Map the firestoreDatabaseId to databaseId for web SDK
firebaseConfig.databaseId = firebaseConfig.firestoreDatabaseId;
const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.databaseId);

async function seed() {
  console.log('Seeding TAXONOMY...');
  for (const item of TAXONOMY) {
    await setDoc(doc(db, 'taxonomy', item.id), item);
  }
  console.log('Seeding QUESTIONS...');
  for (const item of QUESTIONS) {
    await setDoc(doc(db, 'questions', item.id), item);
  }
  console.log('Seeding GLOSSARY...');
  for (const item of GLOSSARY) {
    await setDoc(doc(db, 'glossary', item.id), item);
  }
  console.log('Database seeded successfully.');
  process.exit(0);
}

seed().catch(console.error);
