const $ = (id) => document.getElementById(id);
const bar = $('bar');
const btnRec = $('rec');
const btnPause = $('pause');
const btnStop = $('stop');
const btnGear = $('gear');
const btnClose = $('close');
const statusEl = $('status');

// idle | countdown | recording | paused | saving | done
let state = 'idle';
let recorder = null;
let liveStreams = [];
let audioCtx = null;
let writeChain = Promise.resolve();
let writeError = null;
let elapsed = 0;
let runningSince = null;
let ticker = null;
let lastFile = null;
let doneTimer = null;

function fmt(ms) {
  const s = Math.floor(ms / 1000);
  const p = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return (h ? h + ':' : '') + p(Math.floor((s % 3600) / 60)) + ':' + p(s % 60);
}

function currentElapsed() {
  return elapsed + (runningSince !== null ? performance.now() - runningSince : 0);
}

function setState(next, text) {
  state = next;
  bar.className = 'bar ' + next;
  const active = next === 'recording' || next === 'paused';
  btnRec.disabled = !(next === 'idle' || next === 'done' || next === 'paused');
  btnRec.title = next === 'paused' ? 'Riprendi (Ctrl+Alt+R)' : 'Registra (Ctrl+Alt+R)';
  btnPause.disabled = !active;
  btnPause.title = next === 'paused' ? 'Riprendi (Ctrl+Alt+R)' : 'Pausa (Ctrl+Alt+R)';
  btnStop.disabled = !active;
  btnGear.disabled = active || next === 'saving' || next === 'countdown';
  btnClose.disabled = btnGear.disabled;
  statusEl.title = next === 'done' ? 'Mostra il video nella cartella' : '';
  if (text !== undefined) statusEl.textContent = text;
}

function startTicker() {
  runningSince = performance.now();
  clearInterval(ticker);
  ticker = setInterval(() => { statusEl.textContent = fmt(currentElapsed()); }, 250);
}

function stopTicker() {
  if (runningSince !== null) elapsed += performance.now() - runningSince;
  runningSince = null;
  clearInterval(ticker);
}

function releaseMedia() {
  for (const s of liveStreams) s.getTracks().forEach((t) => t.stop());
  liveStreams = [];
  if (audioCtx) audioCtx.close().catch(() => {});
  audioCtx = null;
  recorder = null;
}

function pickMime() {
  const options = [
    'video/webm;codecs=h264,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
  ];
  return options.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function start() {
  if (state !== 'idle' && state !== 'done') return;
  clearTimeout(doneTimer);
  const settings = await window.rec.getSettings();
  setState('countdown', '…');

  try {
    // 1. Schermo (ed eventuale audio del PC)
    const display = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 30 } },
      audio: settings.systemAudio,
    });
    liveStreams.push(display);

    // 2. Microfono (se manca si registra comunque, senza voce)
    let mic = null;
    if (settings.mic) {
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        liveStreams.push(mic);
      } catch (e) {
        console.warn('Microfono non disponibile:', e);
      }
    }

    // 3. Mix audio in un'unica traccia continua
    const tracks = [display.getVideoTracks()[0]];
    const audioSources = [display, mic].filter((s) => s && s.getAudioTracks().length);
    if (audioSources.length) {
      audioCtx = new AudioContext();
      const dest = audioCtx.createMediaStreamDestination();
      for (const s of audioSources) audioCtx.createMediaStreamSource(s).connect(dest);
      tracks.push(dest.stream.getAudioTracks()[0]);
    }

    // 4. Conto alla rovescia
    if (settings.countdown) {
      for (let n = 3; n >= 1; n--) {
        statusEl.textContent = String(n);
        await sleep(1000);
      }
    }

    // 5. Via
    const begun = await window.rec.begin();
    if (begun.error) throw new Error(begun.error);

    writeChain = Promise.resolve();
    writeError = null;
    recorder = new MediaRecorder(new MediaStream(tracks), {
      mimeType: pickMime(),
      videoBitsPerSecond: 10_000_000,
      audioBitsPerSecond: 160_000,
    });
    recorder.ondataavailable = (e) => {
      if (!e.data || !e.data.size) return;
      writeChain = writeChain
        .then(async () => window.rec.chunk(await e.data.arrayBuffer()))
        .catch((err) => { writeError = writeError || err; });
    };
    tracks[0].addEventListener('ended', () => stop());
    recorder.start(1000);

    elapsed = 0;
    setState('recording', '00:00');
    startTicker();
  } catch (err) {
    console.error(err);
    releaseMedia();
    await window.rec.cancel();
    setState('idle', '00:00');
    window.rec.error(err && err.message && err.message.includes('\n')
      ? err.message
      : 'Non sono riuscito ad avviare la registrazione.\n' + (err && err.message ? err.message : err));
  }
}

function pause() {
  if (state !== 'recording') return;
  recorder.pause();
  stopTicker();
  setState('paused', fmt(elapsed));
}

function resume() {
  if (state !== 'paused') return;
  recorder.resume();
  setState('recording');
  startTicker();
}

async function stop() {
  if (state !== 'recording' && state !== 'paused') return null;
  stopTicker();
  setState('saving', 'Salvo…');

  await new Promise((resolve) => {
    recorder.addEventListener('stop', resolve, { once: true });
    recorder.stop();
  });
  releaseMedia();
  await writeChain;

  let result;
  if (writeError) {
    await window.rec.cancel();
    result = { error: 'Errore durante la scrittura del video su disco.\n' + writeError.message };
  } else {
    result = await window.rec.finish({ durationMs: elapsed });
  }

  if (result.error) {
    setState('idle', '00:00');
    window.rec.error(result.error);
  } else {
    lastFile = result.file;
    setState('done', 'Salvato ✓');
    doneTimer = setTimeout(() => { if (state === 'done') setState('idle', '00:00'); }, 6000);
  }
  return result;
}

function toggle() {
  if (state === 'idle' || state === 'done') start();
  else if (state === 'recording') pause();
  else if (state === 'paused') resume();
}

btnRec.addEventListener('click', () => (state === 'paused' ? resume() : start()));
btnPause.addEventListener('click', () => (state === 'paused' ? resume() : pause()));
btnStop.addEventListener('click', () => stop());
btnGear.addEventListener('click', () => window.rec.openSettings());
btnClose.addEventListener('click', () => window.rec.quit());
statusEl.addEventListener('click', () => { if (state === 'done' && lastFile) window.rec.showFile(lastFile); });

window.rec.onProgress((pct) => { if (state === 'saving') statusEl.textContent = `Salvo… ${pct}%`; });

// Avvisi dal processo principale (aggiornamenti): mostrati solo a riposo.
let noticeTimer = null;
window.rec.onNotice((text) => {
  if (state !== 'idle') return;
  bar.classList.add('notice');
  statusEl.textContent = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    bar.classList.remove('notice');
    if (state === 'idle') statusEl.textContent = '00:00';
  }, 6000);
});

// Richiamati dal processo principale (scorciatoie da tastiera).
window.__toggle = toggle;
window.__stop = stop;

// Prova automatica di sviluppo: registra 3 s, pausa 2 s, registra altri 2 s, salva.
window.__selftest = async () => {
  await start();
  if (state !== 'recording') return;
  await sleep(3000);
  pause();
  await sleep(2000);
  resume();
  await sleep(2000);
  const result = await stop();
  window.rec.selftestDone({ ...result, recordedMs: Math.round(elapsed) });
};
