import 'dotenv/config';

// Tests never touch the development database: TEST_DATABASE_URL replaces DATABASE_URL.
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
// The Prisma client is constructed lazily; unit tests that never query still need a syntactically valid URL.
process.env.DATABASE_URL ??= 'postgresql://unused:unused@localhost:5432/unused';
