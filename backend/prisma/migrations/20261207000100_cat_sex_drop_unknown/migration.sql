-- "Unknown" is no longer a sex option: not knowing is just leaving it blank.
UPDATE "cat" SET "sex" = NULL WHERE "sex" = 'Unknown';
