'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const VOLUME_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)',
  'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=2 OR DriveType=3" | Select-Object DeviceID,DriveType | ConvertTo-Json -Compress'
].join('\n');

function normaliseDriveRoot(value) {
  if (typeof value !== 'string') return null;
  const match = /^([a-z]):\\?$/i.exec(value.trim());
  return match ? `${match[1].toUpperCase()}:\\` : null;
}

function parseVolumeOutput(raw) {
  const text = String(raw || '').replace(/^\uFEFF/, '').trim();
  if (!text) return [];
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const entries = Array.isArray(data) ? data : [data];
  const roots = [];
  for (const entry of entries) {
    if (!entry || (entry.DriveType !== 2 && entry.DriveType !== 3)) continue;
    const root = normaliseDriveRoot(entry.DeviceID);
    if (!root) continue;
    if (!roots.some(item => item.toLowerCase() === root.toLowerCase())) roots.push(root);
  }
  return roots.sort((left, right) => left.localeCompare(right));
}

function runPowerShell(script, { execFileImpl = execFile, platform = process.platform } = {}) {
  if (platform !== 'win32') return Promise.resolve('');
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  const executable = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = fs.existsSync(executable) ? executable : 'powershell.exe';
  return new Promise((resolve, reject) => {
    execFileImpl(command, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 1024 * 1024
    }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}

async function discoverLocalVolumes(options = {}) {
  const {
    discovered = runPowerShell,
    platform = process.platform,
    logger = () => {}
  } = options;

  if (platform !== 'win32') return ['/'];

  try {
    const roots = parseVolumeOutput(await discovered(VOLUME_SCRIPT, options))
      .filter(root => fs.existsSync(root) && fs.statSync(root).isDirectory());
    if (roots.length) return roots;
  } catch (error) {
    try { logger('Descoberta de unidades indisponivel: ' + error.message); } catch {}
  }

  const systemDrive = normaliseDriveRoot(process.env.SystemDrive || 'C:');
  if (systemDrive && fs.existsSync(systemDrive)) return [systemDrive];
  return [];
}

module.exports = { discoverLocalVolumes, parseVolumeOutput, normaliseDriveRoot, VOLUME_SCRIPT };
