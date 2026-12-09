-- AlterTable
ALTER TABLE `AppSettings` ADD COLUMN `celebrateCorrect` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `celebrateIntroSeen` BOOLEAN NOT NULL DEFAULT false;
