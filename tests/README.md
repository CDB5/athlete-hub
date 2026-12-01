# Herhaalbare controles

Vereist: Node.js 24, Python 3.13 en Microsoft Edge op Windows. In de gepubliceerde repository:

```powershell
npm ci
python -m pip install -r tests/requirements.txt
python tests/run_checks.py
```

De Python-browsercontroles kunnen ook Chrome/Chromium gebruiken via `ATHLETE_BROWSER` met het absolute pad naar het uitvoerbare bestand. De standaard CI draait op Windows met Edge. De browserbesturing gebruikt het lokale debuggingprotocol; er worden geen echte Supabase-accounts, e-mails, wachtwoorden of privégegevens gebruikt. De echte Supabase SDK praat met een synthetische lokale API. De SQL-isolatietests draaien op PostgreSQL via de vastgepinde PGlite-devdependency.

De tests behandelen registratie en bevestiging, reset, accountisolatie, offline wijzigingen, conflicten, back-ups, sessies, persoonlijke voedingsberekeningen, eenheden, onmogelijke voedingswaarden, pijn/ziekte en veilig lokaal wissen. Fixtures zijn fictief. Een groene run bewijst niet dat de productiepolicies en providerinstellingen identiek zijn, dat mails aankomen of dat de medische/juridische inhoud professioneel is beoordeeld. Daarvoor staan afzonderlijke acceptatiepunten in `LAUNCH.md`.

Mobiele controles simuleren schermformaten in Edge. Test vóór lancering ook een echte iPhone/Safari en Android/Chrome, toetsenbord en schermlezer, installatie en camera/OCR. De voedingsbanden zijn expliciete modelaannames; ze zijn geen klinisch gevalideerde intervallen.
