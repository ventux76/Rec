// Aggiornamento automatico da GitHub.
// Rec gira direttamente dalla cartella del repository: all'avvio controlla se su GitHub ci sono
// commit più recenti (fatti magari da un altro PC), li scarica con "git pull" e si riavvia.

const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

function git(cwd, args, timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, windowsHide: true, timeout }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout).trim());
    });
  });
}

async function lockHash(cwd) {
  try {
    return await git(cwd, ['rev-parse', 'HEAD:package-lock.json']);
  } catch {
    return '';
  }
}

/**
 * Controlla ed eventualmente applica gli aggiornamenti.
 * Restituisce uno tra:
 *   { status: 'skipped' }                      non è un repository git, git assente o nessuna rete
 *   { status: 'current' }                      già aggiornato
 *   { status: 'blocked', reason }              aggiornamento disponibile ma non applicabile
 *   { status: 'updated', depsChanged }         aggiornato: serve un riavvio
 * canApply() viene richiamata subito prima di scaricare (es. per non aggiornare mentre si registra).
 */
async function checkForUpdates(appDir, { canApply = () => true, onUpdating = () => {} } = {}) {
  if (!fs.existsSync(path.join(appDir, '.git'))) return { status: 'skipped' };

  let behind;
  try {
    await git(appDir, ['fetch', '--quiet', 'origin'], 20000);
    behind = Number(await git(appDir, ['rev-list', '--count', 'HEAD..@{u}']));
  } catch {
    return { status: 'skipped' };
  }
  if (!behind) return { status: 'current' };

  try {
    const dirty = await git(appDir, ['status', '--porcelain', '--untracked-files=no']);
    if (dirty) {
      return {
        status: 'blocked',
        reason: 'Su GitHub c\'è una versione più recente di Rec, ma su questo PC ci sono modifiche ' +
          'non ancora inviate. Fai commit e push (o annullale) e riavvia Rec per aggiornare.',
      };
    }
    if (!canApply()) return { status: 'blocked', reason: null };

    onUpdating();
    const before = await lockHash(appDir);
    await git(appDir, ['pull', '--ff-only', '--quiet'], 60000);
    const after = await lockHash(appDir);
    return { status: 'updated', depsChanged: before !== after };
  } catch (e) {
    return {
      status: 'blocked',
      reason: 'Su GitHub c\'è una versione più recente di Rec, ma non sono riuscito a scaricarla:\n' +
        (e.message || e),
    };
  }
}

// Dopo un aggiornamento che cambia le dipendenze: a Rec chiuso esegue "npm install" e lo riavvia.
function reinstallAndRelaunch(appDir) {
  const launcher = path.join(appDir, 'Rec.vbs');
  const cmd = `ping -n 3 127.0.0.1 >nul & npm install --no-fund --no-audit & wscript "${launcher}" --updated`;
  spawn('cmd.exe', ['/d', '/s', '/c', `"${cmd}"`], {
    cwd: appDir,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    windowsVerbatimArguments: true,
  }).unref();
}

module.exports = { checkForUpdates, reinstallAndRelaunch };
