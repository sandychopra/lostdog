-- CreateEnum
CREATE TYPE "FeedbackType" AS ENUM ('Bug', 'Enhancement');

-- CreateEnum
CREATE TYPE "FeedbackStatus" AS ENUM ('New', 'UnderReview', 'Planned', 'Done', 'WontDo');

-- CreateEnum
CREATE TYPE "FeedbackPriority" AS ENUM ('Low', 'Medium', 'High');

-- CreateTable
CREATE TABLE "feedback" (
    "id" SERIAL NOT NULL,
    "type" "FeedbackType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" "FeedbackStatus" NOT NULL DEFAULT 'New',
    "priority" "FeedbackPriority",
    "internal_notes" TEXT,
    "page_url" TEXT,
    "user_agent" TEXT,
    "submitted_by_id" TEXT NOT NULL,
    "status_changed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback_comment" (
    "id" SERIAL NOT NULL,
    "feedback_id" INTEGER NOT NULL,
    "author_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_comment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedback_attachment" (
    "id" SERIAL NOT NULL,
    "feedback_id" INTEGER NOT NULL,
    "uploaded_by_id" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "thumbnail_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_attachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "feedback_submitted_by_id_created_at_idx" ON "feedback"("submitted_by_id", "created_at");

-- CreateIndex
CREATE INDEX "feedback_status_created_at_idx" ON "feedback"("status", "created_at");

-- CreateIndex
CREATE INDEX "feedback_comment_feedback_id_created_at_idx" ON "feedback_comment"("feedback_id", "created_at");

-- CreateIndex
CREATE INDEX "feedback_attachment_feedback_id_idx" ON "feedback_attachment"("feedback_id");

-- AddForeignKey
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_submitted_by_id_fkey" FOREIGN KEY ("submitted_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_comment" ADD CONSTRAINT "feedback_comment_feedback_id_fkey" FOREIGN KEY ("feedback_id") REFERENCES "feedback"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_comment" ADD CONSTRAINT "feedback_comment_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_attachment" ADD CONSTRAINT "feedback_attachment_feedback_id_fkey" FOREIGN KEY ("feedback_id") REFERENCES "feedback"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedback_attachment" ADD CONSTRAINT "feedback_attachment_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
