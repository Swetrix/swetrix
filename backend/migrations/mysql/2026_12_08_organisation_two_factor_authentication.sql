ALTER TABLE `organisation`
  ADD COLUMN `requireTwoFactorAuthentication` boolean NOT NULL DEFAULT false;

CREATE INDEX `IDX_organisation_member_user_org` ON `organisation_member` (`userId`, `organisationId`);

-- The empty join copies each ID's type and collation and makes actorId nullable.
CREATE TABLE `organisation_two_factor_policy_change` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `created` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB
AS SELECT org.`id` AS `organisationId`, actor.`id` AS `actorId`
   FROM `organisation` AS org
   LEFT JOIN `user` AS actor ON FALSE
   WHERE FALSE;

ALTER TABLE `organisation_two_factor_policy_change`
  ADD COLUMN `required` boolean NOT NULL,
  ADD INDEX `IDX_organisation_two_factor_history` (`organisationId`, `id`),
  ADD CONSTRAINT `FK_organisation_two_factor_history_org` FOREIGN KEY (`organisationId`) REFERENCES `organisation` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `FK_organisation_two_factor_history_actor` FOREIGN KEY (`actorId`) REFERENCES `user` (`id`) ON DELETE SET NULL;
