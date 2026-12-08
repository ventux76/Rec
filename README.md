# Rec

Registratore dello schermo per Windows. Produce video MP4 pronti da inviare su WhatsApp e Telegram.

## Uso

Doppio clic su **`Rec.vbs`**. Compare una finestrella flottante con Rec, Pausa e Stop:
si può trascinare ovunque e non viene ripresa nel video.

- `Ctrl+Alt+R` registra / pausa / riprendi
- `Ctrl+Alt+S` stop e salva
- L'ingranaggio apre le impostazioni (cartella dei video, audio, qualità, schermo).

## Installazione su un altro PC

Servono [Git](https://git-scm.com) e [Node.js](https://nodejs.org).

```
git clone https://github.com/ventux76/Rec.git
```

Poi doppio clic su `Rec.vbs`: al primo avvio scarica da solo i componenti (Electron e ffmpeg).

## Aggiornamenti

All'avvio Rec controlla questo repository: se ci sono commit più recenti li scarica (`git pull`)
e si riavvia. Se sul PC ci sono modifiche locali non inviate, avvisa e non tocca nulla.
Le novità sono elencate in [CHANGELOG.md](CHANGELOG.md).
