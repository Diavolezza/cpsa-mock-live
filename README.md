# CPSA Probeklausur live / CPSA mock exam live

Web-Anwendung, mit der eine Gruppe eine iSAQB-Beispielprüfung gemeinsam durchgeht – auf Deutsch oder Englisch. Enthalten sind die Beispielprüfung zum Foundation Level (CPSA-F) und Beispielfragen zum Advanced-Level-Modul GREEN.

Adresse: <https://diavolezza.github.io/cpsa-mock-live/trainer.html>

- **Teilnehmende** (Handy oder Laptop) öffnen den Link oder scannen den QR-Code, beantworten die aktuelle Frage und geben sie ab. Nach der Auflösung sehen sie die richtige Lösung neben ihrer Antwort und ihre Punkte; am Ende ihr Gesamtergebnis. Kein Konto, keine Namen.
- **Trainer** (Beamer) starten die Sitzung, sehen die Frage und wie viele abgegeben haben, lösen auf (mit Verteilung der Antworten), schalten weiter, überspringen Fragen, machen Pause. Am Ende gibt es eine anonyme Auswertung.

Bewertung nach den iSAQB-Prüfungsregeln (siehe `js/scoring.js`):

| Typ | Regel |
|---|---|
| A (Einfachauswahl) | richtige Antwort = volle Punkte; keine, falsche oder mehrere Antworten = 0 |
| P (Mehrfachauswahl, „pick n“) | je richtiges Kreuz +Punkte/n, je falsches −Punkte/n; mehr Kreuze als n = 0 |
| K (zeilenweise Zuordnung) | je richtige Zeile +Punkte/Zeilen, je falsche −Punkte/Zeilen, leere Zeile 0 |

Keine Frage geht unter 0. Bestanden ab 60 % der Punkte der gestellten (nicht übersprungenen) Fragen.

## Demo ohne Einrichtung

`trainer.html?demo=1` öffnen, Sitzung anlegen, den Teilnahme-Link in weiteren Tabs desselben Browsers öffnen. Jeder Tab ist ein Teilnehmer; alle Daten bleiben im Browser (localStorage). Solange `js/config.js` keine Firebase-Konfiguration enthält, läuft die Anwendung immer im Demo-Modus.

## Aufbau

- Statische Seiten (kein Build-Schritt), ausgeliefert über **GitHub Pages**: `index.html` (Teilnehmer), `trainer.html` (Trainer).
- Gemeinsamer Zustand in der **Firebase Realtime Database** (kostenloser Spark-Tarif, bis 100 gleichzeitige Verbindungen). Zugriffsregeln: `database.rules.json`.
- Anmeldung: Teilnehmende anonym (automatisch), Trainer mit **GitHub**.
- Fragen: im XML-Format des iSAQB (eine Datei je Frage, siehe unten), verzeichnet in `exams/index.json`.
- Bibliotheken liegen in `js/vendor/` (Firebase SDK 13.4.0 als ein Modul gebündelt, qrcode-generator).

### Daten in der Datenbank

```
sessions/{code}             owner, catalog, lang, createdAt, state {phase, index, qkey, skipped, resume}
participants/{code}/{uid}   joinedAt
presence/{code}/{uid}       true, solange verbunden
answers/{code}/{uid}/{qkey} a ("0,2" bzw. "01-0"), t
trainers/{uid}, admins/{uid}, trainerRequests/{uid}
```

Ein Teilnehmer kann nur die gerade offene Frage beantworten, nur einmal und nur, solange abgestimmt wird – das prüfen die Regeln auf dem Server.

## Fragen und Kataloge

Die Fragen liegen im XML-Format des iSAQB: <https://github.com/isaqb-org/foundation-exam-questions>, Schema `exam.rng`. Jede Frage ist eine eigene Datei:

- `<pickQuestion>` – Auswahlfrage. Mit genau einer richtigen Option (`correct="correct"`) ist es eine A-Frage, mit mehreren eine P-Frage („wählen Sie n“, n = Zahl der richtigen Optionen).
- `<categoryQuestion>` – K-Frage: Aussagen (`statement`) werden einer von zwei Kategorien zugeordnet (z. B. richtig/falsch). Das Schema erlaubt mehr Kategorien, die Anwendung zeigt zwei Spalten.
- `<text xml:lang="de">` und `<text xml:lang="en">` je Text; weitere Sprachen stören nicht.
- `<refersToLgs>` nennt die Lernziele, `<explanation>` eine kurze Begründung. Die Begründung erscheint nach der Auflösung bei Trainer und Teilnehmenden.

`exams/index.json` verzeichnet die Kataloge:

```json
{ "id": "green-beispielfragen-2027.1", "title": { "de": "…", "en": "…" }, "source": { "de": "…", "en": "…" },
  "base": "green-2027.1/", "files": ["green-01.xml", "…"] }
```

