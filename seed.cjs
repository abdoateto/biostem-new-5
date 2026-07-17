const fs = require('fs');
const { initializeApp } = require('firebase/app');
const { getFirestore, collection, doc, setDoc } = require('firebase/firestore');

// Since biologyData.ts is TypeScript, we can transpile it or just extract the JSON.
// It's probably easier to just do it from the frontend, or write a quick ts-node script.
