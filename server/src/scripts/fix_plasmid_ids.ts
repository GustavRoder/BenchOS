import { getDb } from "../db.js";

async function run() {
  const db = await getDb();
  const rows = await db.all<{ id: number; metadata_json: string | null }[]>(
    "SELECT id, metadata_json FROM registry_items WHERE kind = 'Plasmid'"
  );

  let maxNum = 0;
  const parsed = rows.map((row) => {
    const meta = row.metadata_json ? safeParseJson(row.metadata_json) : null;
    const plasmidId = meta?.plasmidId;
    if (typeof plasmidId === "string") {
      const match = plasmidId.match(/^pLF(\d{4})$/);
      if (match) {
        const num = Number(match[1]);
        if (Number.isFinite(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }
    return { id: row.id, meta };
  });

  let updated = 0;
  for (const row of parsed) {
    if (!row.meta) continue;
    const plasmidId = row.meta.plasmidId;
    if (typeof plasmidId === "string" && /^pLF\d{4}$/.test(plasmidId)) {
      continue;
    }
    maxNum += 1;
    const nextId = `pLF${String(maxNum).padStart(4, "0")}`;
    row.meta.plasmidId = nextId;
    await db.run(
      "UPDATE registry_items SET metadata_json = ? WHERE id = ?",
      JSON.stringify(row.meta),
      row.id
    );
    updated += 1;
  }

  console.log(`Updated ${updated} plasmid IDs.`);
}

function safeParseJson(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
