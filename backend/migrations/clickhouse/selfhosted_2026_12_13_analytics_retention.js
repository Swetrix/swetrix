const addAnalyticsRetention = (dbName) =>
  `ALTER TABLE ${dbName}.project ADD COLUMN IF NOT EXISTS analyticsRetentionDays UInt16 DEFAULT 0`

module.exports = { addAnalyticsRetention }

if (require.main === module) {
  const { queriesRunner, dbName } = require('./setup')
  queriesRunner([addAnalyticsRetention(dbName)])
}
