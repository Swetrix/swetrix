CREATE TABLE IF NOT EXISTS `project_dashboard` (
  `id` varchar(36) NOT NULL,
  `projectId` varchar(12) NOT NULL,
  `name` varchar(100) NOT NULL,
  `widgets` json NOT NULL,
  `createdAt` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `IDX_project_dashboard_project` (`projectId`, `createdAt`),
  CONSTRAINT `FK_project_dashboard_project` FOREIGN KEY (`projectId`) REFERENCES `project` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
