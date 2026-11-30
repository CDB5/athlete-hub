# Athlete Hub

Athlete Hub is een mobiele sportagenda en trainingslogboek voor sporters. Plan sessies, houd sets en persoonlijke records bij, en volg voeding, herstel en sprongtests. Het optionele tienwekenprogramma **Vertical Jump** is gericht op sprongkracht voor volleybal.

**[Open de live webapp](https://cdb5.github.io/athlete-hub/)**

![Dashboard van Athlete Hub met een geplande sessie en snelle invoer](screenshots/athlete-hub.jpg)

## Gebruiken

- Open op je telefoon en kies **Installeer Athlete Hub** voor de stappen op jouw toestel.
- De vijf mobiele onderdelen zijn **Vandaag**, **Agenda**, **My Gym**, **Voeding** en **Mijn sport**. Onder **Mijn sport** vind je Programma’s, Oefeningen, Over mij en Herstel. Account, Instellingen en Meer zijn daar ook bereikbaar.
- Na de eerste bevestigde aanmelding en synchronisatie verschijnt een korte rondleiding met aanwijzingen bij de echte knoppen. Ze legt ook uit wanneer invoer naar je andere toestel is doorgestuurd. De afronding wordt per account bewaard. Via **Mijn sport → Rondleiding starten** of Instellingen kun je ze herhalen of overslaan.
- **My Gym** toont een volledige sessie met oefeningen en setregels onder elkaar. Start een lege fitnesssessie, een opgeslagen routine of de geplande programmatraining. Vul gewicht en herhalingen in en vink de uitgevoerde set af: de regel wordt groen. Je invoer wordt per set bewaard, ook wanneer een set nog openstaat. Alleen afgevinkte werksets tellen mee voor oefenrecords. Bestaande sets uit oudere versies blijven als uitgevoerd gelden. Routines zijn herbruikbare opzetten; iedere nieuwe sessie heeft aparte sets. Je kunt een actieve sessie na herladen hervatten en eerdere sessies via datum en sessiekeuze openen. Het interactieprincipe is gebaseerd op [Hevy’s uitleg over routines en trainingen](https://help.hevyapp.com/hc/en-us/articles/33703513582871-Workouts-vs-Routines-in-Hevy-What-They-Mean-and-How-to-Use-Them).
- **Aanmelden is verplicht.** De start-pop-up biedt **Account aanmaken** en **Aanmelden**. Zonder een bevestigd account blijven de sport- en voedingsonderdelen afgesloten. Privacybeleid en gebruiksvoorwaarden blijven openbaar. Na registratie legt een pop-up de e-mailbevestiging uit en kun je een nieuwe bevestigingsmail aanvragen. Foutmeldingen zijn rood. Bij het rechtstreeks openen van `index.html` verwijzen de accountknoppen naar de online versie. Nieuwe accounts beginnen met een lege planning; onder **Mijn sport → Programma’s → Trainingsprogramma kiezen** voeg je zelf een programma toe.
- Het programma zet de nulmeting automatisch op de eerste maandag en de eindtest op woensdag in de taperweek. Op die dagen kun je het protocol via **Info** lezen en je resultaat invoeren.
- **Over mij** bevat je profiel, lengte, gewicht en sprongmetingen met hun geschiedenis. De voedingsstartdoelen onder **Voeding** kun je afstemmen op je herstel en gewichtstrend.
- Onder **Herstel** kun je **Polar Pacer Pro** kiezen en je waarden handmatig uit Polar Flow overnemen: onder andere slaap, Nightly Recharge, ochtend-rusthartslag en nachtelijke HRV. Hartslag en HRV krijgen een eigen referentie na minstens zeven eerdere metingen binnen 28 dagen. Het advies combineert deze trends met je eigen gevoel; de exacte afkapwaarden zijn coachingsregels. Bij de gymsessies van het Vertical Jump-programma kun je een lichtere variant kiezen en terugzetten. Er is geen automatische horlogekoppeling.
- Onder **Voeding → Mijn producten** bewaar je producten met hun merk, winkel, barcode en voedingswaarden per 100 g of ml. Houd een lijst bij van wat je koopt of wilt proberen en neem een product met een zelfgekozen portie over in je voedingslogboek. Barcodegegevens komen van [Open Food Facts](https://world.openfoodfacts.org/). Controleer ze met het etiket.
- De app bewaart je accountgegevens online en in een lokale IndexedDB-cache. Via **Mijn sport → Instellingen** kun je een JSON-back-up downloaden, terugzetten of je invoer wissen. Controleer voor je van toestel wisselt onder Account of er **Gesynchroniseerd** staat. Offline invoer wordt doorgestuurd wanneer de app opnieuw internet heeft en openstaat.
- **Meer → Account en synchronisatie** bevat aanmelden met gebruikersnaam/e-mail en wachtwoord, registratie, wachtwoordherstel en de synchronisatiestatus. Hetzelfde account deelt zijn gegevens tussen pc en gsm. De [SQL-bestanden en volledige installatiehandleiding](supabase/README.md) staan in de repository. Zonder aangesloten accountdienst kan de app niet worden gebruikt.
- Ga je naar een ander toestel of een ander webadres? Exporteer eerst een back-up op het oude toestel of adres en importeer ze daarna op het nieuwe.
- Meld bugs of suggesties via [GitHub Issues](https://github.com/CDB5/athlete-hub/issues). Houd persoonlijke gegevens en back-ups privé.

## Publiceren

GitHub Pages serveert de hoofdmap van `main`. De app gebruikt relatieve bestandspaden zodat ze ook onder `/athlete-hub/` werkt. De service worker bewaart HTML, CSS, JavaScript en pictogrammen voor offline heropenen. Accountregistratie, aanmelden en online synchronisatie vereisen internet; bestaande accountgegevens en nog te verzenden wijzigingen hebben een lokale cache. Barcodezoekopdrachten en de eerste download van OCR-bestanden vereisen internet. Zet uitsluitend een publieke Supabase-URL en publishable key in `cloud-config.js`.
