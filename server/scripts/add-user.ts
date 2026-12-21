// Benutzer anlegen:  npm run user:add -- <name>
import { initDb } from "../db.js";
import { createUser } from "../auth.js";

const [name] = process.argv.slice(2);
if (!name?.trim()) {
  console.error("Aufruf: npm run user:add -- <name>");
  process.exit(1);
}
await initDb();
const id = await createUser(name);
console.log(`Benutzer „${name}“ angelegt (id ${id}).`);
process.exit(0);
