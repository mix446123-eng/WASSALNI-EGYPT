import React, { useMemo } from 'react';
import { WebView } from 'react-native-webview';

export default function PlacesMap({ latitude, longitude, places = [], markerLabel = 'موقعك الحالي' }) {
  const html = useMemo(() => {
    const payload = JSON.stringify({ latitude, longitude, places, markerLabel }).replace(/</g, '\\u003c');
    return `<!doctype html><html lang="ar"><head><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>html,body,#map{height:100%;margin:0;font-family:Arial,sans-serif}.leaflet-popup-content{direction:rtl;text-align:right}</style></head><body><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>
const data = ${payload};
const map = L.map('map').setView([data.latitude,data.longitude],14);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);
L.marker([data.latitude,data.longitude]).addTo(map).bindPopup(data.markerLabel);
data.places.forEach(p=>{if(p.latitude&&p.longitude){const marker=L.marker([p.latitude,p.longitude]).addTo(map);const label=document.createElement('b');label.textContent=p.name;marker.bindPopup(label);}});
</script></body></html>`;
  }, [latitude, longitude, places]);
  return <WebView originWhitelist={['*']} source={{ html }} javaScriptEnabled domStorageEnabled style={{ flex: 1 }} />;
}
