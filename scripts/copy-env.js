// Creates backend/.env and frontend/.env from their .env.example files.
// An existing .env is never changed, so your keys are safe.
const fs = require('fs');
const path = require('path');

for (const part of ['backend', 'frontend']) {
  const example = path.join(__dirname, '..', part, '.env.example');
  const target = path.join(__dirname, '..', part, '.env');

  if (fs.existsSync(target)) {
    console.log(`${part}/.env already exists, left as it is`);
  } else if (fs.existsSync(example)) {
    fs.copyFileSync(example, target);
    console.log(`${part}/.env created from .env.example: fill in the values`);
  }
}
