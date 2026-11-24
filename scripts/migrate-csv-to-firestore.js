import('../web-app/scripts/migrate-csv-to-firestore.js').catch(error => {
  console.error(error.message || error);
  process.exitCode = 1;
});
