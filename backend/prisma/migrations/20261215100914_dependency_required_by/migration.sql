-- AlterTable
ALTER TABLE "dependencies" ADD COLUMN     "requiredBy" TEXT[] DEFAULT ARRAY[]::TEXT[];
