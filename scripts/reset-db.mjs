// Deletes the SQLite file named by DATABASE_PATH (and its WAL files) so a test run starts empty.
import { rmSync } from "node:fs";

const file = process.env.DATABASE_PATH;
if (!file || !file.includes(".data")) {
  console.error("reset-db: refusing to delete a database outside .data/");
  process.exit(1);
}
for (const suffix of ["", "-wal", "-shm"]) rmSync(`${file}${suffix}`, { force: true });
console.log(`reset-db: cleared ${file}`);
