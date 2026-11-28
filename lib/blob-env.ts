// Vercel lets you connect a Blob store with a custom env-var prefix
// (e.g. BLOBFENCE_READ_WRITE_TOKEN instead of BLOB_READ_WRITE_TOKEN).
// @vercel/blob only reads the default names, so alias any prefixed ones.
// Import this module before calling any @vercel/blob server function.
const SUFFIXES = ["READ_WRITE_TOKEN", "STORE_ID", "WEBHOOK_PUBLIC_KEY"] as const;

for (const suffix of SUFFIXES) {
  const target = `BLOB_${suffix}`;
  if (process.env[target]?.trim()) continue;
  const key = Object.keys(process.env).find(
    (k) => k.startsWith("BLOB") && k.endsWith(`_${suffix}`) && process.env[k]?.trim(),
  );
  if (key) process.env[target] = process.env[key];
}

export {};
