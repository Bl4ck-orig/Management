# CODE;BLACK Management

Verwaltung für die CODE;BLACK-Apps – unter **https://management.code-black.net**, nur im Browser und nur für Admins.
Bereiche bisher: **Konten** (Benutzer, Anmeldeversuche) und **Server** (Sicherung); weitere kommen nach und nach dazu.

Management ist eines von vier Modulen, die zusammen in einem Server-Prozess laufen. Die anderen:
[Taskboard](https://github.com/Bl4ck-orig/Taskboard) (Aufgaben – und die gemeinsame Plattform),
[Calender](https://github.com/Bl4ck-orig/Calender) (Kalender) und [Notes](https://github.com/Bl4ck-orig/Notes)
(Notizen). Die Repos liegen nebeneinander: `C:\SoftwareDevelopment\Taskboard`, `...\Calender`, `...\Management`,
`...\Notes`.

Das Modul gehört zu allem, was mit Konten zu tun hat: Anmeldung und **ein Login für alle Apps** (das Cookie gilt für
`code-black.net`), Rollen, Startpasswörter, Passwort ändern, Anmeldeversuche. Die anderen Module kennen Personen nur
über `IUserDirectory`.

| Ordner | Inhalt |
| ------ | ------ |
| `server/Management.Module/` | Server-Teil: Konten, Anmeldung (Cookie, Sperre nach zu vielen Versuchen), Admin-API, Kommandozeile `user …`, Ortsbestimmung (eigene Tabellen und Migrationen in der gemeinsamen Datenbank) |
| `web/` | Management-Web-App (React + TypeScript, Vite). `web/src/core` ist eine **Kopie** des gemeinsamen Web-Kerns aus dem Taskboard-Repo |
| `deploy/` | Deployment (ruft das des Taskboard-Repos) |

**Kopie nicht hier ändern:** `web/src/core` kommt aus dem Taskboard-Repo (`..\Taskboard\tools\sync-core.ps1`).
Änderungen dort machen, abgleichen, in beiden Repos committen.

## Konten

- **Benutzer anlegen:** Name, E-Mail, Rolle (*Mitarbeiter* oder *Admin*) und ein Startpasswort (wird erzeugt, änderbar).
  Danach stehen die Zugangsdaten zum Kopieren bereit. Wer sich mit einem Startpasswort anmeldet, muss zuerst ein
  eigenes festlegen – vorher beantwortet der Server nichts anderes.
- **Pro Person:** Name und E-Mail ändern, Rolle, deaktivieren/aktivieren, neues Startpasswort, **endgültig löschen**
  (Name, E-Mail und Passwort werden entfernt, jedes Modul räumt seinen Teil auf: private Termine und Geburtstage
  verschwinden, Zuweisungen im Taskboard werden frei; Aufgaben bleiben und zeigen „Ehemaliger Benutzer“).
  Rolle, E-Mail, Status oder Passwort ändern meldet die Person überall ab.
  Dazu: angelegt am, letzte Anmeldung, die letzten Anmeldeversuche.
- **Schutz:** Es bleibt immer mindestens ein aktiver Admin; niemand kann sich selbst deaktivieren oder löschen.
- **Eigenes Passwort:** in jeder App im Konto-Menü → *Passwort ändern* (die anderen Geräte werden abgemeldet).

## Anmeldeversuche

Jede Anmeldung der letzten 90 Tage mit Ergebnis (erfolgreich, falsches Passwort, unbekannte E-Mail, Konto
deaktiviert, gesperrt), **Ort**, IP-Adresse und Gerät. Nach 10 Versuchen in 5 Minuten wird eine IP-Adresse bis zum
Ende der 5 Minuten gesperrt – bei IPv6 das ganze /64-Netz, denn ein Anschluss hat davon beliebig viele Adressen (ein
Neustart des Containers hebt die Sperre sofort auf); gesperrte Versuche werden höchstens einmal pro Minute notiert.

**Ort:** wird auf dem Server nachgeschlagen – keine IP-Adresse verlässt den Server. Dafür lädt der Server einmal im
Monat die freie Datenbank „IP to City Lite“ von db-ip.com (etwa 60 MB, Lizenz CC BY 4.0, *IP Geolocation by
[DB-IP](https://db-ip.com)*) ins Daten-Volume (`/data/geoip`) und prüft zweimal am Tag, ob es eine neue gibt
(`Taskboard:GeoIp:Enabled=false` schaltet das ab; in der Entwicklung ist es aus). Genauigkeit: Stadt oder Region,
im Mobilfunk und bei Kabelanschlüssen oft nur der Knotenpunkt des Anbieters. Bundesländer stehen auf Deutsch da.
Adressen aus dem eigenen Netz stehen als „Lokales Netz“ da – steht das bei Anmeldungen von außen, kommt die echte
Adresse nicht beim Server an (siehe „IPv6 im Docker-Netz“ im Taskboard-README).

## Sicherung

Zeigt, ob das nächtliche Backup auf die Storage Box geklappt hat: je Datenbank der Status, die letzte Kopie und ihre
Größe, darüber ein Satz, wenn etwas nicht stimmt. *Veraltet* heißt: Eine Kopie gibt es, aber die letzte Nacht hat
keine neue gebracht. Läuft es gar nicht mehr (kein Bericht seit 28 Stunden), steht auch das da. In beiden Fällen
kommt morgens eine Nachricht über die Kalender-App.

Gesichert wird außerhalb der Apps direkt auf dem Server (Taskboard-Repo, `deploy/backup`, siehe „Backups“ im
Taskboard-README). Das Skript legt nach jedem Lauf seinen Bericht ins Daten-Volume (`/data/backup-status.json`), den
liest `BackupMonitor` aus `Platform.Core`. Die Namen der Datenbanken stehen in `web/src/backup.ts`; eine neue App
erscheint bis dahin unter ihrem Dateinamen.

## Kommandozeile

Für den ersten Admin oder im Notfall (Server läuft aus dem Taskboard-Repo):

```powershell
dotnet run --project ..\Taskboard\platform\Platform.Host -- user add mail@example.com "Vorname Nachname"
dotnet run --project ..\Taskboard\platform\Platform.Host -- user list
dotnet run --project ..\Taskboard\platform\Platform.Host -- user role mail@example.com admin
```

Auf dem Server: `wsl ssh -t hetzner-server "cd /opt/taskboard && docker compose run --rm app user list"`.

## API (Modul Management)

| Endpunkt | Zweck |
| -------- | ----- |
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Anmeldung (für alle Apps) |
| `POST /api/me/password` | eigenes Passwort ändern |
| `/api/admin/users…`, `GET /api/admin/login-attempts` | Konten und Anmeldeversuche (nur Admins) |
| `GET /api/admin/backup` | Bericht des letzten Backups (nur Admins), `report: null` ohne eingerichtetes Backup |

Im Sync (`GET /api/sync`) liefert das Modul `users` (alle Personen, für „Zuständig“ im Taskboard).

## Entwicklung

Server und Datenbank laufen aus dem Taskboard-Repo (`dotnet run --project ..\Taskboard\platform\Platform.Host`,
Port 5080 – siehe dessen README). Dann:

```powershell
npm --prefix web install      # einmalig
npm --prefix web run dev      # http://localhost:5175, /api geht an den Server
```

Alle Repos auf einmal bauen und testen: `..\Taskboard\tools\check-all.ps1` – läuft auch vor jedem Deployment.

Neue Migration (das EF-Werkzeug liegt im Taskboard-Repo):

```powershell
cd ..\Taskboard
dotnet ef migrations add <Name> --project ..\Management\server\Management.Module --startup-project ..\Management\server\Management.Module --context ManagementDb --output-dir Data/Migrations
```

## Deployment

Alle vier Apps laufen in einem Container. `.\deploy\deploy.ps1` ruft das Deployment des Taskboard-Repos auf, das den
Stand aller vier Repos hochlädt, auf dem Server baut und neu startet (Daten bleiben).
