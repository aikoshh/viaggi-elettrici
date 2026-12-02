// Mappa Leaflet (caricata come script globale L). Niente precaricamento né uso offline delle immagini.
const text = (value) => {
  const el = document.createElement('div');
  el.textContent = value; // i nomi arrivano da OpenStreetMap: mai come HTML
  return el;
};

export const describeStation = (s) =>
  [s.stalls ? `${s.stalls} stalli` : 'stalli non indicati', s.powerKW ? `fino a ${s.powerKW} kW` : 'potenza non indicata'].join(', ');

export function createMap(element) {
  const L = globalThis.L;
  // Tolleranza larga: sul telefono un percorso sottile si tocca con il dito.
  const map = L.map(element, { renderer: L.canvas({ tolerance: 12 }) }).setView([42.5, 12.5], 5);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors | percorsi openrouteservice by HeiGIT',
  }).addTo(map);
  const stationLayer = L.layerGroup().addTo(map);
  const tripLayer = L.layerGroup().addTo(map);
  let bounds = null;

  const marker = (s, options, title) => {
    const box = text(title ?? s.name);
    box.append(text(describeStation(s)));
    return L.circleMarker([s.lat, s.lon], options).bindPopup(box);
  };

  return {
    showStations(stations) {
      stationLayer.clearLayers();
      for (const s of stations) {
        marker(s, { radius: 6, color: '#ffffff', weight: 1.5, fillColor: '#00643c', fillOpacity: 1 }).addTo(stationLayer);
      }
    },
    /**
     * Disegna tutti i percorsi: gli alternativi in grigio tratteggiato (toccandoli si scelgono),
     * quello scelto in blu sopra gli altri, con le sue soste. items: [{ route, stops, caption }].
     */
    showTrip(items, selected, onSelect, waypoint) {
      tripLayer.clearLayers();
      items.forEach((item, index) => {
        if (index === selected) return;
        const other = L.polyline(item.route.coords.map((c) => [c[0], c[1]]), { color: '#6b7b73', weight: 5, opacity: 0.85, dashArray: '10 8' })
          .bindTooltip(item.caption, { sticky: true });
        other.on('click', () => onSelect(index));
        other.addTo(tripLayer);
      });
      const chosen = items[selected];
      L.polyline(chosen.route.coords.map((c) => [c[0], c[1]]), { color: '#1f6fd1', weight: 6 })
        .bindTooltip(chosen.caption, { sticky: true }).addTo(tripLayer);
      chosen.stops.forEach((stop, i) => {
        marker(stop.station, { radius: 10, color: '#14221b', weight: 2, fillColor: '#e9a800', fillOpacity: 1 },
          `Sosta ${i + 1}: ${stop.station.name}`).addTo(tripLayer);
      });
      if (waypoint) {
        L.circleMarker([waypoint.lat, waypoint.lon], { radius: 8, color: '#14221b', weight: 3, fillColor: '#ffffff', fillOpacity: 1 })
          .bindPopup(text(`Tappa intermedia: ${waypoint.label}`)).addTo(tripLayer);
      }
      bounds = L.latLngBounds(items.flatMap((item) => item.route.coords.map((c) => [c[0], c[1]])));
    },
    /** Da chiamare quando la mappa diventa visibile. */
    refresh() {
      map.invalidateSize();
      if (bounds) {
        map.fitBounds(bounds, { padding: [24, 24] });
        bounds = null;
      }
    },
  };
}
