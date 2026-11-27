import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { hashPassword } from "../modules/auth/password.js";

const terminal = createInterface({ input: stdin, output: stdout });
void (async () => {
  try {
    const password = await terminal.question("Admin password (10–128 characters): ");
    console.log(await hashPassword(password));
    console.log("Copy that hash into ADMIN_PASSWORD_HASH in your local .env.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Could not generate admin password hash.");
    process.exitCode = 1;
  } finally { terminal.close(); }
})();
