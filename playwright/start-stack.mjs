// Tous les E2E passent désormais par la stack jetable ; aucune installation implicite.
process.argv.push('--seeded');
await import('../scripts/test-isolated-e2e.mjs');
