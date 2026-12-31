const { execSync } = require('node:child_process');
module.exports = async ({ maxWorkers }) => {
  for (let w = 1; w <= maxWorkers; w++) {
    const env = { ...process.env, DATABASE_URL: `postgresql://app:app@127.0.0.1:5433/dating_test_${w}` };
    execSync('npx prisma migrate deploy', { cwd: `${__dirname}/..`, stdio: 'pipe', env });
  }
};
