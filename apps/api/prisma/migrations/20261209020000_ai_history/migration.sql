-- CreateTable
CREATE TABLE `AiChatTurn` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `questionId` VARCHAR(191) NOT NULL,
    `reviewRound` INTEGER NOT NULL,
    `followUp` TEXT NULL,
    `text` TEXT NOT NULL,
    `provider` VARCHAR(16) NOT NULL,
    `model` VARCHAR(120) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    INDEX `AiChatTurn_userId_idx`(`userId`),
    INDEX `AiChatTurn_questionId_createdAt_idx`(`questionId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `AiEssayGrade` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `questionId` VARCHAR(191) NOT NULL,
    `reviewRound` INTEGER NOT NULL,
    `answerText` TEXT NOT NULL,
    `resultJson` JSON NOT NULL,
    `provider` VARCHAR(16) NOT NULL,
    `model` VARCHAR(120) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `deletedAt` DATETIME(3) NULL,

    INDEX `AiEssayGrade_userId_idx`(`userId`),
    UNIQUE INDEX `AiEssayGrade_questionId_reviewRound_key`(`questionId`, `reviewRound`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `AiChatTurn` ADD CONSTRAINT `AiChatTurn_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiChatTurn` ADD CONSTRAINT `AiChatTurn_questionId_fkey` FOREIGN KEY (`questionId`) REFERENCES `Question`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiEssayGrade` ADD CONSTRAINT `AiEssayGrade_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AiEssayGrade` ADD CONSTRAINT `AiEssayGrade_questionId_fkey` FOREIGN KEY (`questionId`) REFERENCES `Question`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
