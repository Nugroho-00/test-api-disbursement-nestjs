import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

const SEED_USERS: Array<{ username: string; password: string; role: Role }> = [
  { username: 'superadmin', password: 'superadmin123', role: Role.superadmin },
  { username: 'admin', password: 'admin123', role: Role.admin },
  { username: 'operator', password: 'operator123', role: Role.operator },
];

async function main(): Promise<void> {
  for (const user of SEED_USERS) {
    const hash = await bcrypt.hash(user.password, 10);
    await prisma.user.upsert({
      where: { username: user.username },
      update: { password: hash, role: user.role },
      create: { username: user.username, password: hash, role: user.role },
    });
    // eslint-disable-next-line no-console
    console.log(`Seeded user: ${user.username} (${user.role})`);
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
