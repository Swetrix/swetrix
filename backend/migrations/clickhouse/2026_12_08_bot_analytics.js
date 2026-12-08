const { queriesRunner, dbName } = require('./setup')

const botAnalyticsColumns = [
  `ALTER TABLE ${dbName}.events
    ADD COLUMN IF NOT EXISTS botReason LowCardinality(String),
    ADD COLUMN IF NOT EXISTS botName LowCardinality(String),
    ADD COLUMN IF NOT EXISTS botProvider LowCardinality(String),
    ADD COLUMN IF NOT EXISTS botPurpose LowCardinality(String)`,
  `ALTER TABLE ${dbName}.bot_blocks
    ADD COLUMN IF NOT EXISTS botName LowCardinality(String),
    ADD COLUMN IF NOT EXISTS botProvider LowCardinality(String),
    ADD COLUMN IF NOT EXISTS botPurpose LowCardinality(String),
    ADD COLUMN IF NOT EXISTS pg Nullable(String) CODEC(ZSTD(3)),
    ADD COLUMN IF NOT EXISTS endpoint LowCardinality(String)`,
]

if (require.main === module) {
  queriesRunner(botAnalyticsColumns)
}

module.exports = { botAnalyticsColumns }