`base` ist ein Ordner unter `exams/` oder eine URL. Die offizielle CPSA-F-Beispielprüfung lädt die Anwendung direkt aus dem iSAQB-Repository, festgelegt auf einen Release-Tag (`…/foundation-exam-questions/mock-2026.2/mock/questions/`). Für eine neue Version der Beispielprüfung genügt es, Tag, Titel und Dateiliste anzupassen. `aliases` nennt frühere Namen eines Katalogs, damit ältere Sitzungen ihn wiederfinden.

`npm test` prüft alle Kataloge (genau eine richtige Antwort bei A, beide Sprachen vorhanden, Kategorien passen, …), `npm run test:schema` die eigenen XML-Dateien gegen `exam.rng` (braucht `xmllint`). Die Anweisungszeile („Wählen Sie aus den folgenden fünf Antworten die drei …“) erzeugt die Anwendung selbst.

## Einrichtung (einmalig)

### 1. Firebase-Projekt

1. <https://console.firebase.google.com> → **Projekt hinzufügen** (Google Analytics nicht nötig).
2. **Build → Realtime Database → Datenbank erstellen**, Standort **Belgien (europe-west1)**, im **gesperrten Modus** starten.
3. Reiter **Regeln**: Inhalt von `database.rules.json` einfügen → **Veröffentlichen**.
4. **Build → Authentication → Jetzt starten**, Reiter **Anmeldemethode**:
   - **Anonym** aktivieren.
   - **GitHub** aktivieren. Firebase zeigt eine **Callback-URL** (`https://<projekt>.firebaseapp.com/__/auth/handler`) – kopieren, Fenster offen lassen.
5. **Authentication → Einstellungen → Autorisierte Domains**: `diavolezza.github.io` hinzufügen.
6. **Projekteinstellungen (Zahnrad) → Allgemein → Meine Apps → Web-App hinzufügen** (`</>`), Name z. B. „cpsa-mock-live“, ohne Hosting. Das angezeigte `firebaseConfig`-Objekt in `js/config.js` eintragen (statt `null`). Das Firebase-Projekt dieser Installation heißt noch `cpsaf-mock-live`; Projekt-IDs lassen sich nicht umbenennen.

### 2. GitHub-OAuth-App (für die Trainer-Anmeldung)

1. GitHub → **Settings → Developer settings → OAuth Apps → New OAuth App**
   - Application name: `CPSA Probeklausur`
   - Homepage URL: `https://diavolezza.github.io/cpsa-mock-live/`
   - Authorization callback URL: die Callback-URL aus Schritt 1.4
2. **Register application**, dann **Generate a new client secret**.
3. Client ID und Client Secret in Firebase beim GitHub-Anbieter eintragen → **Speichern**.

### 3. Erster Admin

1. `https://diavolezza.github.io/cpsa-mock-live/trainer.html` öffnen, **Mit GitHub anmelden**. Die Seite meldet „noch nicht freigeschaltet“ – dabei entsteht ein Eintrag unter `trainerRequests/<uid>`.
2. Firebase-Konsole → Realtime Database → **Daten**: die `<uid>` aus `trainerRequests` kopieren und anlegen:
   - `admins/<uid>` = `true`
   - `trainers/<uid>` → `name` = Ihr Name, `login` = GitHub-Name
   - den Eintrag unter `trainerRequests` löschen.
3. Trainer-Seite neu laden. Weitere Trainer melden sich einfach mit GitHub an; ihre Anfrage erscheint in der Trainer-Ansicht des Admins unter **Anfragen für Trainer-Zugang** → **Freischalten**.

### 4. GitHub Pages

Repository → **Settings → Pages** → Source **Deploy from a branch**, Branch `main`, Ordner `/ (root)`.

## Entwicklung und Tests

```bash
npm install
npm test             # Bewertung und Fragenkataloge (lädt die Beispielprüfung von GitHub)
npm run test:schema  # eigene XML-Dateien gegen das iSAQB-Schema
npm run test:rules   # Zugriffsregeln gegen den Firebase-Emulator (braucht Java)
npm run serve        # http://localhost:8000/trainer.html?demo=1
```

Mit `?emu=1` verbindet sich die Seite mit lokalen Firebase-Emulatoren (`npx firebase emulators:start --project demo-cpsa`). Die GitHub Action `Tests` führt alle Testsätze bei jedem Push aus.

## Quelle

Fragen und Lösungen: **International Software Architecture Qualification Board e. V. (iSAQB® e. V.)**, Beispielprüfung CPSA-F®, Version 2026.2. Laut iSAQB darf die Beispielprüfung unter Angabe des iSAQB als Quelle und Copyright-Inhaber in Schulungen eingesetzt, zur Prüfungsvorbereitung genutzt und unentgeltlich weitergegeben werden; der Einsatz in echten Prüfungen ist untersagt. Die Anwendung zeigt die Fragen unverändert aus dem iSAQB-Repository; Korrekturen gehören dorthin.

GREEN-Beispielfragen (`exams/green-2027.1/`): Entwurf zum Advanced-Level-Modul GREEN, Release 2027.1, nicht vom iSAQB freigegeben.
