const createDashboardTable = (
  dbName,
) => `CREATE TABLE IF NOT EXISTS ${dbName}.project_dashboard (
    projectId FixedString(12),
    id UUID,
    name String CODEC(ZSTD(3)),
    widgets String CODEC(ZSTD(3)),
    createdAt DateTime64(3, 'UTC') DEFAULT now64(3)
  ) ENGINE = MergeTree ORDER BY (projectId, id)`

module.exports = { createDashboardTable }

if (require.main === module) {
  const { queriesRunner, dbName } = require('./setup')
  queriesRunner([createDashboardTable(dbName)])
}
