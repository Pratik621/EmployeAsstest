import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';

const prisma = new PrismaClient();
const token = () => randomBytes(24).toString('base64url');

async function main() {
  const roles = [
    ['SUPER_ADMIN', 'Super Admin'], ['IT_ADMIN', 'IT Admin'], ['HR', 'HR'], ['VIEWER', 'Viewer'],
  ];
  for (const [name, label] of roles) await prisma.role.upsert({ where: { name }, update: { label }, create: { name, label } });
  const role = async (name: string) => (await prisma.role.findUniqueOrThrow({ where: { name } })).id;

  // DEVELOPMENT LOGINS – change/remove before going live.
  const users = [
    ['Super Admin', 'admin@company.com', 'SUPER_ADMIN'],
    ['IT Admin', 'it@company.com', 'IT_ADMIN'],
    ['HR Manager', 'hr@company.com', 'HR'],
    ['Viewer', 'viewer@company.com', 'VIEWER'],
  ];
  const passwordHash = await bcrypt.hash('Admin@123', 12);
  for (const [name, email, r] of users)
    await prisma.user.upsert({ where: { email }, update: {}, create: { name, email, passwordHash, roleId: await role(r) } });

  for (const name of ['Engineering', 'Human Resources', 'Sales', 'Finance', 'Operations', 'IT'])
    await prisma.department.upsert({ where: { name }, update: {}, create: { name } });

  const cats = [['Laptop', 'LAP'], ['Laptop Charger', 'CHR'], ['Mouse', 'MOU'], ['Keyboard', 'KEY'], ['Headphones', 'HDP'], ['Monitor', 'MON'], ['CPU', 'CPU'], ['Keyboard & Mouse Combo', 'KMC'], ['Mobile Phone', 'MOB'], ['Tablet', 'TAB'], ['Docking Station', 'DOC'], ['Other IT Equipment', 'OTH']];
  for (const [name, prefix] of cats) await prisma.assetCategory.upsert({ where: { name }, update: {}, create: { name, prefix } });

  const settings: Record<string, string> = {
    company_name: 'Your Company',
    qr_base_url: '',
    warranty_alert_days: '30',
    handover_terms:
      '1. The asset remains the property of the company and is issued for official use only.\n2. The employee is responsible for its safe keeping and must report loss or damage immediately.\n3. The asset must not be lent, modified or taken apart without IT approval.\n4. The asset must be returned on request, on role change, or at exit.\n5. Loss or damage caused by negligence may be recovered as per company policy.',
  };
  for (const [key, value] of Object.entries(settings)) await prisma.systemSetting.upsert({ where: { key }, update: {}, create: { key, value } });

  // sample data only when the DB is empty
  if ((await prisma.employee.count()) === 0) {
    const dep = async (n: string) => (await prisma.department.findUniqueOrThrow({ where: { name: n } })).id;
    const people = [
      ['EMP001', 'Rahul Sharma', 'rahul@company.com', 'Engineering', 'Software Engineer'],
      ['EMP002', 'Priya Sharma', 'priya@company.com', 'Sales', 'Sales Executive'],
      ['EMP003', 'Amit Verma', 'amit@company.com', 'Finance', 'Accountant'],
    ];
    for (const [empCode, name, email, d, designation] of people)
      await prisma.employee.create({ data: { empCode, name, email, designation, departmentId: await dep(d), qrToken: token(), joiningDate: new Date('2024-04-01') } });

    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'it@company.com' } });
    const samples = [['Dell Latitude 5440', 'Laptop', 'Dell', 'Latitude 5440'], ['Dell Latitude 5440', 'Laptop', 'Dell', 'Latitude 5440'], ['Logitech M221', 'Mouse', 'Logitech', 'M221'], ['Dell 24 inch', 'Monitor', 'Dell', 'P2422H']];
    let n = 100;
    for (const [name, cat, brand, model] of samples) {
      const c = await prisma.assetCategory.update({ where: { name: cat }, data: { nextSeq: { increment: 1 } } });
      const asset = await prisma.asset.create({
        data: { assetCode: `${c.prefix}-${String(c.nextSeq - 1).padStart(4, '0')}`, name, categoryId: c.id, brand, model, serialNumber: `SN${n++}XYZ`, purchaseDate: new Date('2025-01-10'), purchaseCost: 45000, warrantyExpiry: new Date('2028-01-10'), vendor: 'Demo Vendor', qrToken: token(), createdById: admin.id, updatedById: admin.id },
      });
      await prisma.assetLog.create({ data: { assetId: asset.id, action: 'ASSET_CREATED', newStatus: 'AVAILABLE', condition: 'NEW', performedById: admin.id, remarks: 'Seed data' } });
    }
  }
  console.log('Seed finished. Dev logins: admin@company.com / it@company.com / hr@company.com / viewer@company.com  (password: Admin@123)');
}

main().finally(() => prisma.$disconnect());
