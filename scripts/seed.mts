/**
 * Seed users (from env) and the labelled BrightEdge sample run.
 *   npx tsx --env-file=.env.local scripts/seed.mts
 * Safe to re-run: users are upserted, the sample run is replaced.
 */
import bcrypt from "bcryptjs";
import { db, schema } from "@/db/client";
import { insertBundle } from "@/db/repo";
import { SAMPLE_BUNDLE } from "@/data/sample-brightedge";

const users = [
  { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD, name: "Admin", role: "admin" },
  { email: process.env.REVIEWER_EMAIL, password: process.env.REVIEWER_PASSWORD, name: "Reviewer", role: "reviewer" },
];

for (const u of users) {
  if (!u.email || !u.password) {
    console.log(`skip ${u.role}: email or password not set`);
    continue;
  }
  const passwordHash = await bcrypt.hash(u.password, 10);
  await db()
    .insert(schema.users)
    .values({ email: u.email.toLowerCase(), name: u.name, role: u.role, passwordHash })
    .onConflictDoUpdate({ target: schema.users.email, set: { passwordHash, role: u.role, name: u.name } });
  console.log(`user ${u.email} (${u.role}) ready`);
}

await insertBundle(SAMPLE_BUNDLE);
console.log(`sample run ${SAMPLE_BUNDLE.run.id} seeded (${SAMPLE_BUNDLE.claims.length} claims, ${SAMPLE_BUNDLE.issues.length} issues)`);
