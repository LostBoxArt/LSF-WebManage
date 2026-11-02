#!/usr/bin/env node
/**
 * Automated cleanup script for LSF-WebManage project
 * Removes temporary files, outdated dependencies, and performs maintenance tasks
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';

const execAsync = promisify(exec);

const CLEANUP_PATTERNS = [
  // Temporary files
  'cookies.txt',
  'temp_*.txt',
  '*.tmp',
  
  // Test files that shouldn't be committed
  'test_fix.*',
  'debug_*.js',
  'debug_*.mjs',
  
  // Log files that might accumulate
  '*.log',
  'logs/*.log',
  
  // Build artifacts that might be stale
  'dist/assets/*.old',
  '.vite/temp/*',
];

const DIRECTORIES_TO_CLEAN = [
  'node_modules/.cache',
  '.vite/temp',
  'dist/temp',
];

async function cleanTempFiles() {
  console.log('🧹 Cleaning temporary files...');
  let cleanedCount = 0;
  
  for (const pattern of CLEANUP_PATTERNS) {
    try {
      const { stdout } = await execAsync(`find . -name "${pattern}" -type f -not -path "./node_modules/*" -not -path "./.git/*"`);
      const files = stdout.trim().split('\n').filter(f => f);
      
      for (const file of files) {
        try {
          await fs.unlink(file);
          console.log(`  ❌ Removed: ${file}`);
          cleanedCount++;
        } catch (error) {
          console.warn(`  ⚠️  Could not remove ${file}:`, error.message);
        }
      }
    } catch (error) {
      // Pattern might not match any files, which is fine
    }
  }
  
  console.log(`✅ Cleaned ${cleanedCount} temporary files`);
}

async function cleanDirectories() {
  console.log('📁 Cleaning cache directories...');
  let cleanedCount = 0;
  
  for (const dir of DIRECTORIES_TO_CLEAN) {
    try {
      const stat = await fs.stat(dir);
      if (stat.isDirectory()) {
        await fs.rm(dir, { recursive: true, force: true });
        console.log(`  ❌ Removed directory: ${dir}`);
        cleanedCount++;
      }
    } catch (error) {
      // Directory might not exist, which is fine
    }
  }
  
  console.log(`✅ Cleaned ${cleanedCount} cache directories`);
}

async function checkOutdatedPackages() {
  console.log('📦 Checking for outdated packages...');
  try {
    const { stdout } = await execAsync('npm outdated --json');
    const outdated = JSON.parse(stdout || '{}');
    const packages = Object.keys(outdated);
    
    if (packages.length > 0) {
      console.log(`⚠️  Found ${packages.length} outdated packages:`);
      packages.forEach(pkg => {
        const info = outdated[pkg];
        console.log(`  📦 ${pkg}: ${info.current} → ${info.latest}`);
      });
      console.log('💡 Run "npm update" to update packages');
    } else {
      console.log('✅ All packages are up to date');
    }
  } catch (error) {
    console.log('✅ All packages are up to date (or npm outdated failed)');
  }
}

async function validateProjectStructure() {
  console.log('🏗️  Validating project structure...');
  
  const requiredFiles = [
    'src/server/index.js',
    'src/server/app.js',
    'src/server/config/server.config.js',
    'package.json',
    'vite.config.ts'
  ];
  
  const missingFiles = [];
  
  for (const file of requiredFiles) {
    try {
      await fs.access(file);
    } catch (error) {
      missingFiles.push(file);
    }
  }
  
  if (missingFiles.length > 0) {
    console.log('❌ Missing required files:');
    missingFiles.forEach(file => console.log(`  - ${file}`));
  } else {
    console.log('✅ Project structure is valid');
  }
}

async function main() {
  console.log('🚀 Starting LSF-WebManage cleanup...\n');
  
  const tasks = [
    cleanTempFiles,
    cleanDirectories,
    checkOutdatedPackages,
    validateProjectStructure
  ];
  
  for (const task of tasks) {
    try {
      await task();
      console.log(''); // Add spacing between tasks
    } catch (error) {
      console.error(`❌ Task failed:`, error.message);
    }
  }
  
  console.log('✨ Cleanup completed!');
}

// Run if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(console.error);
}

export { main as cleanup };