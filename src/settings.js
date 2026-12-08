const $ = (id) => document.getElementById(id);

async function init() {
  const s = await window.rec.getSettings();

  $('welcome').hidden = !s.firstRun;
  $('folder').textContent = s.outputDir;
  $('version').textContent = 'Rec v' + s.version + ' · si aggiorna da solo all\x27avvio';

  for (const id of ['mic', 'systemAudio', 'countdown', 'openFolder']) {
    $(id).checked = !!s[id];
    $(id).addEventListener('change', () => window.rec.setSettings({ [id]: $(id).checked }));
  }

  $('maxHeight').value = String(s.maxHeight);
  $('maxHeight').addEventListener('change', () =>
    window.rec.setSettings({ maxHeight: Number($('maxHeight').value) }));

  const display = $('display');
  for (const d of s.displays) {
    const opt = document.createElement('option');
    opt.value = String(d.id);
    opt.textContent = d.label;
    display.appendChild(opt);
  }
  const selected = s.displays.find((d) => d.id === s.displayId) ||
    s.displays.find((d) => d.label.includes('principale')) || s.displays[0];
  if (selected) display.value = String(selected.id);
  display.addEventListener('change', () => window.rec.setSettings({ displayId: Number(display.value) }));

  $('pick').addEventListener('click', async () => {
    const dir = await window.rec.pickFolder();
    if (dir) $('folder').textContent = dir;
  });
  $('open').addEventListener('click', () => window.rec.openFolder());
  $('done').addEventListener('click', () => window.close());
}

init();
