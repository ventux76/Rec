# Changelog

Tutte le modifiche rilevanti a Rec, dalla più recente.
Quando cambi qualcosa: aggiungi una voce qui, aggiorna `version` in `package.json`, poi commit e push.
Gli altri PC si aggiornano da soli al successivo avvio dell'app.

## [1.0.1] - 2026-12-26

### Corretto
- Installazione su un PC nuovo: `npm install` non scaricava più `electron.exe` e `Rec.vbs` si fermava con un errore.
  Ora viene scaricato sempre, anche quando un aggiornamento cambia la versione di Electron.

## [1.0.0] - 2026-12-08

Prima versione.

### Aggiunto
- Registrazione dell'intero schermo, con scelta dello schermo se ce n'è più di uno.
- Video salvati in MP4 (H.264 + AAC, 30 fps), riproducibili direttamente in chat su WhatsApp e Telegram.
- Finestrella flottante sempre in primo piano con Rec, Pausa e Stop: si trascina dove si vuole
  e non compare nel video registrato.
- Impostazioni: cartella di destinazione dei video (richiesta al primo avvio), microfono, audio del PC,
  qualità (720p / 1080p / originale), conto alla rovescia, apertura della cartella a fine registrazione.
- Scorciatoie globali: `Ctrl+Alt+R` registra / pausa / riprendi, `Ctrl+Alt+S` stop e salva.
- Aggiornamento automatico: all'avvio Rec controlla il repository GitHub e, se trova una versione
  più recente, la scarica e si riavvia.
- Avvio con doppio clic su `Rec.vbs`, che al primo utilizzo installa da solo i componenti necessari.
