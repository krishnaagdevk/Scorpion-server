// Usage:
//   npm run keys           print a new signing key pair
//   npm run keys -- --dev  also write .dev.vars for `wrangler dev`
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const signingKey = privateKey
  .export({ format: "der", type: "pkcs8" })
  .toString("base64");
const publicKeyB64 = publicKey
  .export({ format: "der", type: "spki" })
  .toString("base64");

console.log("\nSIGNING_KEY (secret, server only):\n" + signingKey);
console.log(
  '\nPUBLIC KEY (put in Scorpion/src/services/license/config.json "publicKey"):\n' +
    publicKeyB64 +
    "\n",
);

if (process.argv.includes("--dev")) {
  if (existsSync(".dev.vars")) {
    console.log(".dev.vars already exists - not overwritten.");
  } else {
    const adminPassword = randomBytes(9).toString("base64url");
    writeFileSync(
      ".dev.vars",
      `SIGNING_KEY=${signingKey}\nADMIN_PASSWORD=${adminPassword}\nDEV_TEST_PAYMENTS=1\n`,
    );
    console.log(`Wrote .dev.vars (admin password: ${adminPassword})`);
  }
} else {
  console.log(
    "Production: wrangler secret put SIGNING_KEY   (paste the value above)",
  );
  console.log("            wrangler secret put ADMIN_PASSWORD");
}
