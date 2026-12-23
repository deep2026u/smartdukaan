import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { connectDB } from '../config/db.js';
import User from '../models/User.js';

/**
 * Seeds or updates a SUPER_ADMIN account from environment variables.
 * Usage (in backend/):
 *   $env:SUPER_ADMIN_EMAIL="admin@smartdukaan.in"
 *   $env:SUPER_ADMIN_PASSWORD="StrongPassword#2026"
 *   node src/scripts/seedSuperAdmin.js
 */
async function run() {
  const email = (process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = (process.env.SUPER_ADMIN_PASSWORD || '').trim();
  const name = (process.env.SUPER_ADMIN_NAME || 'Platform Super Admin').trim();
  const phone = (process.env.SUPER_ADMIN_PHONE || '9000000000').replace(/\D/g, '').slice(-10);

  if (!email || password.length < 8) {
    console.error(
      'Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASSWORD (min 8 chars) before running this script.'
    );
    process.exit(1);
  }

  await connectDB();
  const passwordHash = await bcrypt.hash(password, 12);

  let admin = await User.findOne({ email });
  if (admin) {
    admin.name = name;
    admin.phone = phone;
    admin.passwordHash = passwordHash;
    admin.role = 'super_admin';
    admin.isActive = true;
    admin.tokenVersion = (admin.tokenVersion || 0) + 1; // ends sign-ins made with the old password
    await admin.save();
    console.log(`Updated Super Admin account: ${email}`);
  } else {
    admin = await User.create({
      businessId: '__PLATFORM__',
      name,
      email,
      phone,
      passwordHash,
      role: 'super_admin',
      assignedCounter: 'ADMIN',
      isActive: true,
    });
    console.log(`Created Super Admin account: ${email}`);
  }
  process.exit(0);
}

run().catch((err) => {
  console.error('Failed to seed Super Admin:', err.message);
  process.exit(1);
});
