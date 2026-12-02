# Viaggi elettrici

App web gratuita per preparare da casa, sull'iPhone, un viaggio in Tesla in Italia: percorsi, chilometri,
tempi, soste ai Supercharger, durata delle ricariche e costo stimato. In auto si usa il navigatore Tesla.
Non è un prodotto Tesla.

## La chiave per i percorsi

1. Registrati su https://account.heigit.org e crea la chiave gratuita di openrouteservice.
   Se viene richiesto un pagamento, non procedere.
2. Nell'app apri **Impostazioni**, incolla la chiave e premi **Salva**.

La chiave è personale: resta sul telefono. Non scriverla nel codice, in chat o su GitHub.

## Tappa intermedia e alternative

Sotto la partenza puoi aggiungere una **tappa intermedia**: tutti i percorsi passano da lì, e così scegli tu la strada.
Sulla mappa i percorsi alternativi sono grigi tratteggiati: toccane uno per sceglierlo.

## Installazione su iPhone

Apri l'indirizzo dell'app in **Safari**, tocca **Condividi**, poi **Aggiungi alla schermata Home**.
L'app aggiunta alla Home può avere preferenze separate da Safari: inserisci la chiave dopo averla aggiunta.
Per calcolare un viaggio serve la connessione.

## Aggiornare l'elenco dei Supercharger

    node tools/update-stations.mjs

Lo script non sostituisce l'elenco se la risposta è in errore, vuota o con meno dell'80% delle stazioni
precedenti. Dopo l'aggiornamento servono commit e pubblicazione.

## Prove sul PC

    npm test
    python -m http.server 8001 --bind 127.0.0.1 --directory app

Poi apri http://localhost:8001/.

## Limiti

- Niente posti liberi, traffico o prezzi del momento: controlla l'app Tesla prima di partire.
- Consumi, tempi di ricarica e costi sono stime. La batteria è considerata nuova; la curva di ricarica è
  approssimata; i consumi di riferimento sono la media delle prove di EV Database a 110 km/h.
  A 130 km/h si consuma di più.
- La Model 3 Long Range AWD predefinita usa i valori della versione 2024 (75 kWh utili). Model S e Model X mancano: non ho trovato dati.
- L'elenco delle stazioni viene da OpenStreetMap e può essere incompleto.
- Una stazione può trovarsi sull'altro lato dell'autostrada: le soste scelte sono ricontrollate sulla strada.
- Solo Italia.

## Fonti e licenze

- Supercharger e mappa: © OpenStreetMap contributors, licenza ODbL
  (https://www.openstreetmap.org/copyright). L'elenco `app/data/superchargers.json` è distribuito con la stessa licenza.
- Percorsi e ricerca indirizzi: openrouteservice by HeiGIT.
- Mappa: Leaflet 1.9.4, licenza BSD-2 (`app/vendor/leaflet/LICENSE`).
- Dati dei modelli: EV Database (pagine citate in `app/js/models.js`).

